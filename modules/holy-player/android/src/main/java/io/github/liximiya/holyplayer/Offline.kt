@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.DatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceUtil
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheSpan
import androidx.media3.datasource.cache.ContentMetadata
import androidx.media3.datasource.cache.ContentMetadataMutations
import androidx.media3.datasource.cache.NoOpCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.hls.offline.HlsDownloader
import androidx.media3.exoplayer.offline.DefaultDownloadIndex
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadProgress
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.Downloader
import androidx.media3.exoplayer.offline.ProgressiveDownloader
import androidx.media3.exoplayer.scheduler.Requirements
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

private const val PORTION = 256 * 1024
private const val FRAGMENT = 5L * 1024 * 1024

/** The device itself needs some room. */
private const val ROOM = 300L * 1024 * 1024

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

  /** Reads the file of a song that has come from the user's phone, where it was a file as well. */
  fun soundOf(stream: ResolvedStream, files: DataSource.Factory, lengthMs: Long): DeviceSound? {
    if (!DeviceMusic.isReceived(stream.cacheKey)) return null
    val size = ContentMetadata.getContentLength(cache.getContentMetadata(stream.cacheKey))
    return DeviceSound({ lengthMs * 1000 }) { work ->
      work(DeviceSound.Bytes(size) { from, count ->
        val source = files.createDataSource()
        try {
          source.open(DataSpec(Uri.parse(stream.url), from, count.toLong()))
          ByteBuffer.wrap(DataSourceUtil.readExactly(source, count))
        } finally {
          source.close()
        }
      })
    }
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

  // region Songs that go to another device

  /** A downloaded song with everything that belongs to it. */
  class Packed(val info: JSONObject, private val parts: List<() -> InputStream>) {
    /** Exactly as much as has been promised, or the other device would wait for the rest forever. */
    fun send(give: (ByteArray, Int) -> Unit) {
      val buffer = ByteArray(PORTION)
      var left = info.getLong("size")
      for (part in parts) {
        part().use { input ->
          while (left > 0) {
            val count = input.read(buffer, 0, minOf(left, PORTION.toLong()).toInt())
            if (count < 0) break
            give(buffer, count)
            left -= count
          }
        }
      }
      if (left > 0) throw IOException("The song has become shorter")
    }
  }

  /** Null if it is not here, or not all of it. */
  fun pack(trackId: String): Packed? {
    val stream = find(trackId) ?: return null
    val keys = if (stream.isHls) cache.keys.filter { it.startsWith("${stream.cacheKey}/") } else listOf(stream.cacheKey)
    val all = mutableListOf<CacheSpan>()
    val parts = JSONArray()
    for (key in keys) {
      val spans = cache.getCachedSpans(key).filter { it.isCached && it.file != null }
      if (spans.isEmpty()) continue
      val ranges = mutableListOf<LongArray>()
      for (span in spans) {
        val last = ranges.lastOrNull()
        if (last != null && last[0] + last[1] == span.position) last[1] += span.length
        else ranges += longArrayOf(span.position, span.length)
      }
      val end = ranges.last().let { it[0] + it[1] }
      val length = ContentMetadata.getContentLength(cache.getContentMetadata(key)).takeIf { it > 0 } ?: end
      val at = JSONArray(ranges.map { JSONArray(it.toList()) })
      parts.put(JSONObject().put("key", key).put("length", length).put("at", at))
      all += spans
    }
    if (all.isEmpty()) return null
    val cover = coverFile(trackId).takeIf(File::exists)
    val info = JSONObject()
      .put("track", trackId)
      .put("about", downloads.getDownload(trackId)?.request?.data?.decodeToString() ?: "{}")
      .put("stream", JSONObject(stream.toJson()))
      .put("parts", parts)
      .put("cover", cover?.length() ?: 0L)
      .put("size", all.sumOf(CacheSpan::length) + (cover?.length() ?: 0L))
    return Packed(info, (all.mapNotNull(CacheSpan::file) + listOfNotNull(cover)).map { file -> file::inputStream })
  }

  /** Puts a song that comes from the phone on the disk, as if it had been downloaded here. */
  fun unpack(info: JSONObject): Unpacking {
    if (context.filesDir.usableSpace < info.getLong("size") + ROOM) throw IOException("no-room")
    return Unpacking(info)
  }

  inner class Unpacking(private val info: JSONObject) {
    private inner class Piece(val key: String?, val position: Long, val length: Long)

    private val trackId = info.getString("track")
    private val stream = ResolvedStream.fromJson(info.getJSONObject("stream").toString())
    private val pieces = ArrayDeque<Piece>()
    private var hole: CacheSpan? = null
    private var file: File? = null
    private var output: OutputStream? = null
    private var left = 0L
    private var isDone = false

    init {
      if (!stream.cacheKey.startsWith("$trackId/")) throw IOException("Another song")
      clear(trackId)
      val parts = info.getJSONArray("parts")
      for (index in 0 until parts.length()) {
        val part = parts.getJSONObject(index)
        val key = part.getString("key")
        if (key != stream.cacheKey && !key.startsWith("${stream.cacheKey}/")) throw IOException("Another song")
        cache.applyContentMetadataMutations(
          key, ContentMetadataMutations().also { ContentMetadataMutations.setContentLength(it, part.getLong("length")) },
        )
        val at = part.getJSONArray("at")
        for (range in 0 until at.length()) {
          val (position, length) = at.getJSONArray(range).let { it.getLong(0) to it.getLong(1) }
          for (start in 0 until length step FRAGMENT) {
            pieces += Piece(key, position + start, minOf(FRAGMENT, length - start))
          }
        }
      }
      info.getLong("cover").takeIf { it > 0 }?.let { pieces += Piece(null, 0, it) }
    }

    fun write(bytes: ByteArray) {
      var from = 0
      while (from < bytes.size) {
        val piece = pieces.firstOrNull() ?: throw IOException("Too much")
        if (output == null) begin(piece)
        val count = minOf(left, (bytes.size - from).toLong()).toInt()
        checkNotNull(output).write(bytes, from, count)
        from += count
        left -= count
        if (left == 0L) end(piece)
      }
    }

    private fun begin(piece: Piece) {
      left = piece.length
      val target = if (piece.key == null) {
        coverFile(trackId)
      } else {
        hole = cache.startReadWriteNonBlocking(piece.key, piece.position, piece.length)
          ?.takeUnless { it.isCached } ?: throw IOException("The place is taken")
        cache.startFile(piece.key, piece.position, piece.length)
      }
      file = target
      output = target.outputStream().buffered()
    }

    private fun end(piece: Piece) {
      output?.close()
      output = null
      if (piece.key != null) cache.commitFile(checkNotNull(file), piece.length)
      hole?.let(cache::releaseHoleSpan)
      hole = null
      pieces.removeFirst()
    }

    /** Answers with what the lists show: JSON of the size and the cover. */
    fun finish(): String {
      if (pieces.isNotEmpty()) throw IOException("It is not whole")
      val request = DownloadRequest.Builder(trackId, Uri.fromParts("holy", trackId, null))
        .setData(info.getString("about").toByteArray())
        .build()
      val size = info.getLong("size") - info.getLong("cover")
      val progress = DownloadProgress().apply {
        bytesDownloaded = size
        percentDownloaded = 100f
      }
      val now = System.currentTimeMillis()
      index.edit().putString(trackId, stream.toJson()).apply()
      downloads.putDownload(
        Download(request, Download.STATE_COMPLETED, now, now, size, 0, Download.FAILURE_REASON_NONE, progress),
      )
      isDone = true
      val cover = coverFile(trackId).takeIf(File::exists)?.let { Uri.fromFile(it).toString() }
      return JSONObject().put("bytes", size).put("cover", cover ?: JSONObject.NULL).toString()
    }

    /** What has not come to its end leaves nothing behind. */
    fun close() {
      if (isDone) return
      harmless("throwing away half a song") {
        output?.close()
        hole?.let(cache::releaseHoleSpan)
        file?.delete()
        clear(trackId)
        coverFile(trackId).delete()
      }
    }
  }

  // endregion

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
