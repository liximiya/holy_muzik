package io.github.liximiya.holyplayer

import android.media.AudioFormat
import android.media.MediaFormat
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * How loud each band of pitches is, [PER_SECOND] times a second. First come all the bands of what
 * both channels have in common, where the voice nearly always is, then those of their difference.
 */
internal class Bands(rate: Int, startUs: Long) {
  private val resampler = Resampler(rate, RATE)
  private val spectrum = Spectrum()
  private var samples = ShortArray(0)

  // What has come and is still needed. The first picture is taken around the very beginning.
  private val mid = FloatArray(Spectrum.SIZE * 4)
  private val side = FloatArray(Spectrum.SIZE * 4)
  private var filled = Spectrum.SIZE / 2
  private var from = 0

  /** [WIDTH] numbers for each of [count] moments. */
  var values = FloatArray(PER_SECOND * 240 * WIDTH)
    private set
  var count = 0
    private set

  init {
    // Whatever begins late begins with silence.
    repeat((startUs * RATE / 1_000_000).coerceIn(0L, RATE * 10L).toInt()) { push(0f, 0f) }
  }

  /** The next piece of the sound, as the decoder gives it. */
  fun feed(sound: ByteBuffer, format: MediaFormat) {
    val channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    val isFloat = format.containsKey(MediaFormat.KEY_PCM_ENCODING) &&
      format.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
    val plain = sound.order(ByteOrder.nativeOrder())
    val size = plain.remaining() / if (isFloat) 4 else 2
    if (samples.size < size) samples = ShortArray(size)
    if (isFloat) {
      val floats = plain.asFloatBuffer()
      for (index in 0 until size) samples[index] = (floats.get(index).coerceIn(-1f, 1f) * 32767).toInt().toShort()
    } else {
      plain.asShortBuffer().get(samples, 0, size)
    }
    resampler.run(samples, size / channels, channels)
    for (index in 0 until resampler.count) push(resampler.mid[index], resampler.side[index])
  }

  /** The last moments are followed by silence. */
  fun finish() = repeat(Spectrum.SIZE / 2) { push(0f, 0f) }

  private fun push(middle: Float, difference: Float) {
    if (filled == mid.size) {
      mid.copyInto(mid, 0, from, filled)
      side.copyInto(side, 0, from, filled)
      filled -= from
      from = 0
    }
    mid[filled] = middle
    side[filled] = difference
    filled += 1
    if (filled == from + Spectrum.SIZE) {
      measure()
      from += RATE / PER_SECOND
    }
  }

  private fun measure() {
    spectrum.run(mid, side, from)
    val start = count * WIDTH
    if (start == values.size) values = values.copyOf(values.size * 2)
    for (band in 0 until COUNT) {
      var middle = 0f
      var difference = 0f
      for (bin in EDGES[band] until EDGES[band + 1]) {
        middle += spectrum.mid[bin]
        difference += spectrum.side[bin]
      }
      values[start + band] = middle
      values[start + COUNT + band] = difference
    }
    count += 1
  }

  companion object {
    const val PER_SECOND = 50
    const val COUNT = 20
    const val WIDTH = COUNT * 2

    /** Nothing above eight kilohertz helps to hear a voice. */
    private const val RATE = 16_000

    /** Between which pitches each band lies, in hertz. */
    private val HERTZ = intArrayOf(
      100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480, 1720, 2000, 2320, 2700, 3150, 3700, 4400, 5300, 6400, 7700,
    )
    private val EDGES = IntArray(HERTZ.size) { ceil(HERTZ[it] * Spectrum.SIZE / RATE.toDouble()).toInt() }
  }
}

/** Brings the sound to another number of samples a second, and takes out what would not fit into it. */
private class Resampler(rate: Int, wanted: Int) {
  private val up: Int
  private val down: Int

  /** So many samples on each side of a moment take part in it. */
  private val reach: Int

  /** What each of them is worth, for every place that a moment can have between two samples. */
  private val worth: FloatArray

  private var heldMid = FloatArray(0)
  private var heldSide = FloatArray(0)
  private var held: Int
  private var at: Int
  private var phase = 0

  var mid = FloatArray(0)
    private set
  var side = FloatArray(0)
    private set
  var count = 0
    private set

  init {
    var a = rate
    var b = wanted
    while (b != 0) a = b.also { b = a % b }
    up = wanted / a
    down = rate / a
    val part = min(1.0, wanted / rate.toDouble())
    reach = ceil(6 / part).toInt()
    worth = FloatArray(up * reach * 2)
    for (place in 0 until up) {
      val row = DoubleArray(reach * 2) { index ->
        val distance = index - reach + 1 - place / up.toDouble()
        val angle = PI * distance * part * 0.92
        val wave = if (angle == 0.0) 1.0 else sin(angle) / angle
        wave * (0.5 + 0.5 * cos(PI * (distance / reach).coerceIn(-1.0, 1.0)))
      }
      val sum = row.sum()
      for (index in row.indices) worth[place * reach * 2 + index] = (row[index] / sum).toFloat()
    }
    held = reach - 1
    at = reach - 1
  }

  /** The result is in [mid] and [side]. */
  fun run(samples: ShortArray, frames: Int, channels: Int) {
    if (heldMid.size < held + frames) {
      heldMid = heldMid.copyOf(held + frames)
      heldSide = heldSide.copyOf(held + frames)
    }
    for (frame in 0 until frames) {
      val left = samples[frame * channels] / 32768f
      val right = if (channels > 1) samples[frame * channels + 1] / 32768f else left
      heldMid[held + frame] = (left + right) / 2
      heldSide[held + frame] = (left - right) / 2
    }
    held += frames

    val most = (held.toLong() * up / down).toInt() + 2
    if (mid.size < most) {
      mid = FloatArray(most)
      side = FloatArray(most)
    }
    count = 0
    val width = reach * 2
    while (at + reach < held) {
      val first = at - reach + 1
      val row = phase * width
      var middle = 0f
      var difference = 0f
      for (index in 0 until width) {
        val part = worth[row + index]
        middle += heldMid[first + index] * part
        difference += heldSide[first + index] * part
      }
      mid[count] = middle
      side[count] = difference
      count += 1
      phase += down
      at += phase / up
      phase %= up
    }
    // The next piece begins with the last samples of this one.
    val used = min(at - reach + 1, held)
    heldMid.copyInto(heldMid, 0, used, held)
    heldSide.copyInto(heldSide, 0, used, held)
    held -= used
    at -= used
  }
}

/** How loud every pitch is in two sounds at once: two real waves fit into one complex transform. */
private class Spectrum {
  val mid = FloatArray(SIZE / 2)
  val side = FloatArray(SIZE / 2)

  private val real = FloatArray(SIZE)
  private val imaginary = FloatArray(SIZE)
  private val window = FloatArray(SIZE) { (0.5 - 0.5 * cos(2 * PI * it / (SIZE - 1))).toFloat() }
  private val cosines = FloatArray(SIZE / 2) { cos(2 * PI * it / SIZE).toFloat() }
  private val sines = FloatArray(SIZE / 2) { -sin(2 * PI * it / SIZE).toFloat() }
  private val places = IntArray(SIZE) { Integer.reverse(it) ushr (Integer.numberOfLeadingZeros(SIZE) + 1) }

  fun run(first: FloatArray, second: FloatArray, from: Int) {
    for (index in 0 until SIZE) {
      val place = places[index]
      real[place] = first[from + index] * window[index]
      imaginary[place] = second[from + index] * window[index]
    }
    var half = 1
    while (half < SIZE) {
      val step = SIZE / (half * 2)
      var block = 0
      while (block < SIZE) {
        for (index in 0 until half) {
          val a = block + index
          val b = a + half
          val c = cosines[index * step]
          val s = sines[index * step]
          val x = real[b] * c - imaginary[b] * s
          val y = real[b] * s + imaginary[b] * c
          real[b] = real[a] - x
          imaginary[b] = imaginary[a] - y
          real[a] += x
          imaginary[a] += y
        }
        block += half * 2
      }
      half *= 2
    }
    for (bin in 1 until SIZE / 2) {
      val other = SIZE - bin
      val a = (real[bin] + real[other]) / 2
      val b = (imaginary[bin] - imaginary[other]) / 2
      val c = (imaginary[bin] + imaginary[other]) / 2
      val d = (real[other] - real[bin]) / 2
      mid[bin] = a * a + b * b
      side[bin] = c * c + d * d
    }
  }

  companion object {
    const val SIZE = 1024
  }
}
