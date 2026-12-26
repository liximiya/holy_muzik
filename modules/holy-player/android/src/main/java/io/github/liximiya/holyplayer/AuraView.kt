package io.github.liximiya.holyplayer

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import expo.modules.kotlin.AppContext
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * The living colour everything lies on: the cover itself, melted and slowly flowing.
 *
 * It is calculated for a picture of a few thousand points and stretched over the screen by the
 * graphics chip, so a moment of it costs less than a line of text, on weak phones too.
 */
internal class AuraView(context: Context, appContext: AppContext) :
  Decoration(context, appContext), Beat.Mover {

  /** The colours of the cover: a square of `RRGGBB`, row after row. */
  var mesh = ""

  /** 0…1, how much darker the lower part is, where the words are. */
  var veil = 0.5f

  /** 0…1, how bright all of it is. */
  var light = 1f

  /** False = covered by something: no frames at all. */
  var isActive = true

  /** Flows faster and breathes with the bass. */
  var listens = false

  /** Music plays. Without it the colour flows for a while and comes to rest, not to warm the hand. */
  var isAwake = false

  /** Changes colours, but does not flow by itself. */
  var isStill = false

  /** Where new colours spread from, in parts of the view. */
  var originX = 0.5f
  var originY = 0.9f

  private var shownMesh: String? = null
  private var from = Ink()
  private var to = Ink()
  private var blend = 1f

  private var columns = 0
  private var rows = 0
  private var pixels = IntArray(0)
  private var distances = FloatArray(0)
  private var farthest = 1f

  // Two in turn: one is still being shown while the other is painted.
  private val pictures = arrayOfNulls<Bitmap>(2)
  private val paints = Array(2) { Paint(Paint.FILTER_BITMAP_FLAG or Paint.DITHER_FLAG) }

  /** Which of the two is shown. */
  var front = 0
    private set

  /** Grows when both have become new. */
  var made = 0
    private set

  val isReady: Boolean get() = shownMesh != null && columns > 0

  fun shaderOf(picture: Int): Shader? = paints[picture].shader

  private var isOnScreen = false
  private var isWatching = false
  private var level = 0f
  private var calmFor = 0f

  private val canMove: Boolean
    get() = isActive && isOnScreen && ValueAnimator.areAnimatorsEnabled()

  /** New colours are spreading: it changes much faster than when it only flows. */
  val isChanging: Boolean get() = blend < 1f

  /** The flow is so slow that one of fifteen pictures a second differs from the next by one shade of 256. */
  override val every: Int get() = if (isChanging || listens) 2 else 4

  /** Called after JavaScript has changed something. */
  fun update() {
    calmFor = 0f
    if (mesh != shownMesh && mesh.isNotEmpty()) {
      val ink = Ink.of(mesh)
      if (ink != null) {
        val isFirst = shownMesh == null
        shownMesh = mesh
        if (isFirst || !canMove) {
          to = ink
          blend = 1f
        } else {
          from = if (blend < 1f) from.mixed(to, blend) else to
          to = ink
          blend = 0f
        }
      }
    }
    watch(canMove && listens && !isStill)
    paintNow()
    if (canMove && (!isStill || isChanging)) Beat.join(this)
  }

  private fun watch(isWanted: Boolean) {
    if (isWanted == isWatching) return
    isWatching = isWanted
    if (isWanted) Pulse.watch() else Pulse.unwatch()
  }

  override fun onBeat(seconds: Float): Boolean {
    if (!canMove) return false
    calmFor += seconds
    val isResting = !isAwake && calmFor > AWAKE
    if (!isStill) Flow.advance(seconds, if (isResting) 0f else if (listens) 1f else 0.6f)
    if (blend < 1f) blend = minOf(1f, blend + seconds / SPREAD)
    val heard = if (isWatching) Pulse.now() else 0f
    level += (heard - level) * (1 - exp(-seconds / if (heard > level) 0.05f else 0.35f))
    paintNow()
    return isChanging || !isStill && !(isResting && Flow.hasStopped)
  }

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    if (width == 0 || height == 0) return
    val scale = sqrt(POINTS / (width.toFloat() * height))
    columns = (width * scale).toInt().coerceIn(12, 160)
    rows = (height * scale).toInt().coerceIn(12, 160)
    pixels = IntArray(columns * rows)
    distances = FloatArray(columns * rows)
    val toView = Matrix().apply { setScale(width / columns.toFloat(), height / rows.toFloat()) }
    for (i in 0..1) {
      val picture = Bitmap.createBitmap(columns, rows, Bitmap.Config.ARGB_8888)
      pictures[i] = picture
      paints[i].shader = BitmapShader(picture, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
        setLocalMatrix(toView)
      }
    }
    made += 1
    paintNow()
  }

  /** One moment of the flow. */
  private fun paintNow() {
    if (columns == 0 || shownMesh == null) return
    val tall = rows / columns.toFloat()
    val time = Flow.time
    val isSpreading = blend < 1f
    if (isSpreading) measure(tall)
    val edge = blend * blend * (3 - 2 * blend) * (farthest + SOFTNESS)

    // The melted cover turns, breathes and is pulled by two slow waves.
    val turn = 0.55f * sin(time * 0.11f) + time * 0.035f
    val zoom = 0.62f + 0.10f * sin(time * 0.17f)
    val cosine = cos(turn) * zoom
    val sine = sin(turn) * zoom
    val driftX = 0.5f + 0.22f * sin(time * 0.13f)
    val driftY = 0.5f + 0.22f * cos(time * 0.10f)
    val bright = light * (1f + 0.16f * level)

    var at = 0
    for (row in 0 until rows) {
      val y = ((row + 0.5f) / rows - 0.5f) * tall
      val waveX = 0.24f * sin(y * 2.6f + time * 0.42f) + 0.08f * sin(y * 6.1f - time * 0.61f)
      val down = (row + 0.5f) / rows
      val shade = bright * (1f - veil * down * down * (3 - 2 * down))
      for (column in 0 until columns) {
        val x = (column + 0.5f) / columns - 0.5f
        val waveY = 0.24f * SINE.at(x * 2.9f - time * 0.36f) + 0.08f * SINE.at(x * 6.7f + time * 0.55f)
        val px = x + waveX
        val py = y + waveY
        val u = px * cosine - py * sine + driftX
        val v = px * sine + py * cosine + driftY
        val new = to.at(u, v)
        val color = if (isSpreading) {
          val part = ((edge - distances[at]) / SOFTNESS).coerceIn(0f, 1f)
          if (part >= 1f) new else mix(from.at(u, v), new, part * part * (3 - 2 * part))
        } else {
          new
        }
        val red = ((color shr 16 and 0xFF) * shade).toInt()
        val green = ((color shr 8 and 0xFF) * shade).toInt()
        val blue = ((color and 0xFF) * shade).toInt()
        pixels[at++] = -0x1000000 or
          (minOf(red, 255) shl 16) or (minOf(green, 255) shl 8) or minOf(blue, 255)
      }
    }
    front = 1 - front
    pictures[front]?.setPixels(pixels, 0, columns, 0, 0, columns, rows)
    repaint()
  }

  private fun measure(tall: Float) {
    farthest = 0f
    for (row in 0 until rows) {
      for (column in 0 until columns) {
        val far = hypot(
          (column + 0.5f) / columns - originX,
          ((row + 0.5f) / rows - originY) * tall,
        )
        distances[row * columns + column] = far
        if (far > farthest) farthest = far
      }
    }
  }

  public override fun paint(canvas: Canvas) {
    if (shownMesh != null) canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paints[front])
  }

  override fun onVisibilityAggregated(isVisible: Boolean) {
    super.onVisibilityAggregated(isVisible)
    isOnScreen = isVisible
    update()
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    isOnScreen = false
    watch(false)
    Beat.leave(this)
  }

  private companion object {
    const val POINTS = 4500f

    /** Seconds. */
    const val AWAKE = 15f
    const val SPREAD = 1.15f
    const val SOFTNESS = 0.55f

    fun mix(a: Int, b: Int, part: Float): Int {
      val red = (a shr 16 and 0xFF) + ((b shr 16 and 0xFF) - (a shr 16 and 0xFF)) * part
      val green = (a shr 8 and 0xFF) + ((b shr 8 and 0xFF) - (a shr 8 and 0xFF)) * part
      val blue = (a and 0xFF) + ((b and 0xFF) - (a and 0xFF)) * part
      return (red.toInt() shl 16) or (green.toInt() shl 8) or blue.toInt()
    }
  }
}

/** One clock for all pages: the colour goes on flowing from the same place on every one of them. */
private object Flow {
  var time = 40f
    private set
  private var pace = 0.6f

  val hasStopped: Boolean get() = pace < 0.01f

  /** Only one page is seen at a time, so only one of them moves it on. */
  fun advance(seconds: Float, wanted: Float) {
    pace += (wanted - pace) * minOf(1f, seconds * 1.5f)
    time += seconds * pace
  }
}

private object SINE {
  private const val SIZE = 1024
  private const val TURN = 6.2831855f
  private val table = FloatArray(SIZE) { sin(it * TURN / SIZE) }

  fun at(angle: Float): Float = table[floor(angle * (SIZE / TURN)).toInt() and (SIZE - 1)]
}

/** The colours of a cover as one smooth field without borders: beyond its edge it is mirrored. */
private class Ink(private val field: IntArray = IntArray(SIDE * SIDE)) {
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

    fun of(mesh: String): Ink? {
      val side = sqrt(mesh.length / 6f).toInt()
      if (side < 2 || side * side * 6 != mesh.length) return null
      val colors = IntArray(side * side) { mesh.substring(it * 6, it * 6 + 6).toIntOrNull(16) ?: return null }
      val field = IntArray(SIDE * SIDE)
      for (row in 0 until SIDE) {
        val y = row * (side - 1f) / (SIDE - 1)
        for (column in 0 until SIDE) {
          val x = column * (side - 1f) / (SIDE - 1)
          var red = 0f
          var green = 0f
          var blue = 0f
          val top = floor(y).toInt()
          val left = floor(x).toInt()
          // A smooth curve through the neighbours: straight lines would show as creases.
          for (j in -1..2) {
            val wy = curve(y - (top + j))
            for (i in -1..2) {
              val weight = wy * curve(x - (left + i))
              val color = colors[(top + j).coerceIn(0, side - 1) * side + (left + i).coerceIn(0, side - 1)]
              red += (color shr 16 and 0xFF) * weight
              green += (color shr 8 and 0xFF) * weight
              blue += (color and 0xFF) * weight
            }
          }
          field[row * SIDE + column] = (red.toInt().coerceIn(0, 255) shl 16) or
            (green.toInt().coerceIn(0, 255) shl 8) or blue.toInt().coerceIn(0, 255)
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
