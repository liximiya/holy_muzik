package io.github.liximiya.holyplayer

import android.content.Context
import android.net.Uri
import android.provider.MediaStore.Audio.Media
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.ChunkIndex
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.SeekMap
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.channels.FileChannel

/**
 * Reads the user's own files. Many of them were put together out of pieces of ten seconds, and every
 * piece says only how long it is itself. The player would take that for the length of the song: the
 * bar would stand still at 0:09 and jump back and forth, and no other place could be chosen.
 */
@OptIn(UnstableApi::class)
internal class DeviceSound(
  private val lengthUs: () -> Long?,
  /** Opens the file, lets it be read and closes it. */
  private val open: ((Bytes) -> ChunkIndex?) -> ChunkIndex?,
) : ExtractorsFactory {

  class Bytes(val size: Long, val read: (from: Long, count: Int) -> ByteBuffer)

  override fun createExtractors(): Array<Extractor> {
    val pieces = harmlessly { open(::piecesOf) }
    val lengthUs = harmlessly(lengthUs) ?: 0L
    return DefaultExtractorsFactory().createExtractors().map { Honest(it, pieces, lengthUs) }.toTypedArray()
  }

  private class Honest(
    private val inner: Extractor,
    private val pieces: ChunkIndex?,
    private val lengthUs: Long,
  ) : Extractor by inner {
    override fun init(output: ExtractorOutput) = inner.init(
      object : ExtractorOutput by output {
        override fun seekMap(map: SeekMap) = output.seekMap(
          when {
            map is ChunkIndex && pieces != null -> pieces
            // The system has read the file as well. A small difference means nothing.
            map.durationUs != C.TIME_UNSET && map.durationUs < lengthUs / 2 -> Longer(map, lengthUs)
            else -> map
          },
        )
      },
    )

    // Kotlin does not pass on what has a body in Java.
    override fun getSniffFailureDetails() = inner.sniffFailureDetails

    override fun getUnderlyingImplementation(): Extractor = inner.underlyingImplementation
  }

  private class Longer(private val inner: SeekMap, private val lengthUs: Long) : SeekMap by inner {
    override fun getDurationUs() = lengthUs
  }

  internal companion object {
    private const val HEADER = 8
    private const val INDEX = 0x73696478 // sidx
    private const val START = 0x66747970 // ftyp
    private const val MOST = 20_000

    private fun <T> harmlessly(work: () -> T): T? = try {
      work()
    } catch (error: Exception) {
      android.util.Log.i("HolyPlayer", "A file says nothing about itself: $error")
      null
    }

    fun of(context: Context, song: Uri) = DeviceSound({ lengthOf(context, song) }) { work ->
      context.contentResolver.openFileDescriptor(song, "r")?.use { file ->
        FileInputStream(file.fileDescriptor).use { input ->
          val channel = input.channel
          work(Bytes(channel.size()) { from, count -> channel.read(from, count) })
        }
      }
    }

    private fun lengthOf(context: Context, song: Uri): Long? =
      context.contentResolver.query(song, arrayOf(Media.DURATION), null, null, null)
        ?.use { if (it.moveToFirst()) it.getLong(0) * 1000 else null }

    /** Where every piece begins in the file and in the song, or null if the file is not made of them. */
    fun piecesOf(file: Bytes): ChunkIndex? {
      val sizes = mutableListOf<Int>()
      val offsets = mutableListOf<Long>()
      val lengths = mutableListOf<Long>()
      var indexes = 0
      var at = 0L
      var boxes = 0
      while (at + HEADER <= file.size && boxes++ < MOST) {
        val head = file.read(at, HEADER)
        var size = head.int.toLong() and 0xffffffffL
        val type = head.int
        if (at == 0L && type != START) return null
        if (size == 1L) size = file.read(at + HEADER, 8).long
        if (size < HEADER) break
        if (type == INDEX) {
          indexes++
          val box = file.read(at, size.toInt())
          box.position(HEADER)
          val isLong = box.int ushr 24 != 0
          box.int
          val scale = box.int.toLong() and 0xffffffffL
          if (scale == 0L) return null
          if (isLong) box.long else box.int
          var place = at + size + if (isLong) box.long else box.int.toLong() and 0xffffffffL
          box.short
          repeat(box.short.toInt() and 0xffff) {
            val bytes = box.int
            // It speaks of another index and not of sound.
            if (bytes < 0) return null
            sizes += bytes
            offsets += place
            lengths += (box.int.toLong() and 0xffffffffL) * C.MICROS_PER_SECOND / scale
            box.int
            place += bytes
          }
        }
        at += size
      }
      if (indexes < 2 || sizes.isEmpty()) return null
      val starts = lengths.runningFold(0L, Long::plus).dropLast(1)
      return ChunkIndex(sizes.toIntArray(), offsets.toLongArray(), lengths.toLongArray(), starts.toLongArray())
    }

    private fun FileChannel.read(from: Long, count: Int): ByteBuffer {
      val bytes = ByteBuffer.allocate(count)
      while (bytes.hasRemaining() && read(bytes, from + bytes.position()) > 0) Unit
      check(!bytes.hasRemaining()) { "The file has ended" }
      bytes.flip()
      return bytes
    }
  }
}
