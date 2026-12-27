package io.github.liximiya.holyplayer

import android.graphics.Bitmap
import android.util.LruCache
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.sin
import kotlin.math.sqrt

/** Sines read from a table: a picture of the flow asks for thousands of them. */
internal object Sine {
  private const val SIZE = 1024
  private const val TURN = 6.2831855f
  private val table = FloatArray(SIZE) { sin(it * TURN / SIZE) }

  fun at(angle: Float): Float = table[floor(angle * (SIZE / TURN)).toInt() and (SIZE - 1)]
}

/** The colours of a cover as one smooth field without borders: beyond its edge it is mirrored. */
internal class Ink(private val field: IntArray = IntArray(SIDE * SIDE)) {
  fun at(u: Float, v: Float): Int {
    val x = fold(u) * (SIDE - 1.001f)
    val y = fold(v) * (SIDE - 1.001f)
    val left = x.toInt()
    val top = y.toInt()
    val fx = ((x - left) * 256).toInt()
    val fy = ((y - top) * 256).toInt()
    val start = top * SIDE + left
    val upper = blend(field[start], field[start + 1], fx)
    val lower = blend(field[start + SIDE], field[start + SIDE + 1], fx)
    return blend(upper, lower, fy)
  }

  fun mixed(other: Ink, part: Float): Ink {
    val step = (part * 256).toInt()
    return Ink(IntArray(field.size) { blend(field[it], other.field[it], step) })
  }

  companion object {
    private const val SIDE = 64

    /** A cover is looked at by several views at once, and each of them asks for its colours. */
    private val known = LruCache<String, Ink>(6)

    private fun fold(value: Float): Float {
      val turn = value - floor(value * 0.5f) * 2f
      return if (turn > 1f) 2f - turn else turn
    }

    /** Two channels at once: that is enough precision for what is stretched and shaded anyway. */
    private fun blend(a: Int, b: Int, part: Int): Int {
      val rest = 256 - part
      val outer = ((a and 0xFF00FF) * rest + (b and 0xFF00FF) * part) ushr 8 and 0xFF00FF
      val inner = ((a and 0x00FF00) * rest + (b and 0x00FF00) * part) ushr 8 and 0x00FF00
      return outer or inner
    }

    fun of(mesh: String): Ink? = known[mesh] ?: read(mesh)?.also { known.put(mesh, it) }

    private fun read(mesh: String): Ink? {
      val side = sqrt(mesh.length / 6f).toInt()
      if (side < 2 || side * side * 6 != mesh.length) return null
      val colors = IntArray(side * side) { mesh.substring(it * 6, it * 6 + 6).toIntOrNull(16) ?: return null }

      // A smooth curve through four neighbours: straight lines would show as creases.
      val neighbours = IntArray(SIDE * 4)
      val weights = FloatArray(SIDE * 4)
      for (i in weights.indices) {
        val place = (i / 4) * (side - 1f) / (SIDE - 1)
        val neighbour = floor(place).toInt() - 1 + i % 4
        neighbours[i] = neighbour.coerceIn(0, side - 1)
        weights[i] = curve(place - neighbour)
      }

      // First along the rows of the cover, and then from row to row.
      val rows = FloatArray(side * SIDE * 3)
      for (row in 0 until side) {
        for (i in weights.indices) {
          val color = colors[row * side + neighbours[i]]
          val weight = weights[i]
          val at = (row * SIDE + i / 4) * 3
          rows[at] += (color shr 16 and 0xFF) * weight
          rows[at + 1] += (color shr 8 and 0xFF) * weight
          rows[at + 2] += (color and 0xFF) * weight
        }
      }
      val field = IntArray(SIDE * SIDE)
      val line = FloatArray(SIDE * 3)
      for (row in 0 until SIDE) {
        line.fill(0f)
        for (i in row * 4 until row * 4 + 4) {
          val from = neighbours[i] * line.size
          val weight = weights[i]
          for (at in line.indices) line[at] += rows[from + at] * weight
        }
        for (column in 0 until SIDE) {
          field[row * SIDE + column] = (line[column * 3].toInt().coerceIn(0, 255) shl 16) or
            (line[column * 3 + 1].toInt().coerceIn(0, 255) shl 8) or line[column * 3 + 2].toInt().coerceIn(0, 255)
        }
      }
      return Ink(field)
    }

    private fun curve(distance: Float): Float {
      val x = abs(distance)
      return when {
        x < 1f -> (4 - 6 * x * x + 3 * x * x * x) / 6
        x < 2f -> (2 - x) * (2 - x) * (2 - x) / 6
        else -> 0f
      }
    }
  }
}

/**
 * One moment of the flow: tells for every point of a picture which place of the melted cover has
 * come there and how bright it is. [veil], 0…1, is how much darker the lower part is.
 */
internal inline fun flow(
  columns: Int,
  rows: Int,
  time: Float,
  veil: Float,
  paint: (at: Int, u: Float, v: Float, shade: Float) -> Unit,
) {
  val tall = rows / columns.toFloat()
  // The melted cover turns, breathes and is pulled by two slow waves.
  val turn = 0.55f * sin(time * 0.11f) + time * 0.035f
  val zoom = 0.62f + 0.10f * sin(time * 0.17f)
  val cosine = cos(turn) * zoom
  val sine = sin(turn) * zoom
  val driftX = 0.5f + 0.22f * sin(time * 0.13f)
  val driftY = 0.5f + 0.22f * cos(time * 0.10f)
  var at = 0
  for (row in 0 until rows) {
    val y = ((row + 0.5f) / rows - 0.5f) * tall
    val waveX = 0.24f * sin(y * 2.6f + time * 0.42f) + 0.08f * sin(y * 6.1f - time * 0.61f)
    val down = (row + 0.5f) / rows
    val shade = 1f - veil * down * down * (3 - 2 * down)
    for (column in 0 until columns) {
      val x = (column + 0.5f) / columns - 0.5f
      val waveY = 0.24f * Sine.at(x * 2.9f - time * 0.36f) + 0.08f * Sine.at(x * 6.7f + time * 0.55f)
      val px = x + waveX
      val py = y + waveY
      paint(at++, px * cosine - py * sine + driftX, px * sine + py * cosine + driftY, shade)
    }
  }
}

/**
 * A picture of one moment, as sharp as asked: for the widgets, which cannot flow. One step of noise
 * hides the bands that smooth dark colours have on a screen.
 */
internal fun Ink.still(width: Int, height: Int, time: Float, veil: Float): Bitmap {
  val scale = sqrt(4500f / (width.toFloat() * height))
  val columns = (width * scale).toInt().coerceIn(12, 160)
  val rows = (height * scale).toInt().coerceIn(12, 160)
  val points = FloatArray(columns * rows * 3)
  flow(columns, rows, time, veil) { at, u, v, shade ->
    val color = this.at(u, v)
    points[at * 3] = (color shr 16 and 0xFF) * shade
    points[at * 3 + 1] = (color shr 8 and 0xFF) * shade
    points[at * 3 + 2] = (color and 0xFF) * shade
  }

  val lefts = IntArray(width)
  val parts = FloatArray(width)
  for (x in 0 until width) {
    val place = ((x + 0.5f) * columns / width - 0.5f).coerceIn(0f, columns - 1.001f)
    lefts[x] = place.toInt() * 3
    parts[x] = place - place.toInt()
  }
  val picture = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
  val line = FloatArray(columns * 3)
  val pixels = IntArray(width)
  var seed = 0x2545F491
  for (y in 0 until height) {
    val place = ((y + 0.5f) * rows / height - 0.5f).coerceIn(0f, rows - 1.001f)
    val top = place.toInt() * columns * 3
    val down = place - place.toInt()
    for (i in line.indices) line[i] = points[top + i] + (points[top + columns * 3 + i] - points[top + i]) * down
    for (x in 0 until width) {
      seed = seed xor (seed shl 13)
      seed = seed xor (seed ushr 17)
      seed = seed xor (seed shl 5)
      // From -0.5 to 1.5: the noise itself and what rounding takes away.
      val grain = ((seed and 0xFF) + (seed ushr 8 and 0xFF)) / 255f - 0.5f
      val left = lefts[x]
      val part = parts[x]
      val red = (line[left] + (line[left + 3] - line[left]) * part + grain).toInt()
      val green = (line[left + 1] + (line[left + 4] - line[left + 1]) * part + grain).toInt()
      val blue = (line[left + 2] + (line[left + 5] - line[left + 2]) * part + grain).toInt()
      pixels[x] = -0x1000000 or
        (red.coerceIn(0, 255) shl 16) or (green.coerceIn(0, 255) shl 8) or blue.coerceIn(0, 255)
    }
    picture.setPixels(pixels, 0, width, 0, y, width, 1)
  }
  return picture
}
