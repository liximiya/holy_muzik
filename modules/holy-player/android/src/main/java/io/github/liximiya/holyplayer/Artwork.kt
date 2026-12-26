package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.Uri
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.scale
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.pow
import kotlin.random.Random
import org.json.JSONObject

/**
 * Colours of a cover: single ones for signs and lights, a small mesh of them for [AuraView],
 * and a soft picture for the widgets, which cannot move.
 */
internal object Artwork {
  /** Change after editing the look, so that pictures saved earlier are not reused. */
  private const val VERSION = 4

  private const val GRID = 32
  private const val WIDTH = 144
  private const val HEIGHT = 312
  private const val MAX_FILES = 400

  private const val MESH = 8
  /** White words on anything darker than this have a contrast of 4.5. */
  private const val LIMIT = 0.165f

  /** The wheel of hues is divided into so many parts. */
  private const val HUES = 36
  private const val HUE_STEP = 360f / HUES
  /** Fewer votes than this mean that the cover is black and white. */
  private const val COLORLESS = 0.0016f

  /** A picture of [side]×[side] averages: the same for a small copy of a cover and for a large one. */
  private class Sample(cover: Bitmap, side: Int) {
    val red = FloatArray(side * side)
    val green = FloatArray(side * side)
    val blue = FloatArray(side * side)

    init {
      val picture = if (minOf(cover.width, cover.height) >= side) cover else cover.scale(side, side)
      val row = IntArray(picture.width)
      val points = IntArray(side * side)
      for (y in 0 until picture.height) {
        picture.getPixels(row, 0, row.size, 0, y, row.size, 1)
        val start = y * side / picture.height * side
        for (x in row.indices) {
          val cell = start + x * side / row.size
          red[cell] += (row[x] shr 16 and 0xFF).toFloat()
          green[cell] += (row[x] shr 8 and 0xFF).toFloat()
          blue[cell] += (row[x] and 0xFF).toFloat()
          points[cell]++
        }
      }
      for ((cell, count) in points.withIndex()) {
        red[cell] /= count
        green[cell] /= count
        blue[cell] /= count
      }
    }

    fun color(cell: Int) = Color.rgb(red[cell].toInt(), green[cell].toInt(), blue[cell].toInt())
  }

  /** Blocks: reads the cover and writes a file. */
  fun analyse(context: Context, url: String): Map<String, String> {
    val folder = File(context.cacheDir, "looks").apply { mkdirs() }
    val notes = File(folder, UUID.nameUUIDFromBytes("$VERSION|$url".toByteArray()).toString())
    if (!notes.exists()) {
      val cover = load(context, url)
      notes.writeText(JSONObject(colors(cover) + ("mesh" to mesh(cover))).toString())
      prune(folder)
    }
    val saved = JSONObject(notes.readText())
    return saved.keys().asSequence().associateWith(saved::getString)
  }

  /** Reads a cover no smaller than [side] and, if possible, not much larger. Blocks. */
  fun load(context: Context, url: String, side: Int = 96): Bitmap {
    val bytes = if (url.startsWith("http")) {
      NativeHttp.bytes(url)
    } else {
      context.contentResolver.openInputStream(Uri.parse(url))?.use { it.readBytes() }
        ?: throw IOException("No such cover")
    }
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    options.inJustDecodeBounds = false
    options.inSampleSize = maxOf(1, Integer.highestOneBit(maxOf(1, options.outWidth / side)))
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
      ?: throw IOException("Not a picture")
  }

  /** The colours of the player, all of them shades of the one that the eye finds in the cover. */
  fun colors(cover: Bitmap): Map<String, String> {
    val (hue, saturation) = mainColor(Sample(cover, 48))
    fun shade(saturation: Float, lightness: Float): String {
      val color = ColorUtils.HSLToColor(floatArrayOf(hue, saturation, lightness))
      return "#%06X".format(color and 0xFFFFFF)
    }
    return mapOf(
      "accent" to shade(minOf(saturation, 0.8f), 0.78f),
      "glow" to shade(minOf(saturation, 0.7f), 0.45f),
      // A black-and-white cover is lit with a warm white light.
      "halo" to if (saturation == 0f) "#FFE2BE" else shade(minOf(saturation + 0.3f, 0.95f), 0.66f),
      "surface" to shade(minOf(saturation, 0.42f), 0.16f),
    )
  }

  /**
   * Hue and saturation. Every point of the cover votes for its hue, and the vivid ones count for
   * much more than the pale ones, so a red jacket beats a gray wall behind it.
   */
  private fun mainColor(sample: Sample): Pair<Float, Float> {
    val hsl = Array(sample.red.size) { index ->
      FloatArray(3).also { ColorUtils.colorToHSL(sample.color(index), it) }
    }
    val votes = FloatArray(hsl.size) { index ->
      val (_, saturation, lightness) = hsl[index]
      (saturation * (1 - abs(2 * lightness - 1))).pow(2)
    }
    val wheel = FloatArray(HUES)
    for ((index, vote) in votes.withIndex()) {
      val place = hsl[index][0] / HUE_STEP
      val next = place - floor(place)
      wheel[place.toInt() % HUES] += vote * (1 - next)
      wheel[(place.toInt() + 1) % HUES] += vote * next
    }
    val best = HUE_STEP * wheel.indices.maxBy { index ->
      (-2..2).sumOf { (3 - abs(it)) * wheel[(index + it + HUES) % HUES].toDouble() }
    }
    var weight = 0f
    var turn = 0f
    var saturation = 0f
    for ((index, vote) in votes.withIndex()) {
      val distance = (hsl[index][0] - best + 540) % 360 - 180
      if (abs(distance) > 25) continue
      weight += vote
      turn += distance * vote
      saturation += hsl[index][1] * vote
    }
    if (weight / votes.size < COLORLESS) return 0f to 0f
    return (best + turn / weight + 360) % 360 to saturation / weight
  }

  /**
   * The cover melted into a few large spots: [MESH]×[MESH] colours as `RRGGBB`, row after row.
   * Vivid points count for more than dull ones, or everything would melt into gray, and bright
   * spots are dimmed as far as white words need it.
   */
  private fun mesh(cover: Bitmap): String {
    val fine = MESH * 6
    val sample = Sample(cover, fine)
    val red = FloatArray(MESH * MESH)
    val green = FloatArray(MESH * MESH)
    val blue = FloatArray(MESH * MESH)
    val hsl = FloatArray(3)
    for (spot in red.indices) {
      var weight = 0f
      for (y in 0 until 6) {
        for (x in 0 until 6) {
          val cell = (spot / MESH * 6 + y) * fine + spot % MESH * 6 + x
          ColorUtils.colorToHSL(sample.color(cell), hsl)
          val vote = 0.06f + hsl[1] * hsl[1] * (1 - abs(2 * hsl[2] - 1))
          red[spot] += sample.red[cell] * vote
          green[spot] += sample.green[cell] * vote
          blue[spot] += sample.blue[cell] * vote
          weight += vote
        }
      }
      red[spot] /= weight
      green[spot] /= weight
      blue[spot] /= weight
    }
    // A dark cover is lit up: its brightest spot becomes as bright as the words allow.
    val brightest = red.indices.maxOf { ColorUtils.calculateLuminance(rgb(red[it], green[it], blue[it])) }.toFloat()
    val lift = (LIMIT / maxOf(brightest, 0.001f)).coerceIn(1f, 3.2f)
    return buildString {
      for (spot in red.indices) {
        ColorUtils.colorToHSL(rgb(red[spot], green[spot], blue[spot]), hsl)
        if (hsl[1] > 0.06f) hsl[1] = minOf(0.96f, hsl[1] * 1.30f + 0.06f)
        val vivid = ColorUtils.HSLToColor(hsl)
        val luminance = ColorUtils.calculateLuminance(vivid).toFloat()
        // Luminance is linear, the numbers of a colour are not.
        val change = (minOf(LIMIT, luminance * lift) / maxOf(luminance, 0.0005f)).pow(1 / 2.2f)
        append(
          "%06X".format(
            rgb(Color.red(vivid) * change, Color.green(vivid) * change, Color.blue(vivid) * change) and 0xFFFFFF,
          ),
        )
      }
    }
  }

  private fun rgb(red: Float, green: Float, blue: Float) = Color.rgb(
    red.toInt().coerceIn(0, 255), green.toInt().coerceIn(0, 255), blue.toInt().coerceIn(0, 255),
  )

  fun backdrop(cover: Bitmap): Bitmap {
    val sample = Sample(cover, GRID)
    val red = blur(sample.red)
    val green = blur(sample.green)
    val blue = blur(sample.blue)

    // White text must stay readable on any cover, so bright ones are dimmed more.
    val brightness = red.indices.sumOf { luma(red[it], green[it], blue[it]).toDouble() } / red.size
    val exposure = minOf(1.0, 78.0 / maxOf(brightness, 1.0)).toFloat()

    val random = Random(1)
    val output = IntArray(WIDTH * HEIGHT)
    for (y in 0 until HEIGHT) {
      val v = y.toFloat() / (HEIGHT - 1)
      val shade = exposure * (1f - 0.5f * v)
      for (x in 0 until WIDTH) {
        val u = x.toFloat() / (WIDTH - 1)
        val r = sample(red, u, v)
        val g = sample(green, u, v)
        val b = sample(blue, u, v)
        val gray = luma(r, g, b)
        // One step of noise hides the bands that smooth dark gradients have on 8-bit screens.
        val grain = random.nextFloat() - random.nextFloat()
        fun channel(value: Float) =
          ((gray + (value - gray) * 1.35f) * shade + grain).toInt().coerceIn(0, 255)
        output[y * WIDTH + x] = Color.rgb(channel(r), channel(g), channel(b))
      }
    }
    return Bitmap.createBitmap(output, WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
  }

  private fun luma(r: Float, g: Float, b: Float) = 0.299f * r + 0.587f * g + 0.114f * b

  /** Three box blurs in a row look the same as a real Gaussian one. */
  private fun blur(source: FloatArray): FloatArray {
    var current = source
    repeat(3) {
      current = boxBlur(current, stepX = 1, stepY = 0)
      current = boxBlur(current, stepX = 0, stepY = 1)
    }
    return current
  }

  private fun boxBlur(source: FloatArray, stepX: Int, stepY: Int): FloatArray {
    val radius = 4
    return FloatArray(source.size) { index ->
      val x = index % GRID
      val y = index / GRID
      var sum = 0f
      for (offset in -radius..radius) {
        val sx = (x + offset * stepX).coerceIn(0, GRID - 1)
        val sy = (y + offset * stepY).coerceIn(0, GRID - 1)
        sum += source[sy * GRID + sx]
      }
      sum / (2 * radius + 1)
    }
  }

  private fun sample(source: FloatArray, u: Float, v: Float): Float {
    val x = u * (GRID - 1)
    val y = v * (GRID - 1)
    val left = x.toInt()
    val top = y.toInt()
    val right = minOf(left + 1, GRID - 1)
    val bottom = minOf(top + 1, GRID - 1)
    val fx = x - left
    val fy = y - top
    val upper = source[top * GRID + left] * (1 - fx) + source[top * GRID + right] * fx
    val lower = source[bottom * GRID + left] * (1 - fx) + source[bottom * GRID + right] * fx
    return upper * (1 - fy) + lower * fy
  }

  private fun prune(folder: File) {
    val files = folder.listFiles() ?: return
    if (files.size <= MAX_FILES) return
    files.sortedBy(File::lastModified).take(files.size - MAX_FILES / 2).forEach(File::delete)
  }
}
