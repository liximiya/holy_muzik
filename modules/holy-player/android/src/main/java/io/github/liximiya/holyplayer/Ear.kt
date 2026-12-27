@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.content.Context
import android.media.MediaCodec
import android.media.MediaFormat
import android.net.Uri
import android.os.Process
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.inspector.MediaExtractorCompat
import java.util.concurrent.Executors
import kotlinx.coroutines.asCoroutineDispatcher

/** The sound of a track as far as it is on the phone already. [name] changes when there is more of it. */
internal class Sound(val name: String, val uri: Uri, val files: DataSource.Factory, val isWhole: Boolean = true)

/**
 * Hears where the lines of a song begin. The words of a library are seldom exactly in time with the
 * recording, and with this the app moves them to where the voice really is.
 *
 * The sound is decoded once, dozens of times faster than it plays. A small neural net, [LineNet],
 * then follows the voice by the loudness of [Bands] of pitches.
 */
internal object Ear {
  /** Longer than this are lectures and whole concerts. Nobody listens to them here. */
  private const val LONGEST_US = 600_000_000L
  private const val WAIT_US = 10_000L
  /** A decoder that says nothing for five seconds never will. */
  private const val PATIENCE = 500

  /** One song at a time, by a thread that gives way to all the others. */
  val thread = Executors.newSingleThreadExecutor { task ->
    val quiet = Runnable {
      Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND)
      task.run()
    }
    Thread(quiet, "holy-ear")
  }.asCoroutineDispatcher()

  private var lastName: String? = null
  private var lastAnswer: ByteArray? = null

  /**
   * The answers of [LineNet], [Bands.PER_SECOND] of them a second, or null if the song cannot be
   * heard. Asked again about the same sound, it remembers what it has heard.
   */
  fun hear(context: Context, sound: Sound): ByteArray? {
    if (sound.name != lastName) {
      lastAnswer = listen(context, sound)
      lastName = sound.name
    }
    return lastAnswer
  }

  private fun listen(context: Context, sound: Sound): ByteArray? {
    val input = MediaExtractorCompat(DefaultExtractorsFactory(), sound.files)
    return try {
      input.setDataSource(sound.uri, 0)
      bandsOf(input)?.let(LineNet.of(context)::hear)
    } catch (_: Exception) {
      // A broken file, or a format this phone cannot decode. The words stay where they were.
      null
    } finally {
      input.release()
    }
  }

  private fun bandsOf(input: MediaExtractorCompat): Bands? {
    for (track in 0 until input.trackCount) {
      val format = input.getTrackFormat(track)
      val type = format.getString(MediaFormat.KEY_MIME) ?: continue
      if (!type.startsWith("audio/")) continue
      if (format.containsKey(MediaFormat.KEY_DURATION) && format.getLong(MediaFormat.KEY_DURATION) > LONGEST_US) return null
      input.selectTrack(track)
      // The song that is playing needs its decoder more.
      format.setInteger(MediaFormat.KEY_PRIORITY, 1)
      val codec = MediaCodec.createDecoderByType(type)
      try {
        codec.configure(format, null, null, 0)
        codec.start()
        return decode(input, codec)
      } finally {
        codec.release()
      }
    }
    return null
  }

  private fun decode(input: MediaExtractorCompat, codec: MediaCodec): Bands? {
    var bands: Bands? = null
    var pcm = MediaFormat()
    val info = MediaCodec.BufferInfo()
    var isFed = false
    var silence = 0
    while (silence < PATIENCE) {
      val free = if (isFed) -1 else codec.dequeueInputBuffer(0)
      if (free >= 0) {
        val size = input.readSampleData(checkNotNull(codec.getInputBuffer(free)), 0)
        if (input.sampleTime > LONGEST_US) return null
        isFed = size < 0
        if (isFed) {
          codec.queueInputBuffer(free, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
        } else {
          codec.queueInputBuffer(free, 0, size, input.sampleTime, 0)
          input.advance()
        }
      }
      val ready = codec.dequeueOutputBuffer(info, if (free < 0) WAIT_US else 0)
      silence = if (free < 0 && ready == MediaCodec.INFO_TRY_AGAIN_LATER) silence + 1 else 0
      if (ready == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) pcm = codec.outputFormat
      if (ready < 0) continue
      if (info.size > 0) {
        val listener = bands
          ?: Bands(pcm.getInteger(MediaFormat.KEY_SAMPLE_RATE), info.presentationTimeUs).also { bands = it }
        listener.feed(checkNotNull(codec.getOutputBuffer(ready)), pcm)
      }
      codec.releaseOutputBuffer(ready, false)
      if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return bands?.apply { finish() }
    }
    return null
  }
}
