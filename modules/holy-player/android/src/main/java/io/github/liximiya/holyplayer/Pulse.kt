@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sqrt

/**
 * How hard the bass hits at this very moment: the halo burns to it.
 *
 * Sound is measured on its way to the loudspeaker and stored under the time at which it
 * will be heard, so the light keeps to the beat even with Bluetooth headphones and their
 * quarter of a second of delay. While nobody is looking at a halo nothing is measured.
 */
internal object Pulse {
  private const val SLOT_US = 20_000L
  private const val SLOTS = 512
  private const val BASS_HZ = 150.0

  /** The loudest hit of the last seconds counts as one; it is forgotten in about four seconds. */
  private const val FADE_OF_PEAK = 0.995f

  /** Quieter than this is silence, not a quiet song. */
  private const val SILENCE = 0.012f

  @Volatile private var watchers = 0

  /** Position that is heard minus the clock, in microseconds. */
  @Volatile private var offsetUs = 0L

  private val slots = LongArray(SLOTS) { -1 }
  private val levels = FloatArray(SLOTS)

  // Used only by the thread of the player.
  private var low = 0f
  private var sum = 0f
  private var count = 0
  private var slot = -1L
  private var peak = SILENCE

  val isWatched: Boolean get() = watchers > 0

  fun watch() {
    watchers += 1
  }

  fun unwatch() {
    watchers -= 1
  }

  /** 0…1. */
  fun now(): Float {
    val heard = (offsetUs + clockUs()) / SLOT_US
    val index = (heard.mod(SLOTS.toLong())).toInt()
    return if (slots[index] == heard) levels[index] else 0f
  }

  fun onHeard(positionUs: Long) {
    if (positionUs != AudioSink.CURRENT_POSITION_NOT_SET) offsetUs = positionUs - clockUs()
  }

  fun listen(buffer: ByteBuffer, startUs: Long, sampleRate: Int, channels: Int) {
    val samples = buffer.duplicate().order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    // Every second moment of one channel is more than enough for the bass.
    val step = channels * 2
    val stepUs = 2_000_000.0 / sampleRate
    val follow = (1 - exp(-2 * PI * BASS_HZ * stepUs / 1e6)).toFloat()
    var time = startUs.toDouble()
    var index = 0
    val end = samples.remaining()
    while (index < end) {
      val current = (time / SLOT_US).toLong()
      if (current != slot) finish(current)
      low += follow * (samples.get(index) / 32768f - low)
      sum += low * low
      count += 1
      index += step
      time += stepUs
    }
  }

  private fun finish(next: Long) {
    if (count > 0) {
      val loudness = sqrt(sum / count)
      peak = maxOf(loudness, peak * FADE_OF_PEAK, SILENCE)
      val part = loudness / peak
      val index = (slot.mod(SLOTS.toLong())).toInt()
      levels[index] = part * sqrt(part)
      slots[index] = slot
    }
    sum = 0f
    count = 0
    slot = next
  }

  private fun clockUs() = SystemClock.elapsedRealtimeNanos() / 1000
}

/** The ordinary output of the player that lets [Pulse] listen in. The sound itself is not touched. */
internal class ListeningSink(output: AudioSink) : ForwardingAudioSink(output) {
  private var sampleRate = 0
  private var channels = 0
  private var lastUs = C.TIME_UNSET

  override fun configure(audioSinkConfig: AudioSink.AudioSinkConfig) {
    val format = audioSinkConfig.format
    val isPlain = format.sampleMimeType == MimeTypes.AUDIO_RAW && format.pcmEncoding == C.ENCODING_PCM_16BIT
    sampleRate = if (isPlain) format.sampleRate else 0
    channels = format.channelCount
    super.configure(audioSinkConfig)
  }

  override fun handleBuffer(buffer: ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int): Boolean {
    // A buffer that did not fit is offered again; it is measured once.
    if (sampleRate > 0 && channels > 0 && presentationTimeUs != lastUs && Pulse.isWatched) {
      lastUs = presentationTimeUs
      Pulse.listen(buffer, presentationTimeUs, sampleRate, channels)
    }
    return super.handleBuffer(buffer, presentationTimeUs, encodedAccessUnitCount)
  }

  override fun getCurrentPositionUs(sourceEnded: Boolean): Long =
    super.getCurrentPositionUs(sourceEnded).also(Pulse::onHeard)
}
