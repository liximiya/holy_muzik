@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.content.Context
import android.net.Uri
import android.os.Handler
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.ByteArrayDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.cache.Cache
import androidx.media3.datasource.cache.CacheDataSink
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
import org.json.JSONObject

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

  /** The sound of a track as far as the phone has it, or null if that is too little to listen to. */
  fun soundOf(trackId: String): Sound? {
    DeviceMusic.uriOf(trackId)?.let { return Sound(trackId, it, DefaultDataSource.Factory(context)) }
    offline.find(trackId)?.let { return soundOf(it, offline.cache, trackId) }
    val best = kept(trackId).maxWithOrNull(compareBy(Kept::isWhole, Kept::length)) ?: return null
    return if (best.length < ENOUGH) null else soundOf(best.stream, cache, "$trackId ${best.length}", best.isWhole)
  }

  private fun soundOf(stream: ResolvedStream, folder: Cache, name: String, isWhole: Boolean = true): Sound {
    val files = saved(stream, folder)
    if (!stream.isHls) return Sound(name, Uri.parse(stream.url), files, isWhole)
    val song by lazy { Pieces(stream, folder, files).join() }
    return Sound(name, Uri.parse(stream.url), { ByteArrayDataSource(song) }, isWhole)
  }

  /** What the cache has of a track: perhaps in several qualities, and perhaps only its beginning. */
  private class Kept(val stream: ResolvedStream, val length: Long, val isWhole: Boolean)

  private fun kept(trackId: String): List<Kept> = cache.keys.filter { it.startsWith("$trackId/") }.mapNotNull { key ->
    val about = cache.getContentMetadata(key)
    val gain = about.get(GAIN, 1000L) / 1000f
    val playlist = about.get(PLAYLIST, null as String?)
    if (playlist != null) {
      val name = key.substringBeforeLast('/')
      val stream = ResolvedStream(playlist, true, MimeTypes.APPLICATION_M3U8, emptyMap(), 0, name, gain)
      return@mapNotNull Pieces(stream, cache, saved(stream, cache)).let { Kept(stream, it.length, it.isWhole) }
    }
    // Its playlist speaks for a piece.
    if (ResolvedStream.isPiece(key)) return@mapNotNull null
    val stream = ResolvedStream("holy://cached", false, null, emptyMap(), 0, key, gain)
    val length = cache.getCachedLength(key, 0, C.LENGTH_UNSET.toLong())
    Kept(stream, length, length > 0 && length == ContentMetadata.getContentLength(about))
  }

  private fun online(item: MediaItem, stream: ResolvedStream): MediaSource {
    val about = ContentMetadataMutations().set(GAIN, (stream.gain * 1000).toLong())
    if (stream.isHls) {
      // The addresses in the playlist of last time have expired.
      val key = stream.pieceKey(Uri.parse(stream.url).path)
      cache.removeResource(key)
      cache.applyContentMetadataMutations(key, about.set(PLAYLIST, stream.url))
    } else {
      cache.applyContentMetadataMutations(stream.cacheKey, about)
    }
    val files = CacheDataSource.Factory()
      .setCache(cache)
      .setCacheWriteDataSinkFactory(CacheDataSink.Factory().setCache(cache).setFragmentSize(PIECE))
      .setCacheKeyFactory { stream.pieceKey(it.uri.path) }
      .setUpstreamDataSourceFactory(networkFactory(stream))
      .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
    return build(item, stream, files)
  }

  private fun local(item: MediaItem, stream: ResolvedStream, folder: Cache): MediaSource {
    val files = saved(stream, folder)
    val lengthMs = JSONObject(item.trackJson).optLong("durationMs")
    val sound = offline.soundOf(stream, files, lengthMs) ?: return build(item, stream, files)
    return ProgressiveMediaSource.Factory(files, sound).createMediaSource(item.buildUpon().setUri(stream.url).build())
  }

  /** Reads only what is on the disk. */
  private fun saved(stream: ResolvedStream, folder: Cache): DataSource.Factory = CacheDataSource.Factory()
    .setCache(folder)
    .setCacheKeyFactory { stream.pieceKey(it.uri.path) }
    .setCacheWriteDataSinkFactory(null)

  private fun onDevice(item: MediaItem, uri: Uri): MediaSource =
    ProgressiveMediaSource.Factory(DefaultDataSource.Factory(context), DeviceSound.of(context, uri))
      .createMediaSource(item.buildUpon().setUri(uri).build())

  private fun build(item: MediaItem, stream: ResolvedStream, files: DataSource.Factory): MediaSource {
    val sources: MediaSource.Factory =
      if (stream.isHls) HlsMediaSource.Factory(files) else ProgressiveMediaSource.Factory(files)
    return sources
      .setLoadErrorHandlingPolicy(patience)
      .createMediaSource(item.buildUpon().setUri(stream.url).setMimeType(stream.mimeType).build())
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
        // A track heard recently and still on the disk in full plays without a single request.
        val stream = file ?: kept(trackId).find(Kept::isWhole)?.stream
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

    /** Marks the playlist of a song in pieces, and is its address. */
    const val PLAYLIST = "holy_playlist"

    /** What has been loaded can be listened to by [Ear] in pieces of this size: about two minutes each. */
    const val PIECE = 2L * 1024 * 1024

    /** Not even a minute of sound. */
    const val ENOUGH = 640L * 1024
  }
}
