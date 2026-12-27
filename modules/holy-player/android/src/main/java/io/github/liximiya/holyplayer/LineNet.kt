package io.github.liximiya.holyplayer

import android.content.Context
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Notices in finished music where somebody begins to sing a line. Each layer looks at wider and
 * wider surroundings of a moment: the first one at its neighbours, the last one at a whole bar.
 *
 * `scripts/ear` in the repository shows how it was taught.
 */
internal class LineNet private constructor(weights: FloatBuffer) {
  private class Layer(inputs: Int, outputs: Int, width: Int, weights: FloatBuffer) {
    val worth = Array(outputs) { Array(inputs) { FloatArray(width).also { weights.get(it) } } }
    val rest = FloatArray(outputs).also { weights.get(it) }
  }

  private val layers = REACH.indices.map { Layer(if (it == 0) Bands.WIDTH else CELLS, CELLS, 3, weights) }
  private val last = Layer(CELLS, 1, 1, weights)

  /** The logarithm of the odds for every moment of [bands], from -8 to 8 in steps of 1/16. */
  fun hear(bands: Bands): ByteArray {
    val count = bands.count
    var signals = inputsOf(bands)
    layers.forEachIndexed { number, layer ->
      val before = signals
      signals = Array(CELLS) { cell ->
        val out = FloatArray(count) { layer.rest[cell] }
        for ((input, worth) in layer.worth[cell].withIndex()) {
          for (side in -1..1) add(out, before[input], worth[side + 1], side * REACH[number])
        }
        for (time in 0 until count) out[time] = max(0f, out[time])
        if (number > 0) add(out, before[cell], 1f, 0)
        out
      }
    }
    val odds = FloatArray(count) { last.rest[0] }
    for (cell in 0 until CELLS) add(odds, signals[cell], last.worth[0][cell][0], 0)
    return ByteArray(count) { ((odds[it] + 8) * 16).roundToInt().coerceIn(0, 255).toByte() }
  }

  /** Every band by how much louder or quieter it is than usual in this song. */
  private fun inputsOf(bands: Bands): Array<FloatArray> {
    val count = bands.count
    return Array(Bands.WIDTH) { band ->
      var usual = 0.0
      for (time in 0 until count) usual += bands.values[time * Bands.WIDTH + band % Bands.COUNT]
      val floor = usual / max(1, count) * 1e-3 + 1e-9
      val signal = FloatArray(count) { ln(bands.values[it * Bands.WIDTH + band] + floor).toFloat() }
      var sum = 0.0
      var squares = 0.0
      for (value in signal) {
        sum += value
        squares += value * value
      }
      val mean = sum / max(1, count)
      val spread = sqrt(max(0.0, squares / max(1, count) - mean * mean)) + 0.3
      for (time in 0 until count) signal[time] = ((signal[time] - mean) / spread).toFloat()
      signal
    }
  }

  private fun add(to: FloatArray, signal: FloatArray, worth: Float, shift: Int) {
    for (time in max(0, -shift) until min(to.size, to.size - shift)) to[time] += worth * signal[time + shift]
  }

  companion object {
    private const val CELLS = 24
    private val REACH = intArrayOf(1, 2, 4, 8, 16, 32)

    private var net: LineNet? = null

    /** Called by one thread only. */
    fun of(context: Context): LineNet = net ?: context.resources.openRawResource(R.raw.holy_ear)
      .use { ByteBuffer.wrap(it.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer() }
      .let(::LineNet)
      .also { net = it }
  }
}
