package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.os.Build
import expo.modules.kotlin.AppContext
import kotlin.math.exp
import kotlin.math.hypot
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

  /** It is painted only before it is drawn: several things may change at once, and a covered page is not seen. */
  private var isStale = false

  private var isOnScreen = false
  private var isWatching = false
  private var level = 0f
  private var calmFor = 0f

  private val canMove: Boolean
    get() = isActive && isOnScreen && Beat.isWelcome(context)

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
    renew()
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
    renew()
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
        // Without this it would be drawn in squares wherever it is only a part of another shader.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) filterMode = BitmapShader.FILTER_MODE_LINEAR
      }
    }
    made += 1
    renew()
  }

  private fun renew() {
    isStale = true
    repaint()
  }

  /** One moment of the flow. */
  private fun paintMoment() {
    val isSpreading = blend < 1f
    if (isSpreading) measure(rows / columns.toFloat())
    val edge = blend * blend * (3 - 2 * blend) * (farthest + SOFTNESS)
    val bright = light * (1f + 0.16f * level)

    flow(columns, rows, Flow.time, veil) { at, u, v, shade ->
      val new = to.at(u, v)
      val color = if (isSpreading) {
        val part = ((edge - distances[at]) / SOFTNESS).coerceIn(0f, 1f)
        if (part >= 1f) new else mix(from.at(u, v), new, part * part * (3 - 2 * part))
      } else {
        new
      }
      val red = ((color shr 16 and 0xFF) * shade * bright).toInt()
      val green = ((color shr 8 and 0xFF) * shade * bright).toInt()
      val blue = ((color and 0xFF) * shade * bright).toInt()
      pixels[at] = -0x1000000 or
        (minOf(red, 255) shl 16) or (minOf(green, 255) shl 8) or minOf(blue, 255)
    }
    front = 1 - front
    pictures[front]?.setPixels(pixels, 0, columns, 0, 0, columns, rows)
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
    if (!isReady) return
    if (isStale) {
      isStale = false
      paintMoment()
    }
    canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paints[front])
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
