@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.content.Context
import android.net.Uri
import android.os.Handler
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.cache.Cache
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.ContentMetadata
import androidx.media3.datasource.cache.ContentMetadataMutations
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.drm.DrmSessionManagerProvider
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.CompositeMediaSource
import androidx.media3.exoplayer.source.MediaPeriod
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.source.TimelineWithUpdatedMediaItem
import androidx.media3.exoplayer.upstream.Allocator
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import java.io.IOException

/** Audio straight from the network, without any cache. */
internal fun networkFactory(stream: ResolvedStream): DataSource.Factory {
  val http = OkHttpDataSource.Factory(NativeHttp.client).setDefaultRequestProperties(stream.headers)
  if (stream.contentLength <= 0) return http
  return DataSource.Factory { ChunkedDataSource(http.createDataSource(), stream.contentLength) }
}

internal val Throwable.causes: Sequence<Throwable>
  get() = generateSequence(this) { it.cause }

/** The server refused: the address has expired or was never valid. Asking again will not help. */
internal fun Throwable.isRefusal(): Boolean =
  causes.filterIsInstance<HttpDataSource.InvalidResponseCodeException>().any {
    it.responseCode in 400..499 && it.responseCode != 408 && it.responseCode != 429
  }

/** Turns queue items into playable sources: downloaded file, or stream with a disk cache. */
internal class MediaSources(
  private val context: Context,
  private val cache: Cache,
  private val offline: Offline,
  private val onStream: (trackId: String, stream: ResolvedStream) -> Unit,
) : MediaSource.Factory {

  /** Sits through a tunnel or a lift ride, but gives up at once when the server refuses. */
  private val patience = object : DefaultLoadErrorHandlingPolicy(8) {
    override fun getRetryDelayMsFor(info: LoadErrorHandlingPolicy.LoadErrorInfo): Long =
      if (info.exception.isRefusal()) C.TIME_UNSET else super.getRetryDelayMsFor(info)
  }

  override fun createMediaSource(mediaItem: MediaItem): MediaSource = LazyMediaSource(mediaItem)

  override fun getSupportedTypes(): IntArray =
    intArrayOf(C.CONTENT_TYPE_OTHER, C.CONTENT_TYPE_HLS)

  override fun setDrmSessionManagerProvider(provider: DrmSessionManagerProvider) = this

  override fun setLoadErrorHandlingPolicy(policy: LoadErrorHandlingPolicy) = this

  /** A track heard recently and still on disk in full: plays without a single request. */
  private fun cached(trackId: String): ResolvedStream? {
    val key = cache.keys.firstOrNull { key ->
      if (!key.startsWith("$trackId/")) return@firstOrNull false
      val length = ContentMetadata.getContentLength(cache.getContentMetadata(key))
      length > 0 && cache.isCached(key, 0, length)
    } ?: return null
    val gain = cache.getContentMetadata(key).get(GAIN, 1000L) / 1000f
    return ResolvedStream("holy://cached", false, null, emptyMap(), 0, key, gain)
  }

  private fun online(item: MediaItem, stream: ResolvedStream): MediaSource {
    val network = networkFactory(stream)
    if (!stream.isHls) {
      cache.applyContentMetadataMutations(
        stream.cacheKey,
        ContentMetadataMutations().set(GAIN, (stream.gain * 1000).toLong()),
      )
    }
    val cached = CacheDataSource.Factory()
      .setCache(cache)
      .setCacheKeyFactory { stream.pieceKey(it.uri.path) }
      .setUpstreamDataSourceFactory(network)
      .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
    return build(item, stream, manifests = network, audio = cached)
  }

  private fun local(item: MediaItem, stream: ResolvedStream, folder: Cache): MediaSource {
    val files = CacheDataSource.Factory()
      .setCache(folder)
      .setCacheKeyFactory { stream.pieceKey(it.uri.path) }
      .setCacheWriteDataSinkFactory(null)
    return build(item, stream, manifests = files, audio = files)
  }

  private fun onDevice(item: MediaItem, uri: Uri): MediaSource =
    ProgressiveMediaSource.Factory(DefaultDataSource.Factory(context))
      .createMediaSource(item.buildUpon().setUri(uri).build())

  private fun build(
    item: MediaItem,
    stream: ResolvedStream,
    manifests: DataSource.Factory,
    audio: DataSource.Factory,
  ): MediaSource {
    val playable = item.buildUpon().setUri(stream.url).setMimeType(stream.mimeType).build()
    if (!stream.isHls) {
      return ProgressiveMediaSource.Factory(audio)
        .setLoadErrorHandlingPolicy(patience)
        .createMediaSource(playable)
    }
    return HlsMediaSource.Factory { type ->
      if (type == C.DATA_TYPE_MANIFEST) manifests.createDataSource() else audio.createDataSource()
    }
      .setLoadErrorHandlingPolicy(patience)
      .createMediaSource(playable)
  }

  /**
   * A queue item whose address is unknown until it is needed. ExoPlayer prepares it
   * shortly before the previous track ends (or right away if the user taps it), and
   * only then JavaScript is asked where the audio is. A queue of a thousand tracks
   * therefore costs nothing, and addresses never get old.
   */
  private inner class LazyMediaSource(private var item: MediaItem) : CompositeMediaSource<Unit>() {
    private var requestId: Int? = null
    private var source: MediaSource? = null
    private var failure: IOException? = null

    override fun getMediaItem() = item

    override fun canUpdateMediaItem(mediaItem: MediaItem) = mediaItem.mediaId == item.mediaId

    override fun updateMediaItem(mediaItem: MediaItem) {
      item = mediaItem
    }

    override fun prepareSourceInternal(mediaTransferListener: TransferListener?) {
      super.prepareSourceInternal(mediaTransferListener)
      failure = null
      val trackId = item.mediaId
      if (!StreamResolver.hasFailed(trackId)) {
        // A file of the phone itself. If it has been deleted, the song is looked for online.
        DeviceMusic.uriOf(trackId)?.let { return start(onDevice(item, it)) }
        val file = offline.find(trackId)
        val stream = file ?: cached(trackId)
        if (stream != null) {
          onStream(trackId, stream)
          start(local(item, stream, if (file != null) offline.cache else cache))
          return
        }
      }
      val playback: Handler = Util.createHandlerForCurrentLooper()
      requestId = StreamResolver.request(context, trackId, item.trackJson, "play") { result ->
        playback.post {
          // Released while waiting: the user has moved on to another track.
          if (requestId == null) return@post
          requestId = null
          result.onSuccess { stream ->
            onStream(trackId, stream)
            start(online(item, stream))
          }
          result.onFailure { failure = it as? IOException ?: IOException(it) }
        }
      }
    }

    private fun start(child: MediaSource) {
      source = child
      prepareChildSource(Unit, child)
    }

    override fun releaseSourceInternal() {
      requestId?.let(StreamResolver::cancel)
      requestId = null
      source = null
      super.releaseSourceInternal()
    }

    override fun maybeThrowSourceInfoRefreshError() {
      failure?.let { throw it }
      super.maybeThrowSourceInfoRefreshError()
    }

    // The child knows the item as it was when the audio was found; the cover may have come later.
    override fun onChildSourceInfoRefreshed(id: Unit, child: MediaSource, timeline: Timeline) =
      refreshSourceInfo(TimelineWithUpdatedMediaItem.create(timeline, item))

    override fun createPeriod(
      id: MediaSource.MediaPeriodId,
      allocator: Allocator,
      startPositionUs: Long,
    ): MediaPeriod = checkNotNull(source).createPeriod(id, allocator, startPositionUs)

    override fun releasePeriod(period: MediaPeriod) {
      source?.releasePeriod(period)
    }
  }

  private companion object {
    const val GAIN = "holy_gain"
  }
}
