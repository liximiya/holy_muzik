@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.DatabaseProvider
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.NoOpCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.hls.offline.HlsDownloader
import androidx.media3.exoplayer.offline.DefaultDownloadIndex
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.Downloader
import androidx.media3.exoplayer.offline.ProgressiveDownloader
import androidx.media3.exoplayer.scheduler.Requirements
import java.io.File
import java.io.IOException
import java.util.UUID
import org.json.JSONObject

/** Tracks saved for listening without internet. */
internal class Offline(private val context: Context, database: DatabaseProvider) {
  /** How to read each finished download. */
  private val index = context.getSharedPreferences("holy_offline", Context.MODE_PRIVATE)
  private val downloads = DefaultDownloadIndex(database)
  private val covers = File(context.filesDir, "covers").apply { mkdirs() }

  val cache = SimpleCache(File(context.filesDir, "offline"), NoOpCacheEvictor(), database)

  val manager = DownloadManager(context, downloads, ::ResolvingDownloader).apply {
    maxParallelDownloads = 2
    minRetryCount = 4
  }

  fun find(trackId: String): ResolvedStream? =
    index.getString(trackId, null)?.let(ResolvedStream::fromJson)

  fun setWifiOnly(enabled: Boolean) {
    manager.requirements =
      Requirements(if (enabled) Requirements.NETWORK_UNMETERED else Requirements.NETWORK)
  }

  /** Everything ever requested, with live progress for what is being downloaded. Reads the disk. */
  fun list(active: List<Download>): List<Map<String, Any?>> {
    val live = active.associateBy { it.request.id }
    val all = mutableListOf<Map<String, Any?>>()
    manager.downloadIndex.getDownloads().use { cursor ->
      while (cursor.moveToNext()) {
        val saved = cursor.download
        all += describe(live[saved.request.id] ?: saved)
      }
    }
    return all
  }

  /**
   * Deletes songs that have been loaded or have failed, any number of them: the manager would write down
   * and tell about every single one. Those it is still busy with are given back. Works with the disk.
   */
  fun delete(ids: List<String>): List<String> {
    val (finished, busy) = ids.mapNotNull(downloads::getDownload).partition { it.isTerminalState }
    val gone = finished.mapTo(HashSet()) { it.request.id }
    // If this is interrupted, the list still has them, and they are deleted at the next start of the app.
    cache.keys.filter { it.substringBefore('/') in gone }.forEach(cache::removeResource)
    index.edit().apply { gone.forEach(::remove) }.apply()
    for (id in gone) {
      coverFile(id).delete()
      downloads.removeDownload(id)
    }
    return busy.map { it.request.id }
  }

  fun describe(download: Download): Map<String, Any?> = mapOf(
    "id" to download.request.id,
    "status" to when (download.state) {
      Download.STATE_COMPLETED -> "done"
      Download.STATE_FAILED -> "failed"
      Download.STATE_DOWNLOADING -> "active"
      Download.STATE_REMOVING -> "removing"
      else -> "queued"
    },
    "percent" to download.percentDownloaded.coerceIn(0f, 100f).toDouble(),
    "bytes" to download.bytesDownloaded.toDouble(),
    "cover" to coverFile(download.request.id).takeIf(File::exists)?.let { Uri.fromFile(it).toString() },
  )

  private fun coverFile(trackId: String) =
    File(covers, "${UUID.nameUUIDFromBytes(trackId.toByteArray())}.jpg")

  private fun saveCover(trackId: String, url: String?) {
    val file = coverFile(trackId)
    if (url == null || !url.startsWith("http") || file.exists()) return
    try {
      file.writeBytes(NativeHttp.bytes(url))
    } catch (_: IOException) {
      // A track without a cover is still worth having.
      file.delete()
    }
  }

  /** For a track requested without a cover. Reads the disk and the network. */
  fun addCover(trackId: String, url: String) {
    if (manager.downloadIndex.getDownload(trackId) != null) saveCover(trackId, url)
  }

  private fun clear(trackId: String) {
    cache.keys.filter { it.startsWith("$trackId/") }.forEach(cache::removeResource)
  }

  /** Looks for the address right before downloading: it would expire while waiting in the queue. */
  private inner class ResolvingDownloader(private val request: DownloadRequest) : Downloader {
    private val trackId = request.id
    @Volatile private var current: Downloader? = null
    @Volatile private var isCancelled = false

    override fun download(progressListener: Downloader.ProgressListener?) {
      val track = request.data.decodeToString()
      saveCover(trackId, JSONObject(track).text("cover"))
      var refusal: IOException? = null
      repeat(4) {
        val stream = StreamResolver.await(context, trackId, track, "download")
        val downloader = downloaderFor(stream)
        current = downloader
        try {
          if (!isCancelled) downloader.download(progressListener)
          if (!isCancelled) index.edit().putString(trackId, stream.toJson()).apply()
          return
        } catch (error: IOException) {
          if (!error.isRefusal()) throw error
          // Take the next stream from scratch: its bytes do not fit the ones already saved.
          refusal = error
          StreamResolver.markFailed(trackId)
          clear(trackId)
        }
      }
      throw checkNotNull(refusal)
    }

    private fun downloaderFor(stream: ResolvedStream): Downloader {
      val files = CacheDataSource.Factory()
        .setCache(cache)
        .setCacheKeyFactory { stream.pieceKey(it.uri.path) }
        .setUpstreamDataSourceFactory(networkFactory(stream))
      val item = MediaItem.fromUri(stream.url)
      return if (stream.isHls) HlsDownloader.Factory(files).create(item) else ProgressiveDownloader(item, files)
    }

    override fun cancel() {
      isCancelled = true
      current?.cancel()
    }

    override fun remove() {
      index.edit().remove(trackId).apply()
      coverFile(trackId).delete()
      clear(trackId)
    }
  }
}
