@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener

/**
 * Reads a file as a series of short requests, one after another. YouTube serves
 * these at full speed, but slows down or cuts off a single long request.
 */
internal class ChunkedDataSource(
  private val upstream: HttpDataSource,
  private val fileLength: Long,
) : DataSource {
  private var spec: DataSpec? = null
  private var position = 0L
  private var end = 0L
  private var chunkEnd = 0L

  override fun open(dataSpec: DataSpec): Long {
    spec = dataSpec
    position = dataSpec.position
    end = if (dataSpec.length == C.LENGTH_UNSET.toLong()) fileLength else position + dataSpec.length
    if (position > end) {
      throw DataSourceException(PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE)
    }
    if (position < end) openChunk()
    return end - position
  }

  private fun openChunk() {
    chunkEnd = minOf(position + CHUNK_BYTES, end)
    val request = checkNotNull(spec).buildUpon().setPosition(position).setLength(chunkEnd - position)
    upstream.open(request.build())
  }

  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    if (length == 0) return 0
    if (position == end) return C.RESULT_END_OF_INPUT
    if (position == chunkEnd) {
      upstream.close()
      openChunk()
    }
    val read = upstream.read(buffer, offset, minOf(length.toLong(), chunkEnd - position).toInt())
    if (read == C.RESULT_END_OF_INPUT) {
      throw DataSourceException(PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE)
    }
    position += read
    return read
  }

  override fun getUri(): Uri? = upstream.uri

  override fun getResponseHeaders(): Map<String, List<String>> = upstream.responseHeaders

  override fun addTransferListener(transferListener: TransferListener) =
    upstream.addTransferListener(transferListener)

  override fun close() = upstream.close()

  private companion object {
    const val CHUNK_BYTES = 1024L * 1024
  }
}
