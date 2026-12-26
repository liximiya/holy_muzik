package io.github.liximiya.holyplayer

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Rect
import android.os.Build
import androidx.core.graphics.ColorUtils
import expo.modules.kotlin.AppContext
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.sin

/**
 * The halo: a ring of light in the colour of the cover. It floats in the air, a spark runs along
 * it, and with music it burns to the beat.
 *
 * It lives on the native side because it changes every frame: JavaScript only says where
 * the ring is and whether it burns. When there is nothing to show, no frames are drawn.
 */
internal open class HaloView(context: Context, appContext: AppContext) :
  Decoration(context, appContext), Beat.Mover {

  // Set from JavaScript, in points.
  var ringWidth = 0f
  var ringHeight = 0f
  var ringTop = 0f
  var thickness = 4f
  var reach = 40f
  var fall = 0f
  var tint = Color.WHITE

  /** Burning, or barely glowing on pause. */
  var isLit = false

  /** False = covered by something: no frames at all. */
  var isActive = true

  /** Follows the music. Otherwise it breathes calmly. */
  var listens = false

  /** One picture without any motion. */
  var isStill = false

  /** Painted once instead of being calculated for each frame, and moves less often. */
  var isSimple = false

  protected val density = resources.displayMetrics.density
  protected val glow = Glow().apply { lit = 0f; birth = 0f; tint = Color.TRANSPARENT }
  private var lamp: Lamp? = null
  private var isLampSimple = false

  // How the ring hangs in the air at this moment.
  protected var roll = 0f
  protected var squash = 1f
  protected var lift = 0f

  private var isOnScreen = false
  private var isWatching = false
  private val visible = Rect()

  /** Seconds since something has changed. */
  private var calmFor = 0f
  private var fromTint = 0
  private var toTint = 0
  private var blend = 1f

  protected val needsMotion: Boolean
    get() = !isStill && isActive && isOnScreen && ValueAnimator.areAnimatorsEnabled()

  /** Whether anything will still change if nobody touches it. */
  private val isMoving: Boolean
    get() = isLit && !isAsleep || isChanging

  /** On its way from one state to another. */
  protected open val isChanging: Boolean
    get() = glow.birth < 1f || blend < 1f || abs(glow.lit - target) > 0.005f

  /** On a weak phone the light without music takes a few breaths and stays as it is, not to warm the hand. */
  private val isAsleep: Boolean
    get() = isSimple && !listens && calmFor > AWAKE

  /** It flares up in every picture. Afterwards half of them look the same; a small ring needs even fewer. */
  override val every: Int
    get() = if (isSimple) 3 else if (glow.birth < 1f) 1 else if (blend < 1f || ringWidth > LARGE) 2 else 3

  private val target: Float
    get() = if (isLit) 1f else DIM

  /** Called after JavaScript has changed something. */
  open fun update() {
    calmFor = 0f
    if (toTint != tint) {
      fromTint = if (glow.tint == Color.TRANSPARENT) tint else glow.tint
      toTint = tint
      blend = 0f
    }
    if (!needsMotion) settle()
    watch(needsMotion && listens && isLit)
    if (needsMotion) Beat.join(this)
    repaint()
  }

  private fun settle() {
    glow.lit = target
    glow.birth = 1f
    glow.tint = tint
    blend = 1f
    if (!listens || !isLit) glow.level = 0.3f
  }

  private fun watch(isWanted: Boolean) {
    if (isWanted == isWatching) return
    isWatching = isWanted
    if (isWanted) Pulse.watch() else Pulse.unwatch()
  }

  override fun onBeat(seconds: Float): Boolean {
    if (!needsMotion) return false
    // Scrolled away: it waits.
    if (!getLocalVisibleRect(visible)) return true
    step(seconds)
    repaint()
    return isMoving
  }

  protected open fun step(seconds: Float) {
    glow.time = (glow.time + seconds) % 3600f
    float(glow.time)
    // The spark runs faster with the music, and faster still on a hit of the bass.
    glow.spark = (glow.spark + seconds * (if (listens && isLit) 1.9f + 2.2f * glow.level else 1.25f)) % TURN
    glow.trail += ((if (isLit) 1f else 0f) - glow.trail) * (1 - exp(-seconds / 0.5f))
    calmFor += seconds
    glow.birth = minOf(1f, glow.birth + seconds / BIRTH)
    glow.lit += (target - glow.lit) * (1 - exp(-seconds / if (isLit) 0.22f else 0.38f))
    val level = if (listens && isLit) Pulse.now() else breath(glow.time)
    // The light flares up at once and goes out slowly, as a lamp does.
    glow.level += (level - glow.level) * (1 - exp(-seconds / if (level > glow.level) 0.028f else 0.20f))
    if (blend < 1f) {
      blend = minOf(1f, blend + seconds / RECOLOUR)
      glow.tint = ColorUtils.blendARGB(fromTint, toTint, blend)
    }
  }

  override fun paint(canvas: Canvas) {
    if (width == 0 || height == 0 || ringWidth <= 0f) return
    glow.x = width / 2f
    glow.y = ringTop * density
    glow.radiusX = ringWidth * density / 2
    glow.radiusY = ringHeight * density / 2
    glow.thickness = thickness * density
    glow.reach = reach * density
    glow.fall = fall * density
    drawBehind(canvas)
    canvas.save()
    canvas.translate(0f, lift * glow.radiusY)
    canvas.rotate(roll, glow.x, glow.y)
    canvas.scale(1f, squash, glow.x, glow.y)
    lamp().draw(canvas, glow, width, height)
    canvas.restore()
    drawBefore(canvas)
  }

  /** What is on the far side of the ring, and what is on the near one. */
  protected open fun drawBehind(canvas: Canvas) = Unit
  protected open fun drawBefore(canvas: Canvas) = Unit

  /** The ring sways as a thing hanging in the air does: never twice in the same way. */
  private fun float(time: Float) {
    roll = 3.4f * sin(time * 0.83f) + 1.7f * sin(time * 1.37f + 1f)
    squash = 1f + 0.17f * sin(time * 0.97f + 0.6f)
    lift = 0.16f * sin(time * 1.21f)
  }

  private fun lamp(): Lamp {
    lamp?.let { if (isLampSimple == isSimple) return it }
    isLampSimple = isSimple
    return (shader() ?: PaintedLamp()).also { lamp = it }
  }

  private fun shader(): Lamp? {
    if (isSimple || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return null
    // A phone that does not understand the shader still gets its light.
    return try {
      ShaderLamp()
    } catch (_: IllegalArgumentException) {
      null
    }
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
    /** On pause the ring stays visible, like a lamp that is off. */
    const val DIM = 0.16f
    const val AWAKE = 25f
    const val TURN = 6.2831855f

    /** Rings wider than this are looked at, so their motion has to be perfectly smooth. */
    const val LARGE = 90f
    const val BIRTH = 1.1f
    const val RECOLOUR = 0.6f
  }
}
