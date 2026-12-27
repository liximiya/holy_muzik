@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.UriUtil
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceInputStream
import androidx.media3.datasource.DataSourceUtil
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.cache.Cache
import androidx.media3.datasource.cache.ContentMetadata
import androidx.media3.exoplayer.hls.playlist.HlsMediaPlaylist
import androidx.media3.exoplayer.hls.playlist.HlsMediaPlaylist.SegmentBase
import androidx.media3.exoplayer.hls.playlist.HlsPlaylistParser
import java.io.ByteArrayOutputStream
import java.io.IOException

/**
 * A song that a service sends in pieces of a few seconds. The playlist that tells their order lies on
 * the disk beside them, and with it they are a song again: it can be played without a network, and
 * [Ear] can listen to it. [files] reads from the disk only.
 */
internal class Pieces(
  private val stream: ResolvedStream,
  private val folder: Cache,
  private val files: DataSource.Factory,
) {
  private val all = order()
  private val there = all.takeWhile { lengthOf(it) > 0 }

  val isWhole = all.isNotEmpty() && there.size == all.size

  /** The size of what is there from the beginning up to the first gap. */
  val length = there.sumOf(::lengthOf)

  /** All of that as one file. */
  fun join(): ByteArray {
    val song = ByteArrayOutputStream()
    for (piece in there) {
      if (song.size() > MOST) break
      val source = files.createDataSource()
      try {
        source.open(piece)
        song.write(DataSourceUtil.readToEnd(source))
      } finally {
        source.close()
      }
    }
    return song.toByteArray()
  }

  private fun order(): List<DataSpec> {
    val address = Uri.parse(stream.url)
    val length = folder.getCachedLength(stream.pieceKey(address.path), 0, C.LENGTH_UNSET.toLong())
    if (length <= 0) return emptyList()
    val list = try {
      DataSourceInputStream(files.createDataSource(), DataSpec(address, 0, length)).use {
        HlsPlaylistParser().parse(address, it) as? HlsMediaPlaylist
      }
    } catch (_: IOException) {
      null
    }
    var header: SegmentBase? = null
    return list?.segments.orEmpty().flatMap { segment ->
      // What the pieces have in common is sent once, before the first of them.
      val news = segment.initializationSegment?.takeIf { it !== header }
      header = segment.initializationSegment
      listOfNotNull(news, segment).map {
        DataSpec(UriUtil.resolveToUri(checkNotNull(list).baseUri, it.url), it.byteRangeOffset, it.byteRangeLength)
      }
    }
  }

  /** 0 if the piece is missing or incomplete. */
  private fun lengthOf(piece: DataSpec): Long {
    val key = stream.pieceKey(piece.uri.path)
    val length = if (piece.length > 0) piece.length else ContentMetadata.getContentLength(folder.getContentMetadata(key))
    return if (length > 0 && folder.isCached(key, piece.position, length)) length else 0
  }

  private companion object {
    /** Ten minutes of the best quality. */
    const val MOST = 12 * 1024 * 1024
  }
}
