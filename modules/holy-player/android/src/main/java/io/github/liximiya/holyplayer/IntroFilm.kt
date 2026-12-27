package io.github.liximiya.holyplayer

import android.content.Context
import android.media.MediaCodec
import android.media.MediaCodecList
import android.media.MediaExtractor
import android.media.MediaFormat
import android.view.Surface

/**
 * The film of the intro: the metal sign on black. The decoder of the phone unpacks it straight
 * into a texture, so it costs almost nothing. Pictures come out when their time has come.
 */
internal class IntroFilm(context: Context, screen: Surface) {
  private val reader = MediaExtractor()
  private val info = MediaCodec.BufferInfo()
  private val decoder: MediaCodec
  private var isRead = false
  private var next = NONE
  private var nextAt = 0L

  /** When the picture on the screen was meant to appear; less than zero before the first one. */
  var shownAt = -1f
    private set
  var isOver = false
    private set

  init {
    context.resources.openRawResourceFd(R.raw.holy_intro).use { reader.setDataSource(it.fileDescriptor, it.startOffset, it.length) }
    reader.selectTrack(0)
    decoder = open(reader.getTrackFormat(0), screen)
    read(FIRST_WAIT)
  }

  /** Shows the picture of this [time], in seconds. */
  fun moveTo(time: Float) {
    if (isOver) return
    read()
    var due = NONE
    while (true) {
      if (next == NONE) take()
      if (next == NONE || nextAt > time * 1_000_000) break
      if (due != NONE) decoder.releaseOutputBuffer(due, false)
      due = next
      shownAt = nextAt / 1_000_000f
      next = NONE
      if (isOver) break
    }
    if (due != NONE) decoder.releaseOutputBuffer(due, true)
  }

  fun close() {
    harmless("closing the film") { decoder.release() }
    reader.release()
  }

  /** Gives the decoder as much as it takes. At the beginning it needs a moment to be ready for that. */
  private fun read(wait: Long = 0) {
    var patience = wait
    while (!isRead) {
      val index = decoder.dequeueInputBuffer(patience)
      if (index < 0) return
      patience = 0
      val size = reader.readSampleData(decoder.getInputBuffer(index)!!, 0)
      isRead = size < 0
      if (isRead) {
        decoder.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
      } else {
        decoder.queueInputBuffer(index, 0, size, reader.sampleTime, 0)
        reader.advance()
      }
    }
  }

  private fun take() {
    var index = decoder.dequeueOutputBuffer(info, 0)
    while (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) index = decoder.dequeueOutputBuffer(info, 0)
    if (index < 0) return
    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) isOver = true
    if (info.size == 0 && isOver) {
      decoder.releaseOutputBuffer(index, false)
    } else {
      next = index
      nextAt = info.presentationTimeUs
    }
  }

  /** Not every decoder agrees to every size; the one of Android itself, without help of the chip, does. */
  private fun open(format: MediaFormat, screen: Surface): MediaCodec {
    val type = format.getString(MediaFormat.KEY_MIME)!!
    format.setInteger(MediaFormat.KEY_PRIORITY, 0)
    val own = MediaCodecList(MediaCodecList.ALL_CODECS).codecInfos
      .filter { !it.isEncoder && type in it.supportedTypes && it.name.run { startsWith("c2.android.") || startsWith("OMX.google.") } }
      .map { it.name }
    var failure: Exception? = null
    for (name in listOf(null) + own) {
      var codec: MediaCodec? = null
      try {
        codec = if (name == null) MediaCodec.createDecoderByType(type) else MediaCodec.createByCodecName(name)
        codec.configure(format, screen, null, 0)
        codec.start()
        return codec
      } catch (error: Exception) {
        codec?.release()
        failure = error
      }
    }
    throw failure!!
  }

  private companion object {
    const val NONE = -1
    /** In microseconds. */
    const val FIRST_WAIT = 100_000L
  }
}
