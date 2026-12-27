package io.github.liximiya.holyplayer

import android.app.Activity
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.EditText
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import com.facebook.react.common.annotations.UnstableReactNativeAPI
import com.facebook.react.uimanager.BackgroundStyleApplicator
import com.facebook.react.uimanager.style.BorderRadiusProp
import java.lang.ref.WeakReference
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Shows which button the arrows of a remote or a keyboard stand on: a ring of light that flies from
 * one to the next. It lies over everything in the window, so no button has to know about it, and
 * those who touch the screen never see it.
 */
internal class FocusLight private constructor(private val root: ViewGroup) :
  Drawable(),
  ViewTreeObserver.OnGlobalFocusChangeListener,
  ViewTreeObserver.OnTouchModeChangeListener,
  ViewTreeObserver.OnPreDrawListener {

  /** The outline of a button and how round its corners are. */
  private class Shape {
    val rect = RectF()
    var radius = 0f

    fun set(other: Shape) {
      rect.set(other.rect)
      radius = other.radius
    }

    fun mix(from: Shape, to: Shape, part: Float) {
      fun between(a: Float, b: Float) = a + (b - a) * part
      rect.set(
        between(from.rect.left, to.rect.left),
        between(from.rect.top, to.rect.top),
        between(from.rect.right, to.rect.right),
        between(from.rect.bottom, to.rect.bottom),
      )
      radius = between(from.radius, to.radius)
    }
  }

  private val density = root.resources.displayMetrics.density
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    color = Color.WHITE
  }
  private val body = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(24, 255, 255, 255) }

  private var button: WeakReference<View>? = null
  private val from = Shape()
  private val shown = Shape()
  private val wanted = Shape()
  private var leftAt = 0L
  private var isFlying = false
  private var isWatching = false

  /** The button is gone, and the next one is being looked for: the light stays and then flies on from here. */
  private var isWaiting = false
  private val stopWaiting = Runnable { if (isWaiting) hide() }

  /** The middle button of the remote is down, and the ring closes around the button on the screen. */
  private var isHeld = false
  private var grip = 0f

  override fun onGlobalFocusChanged(oldFocus: View?, newFocus: View?) {
    // Android would draw a pale square over the button.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) newFocus?.defaultFocusHighlightEnabled = false
    if (newFocus == null && isWatching && !root.isInTouchMode) return linger()
    if (newFocus == null || root.isInTouchMode || isPage(newFocus)) return hide()
    isWaiting = false
    val isSeen = !shown.rect.isEmpty
    button = WeakReference(newFocus)
    locate(newFocus)
    if (isSeen) from.set(shown) else spread()
    leftAt = SystemClock.uptimeMillis()
    isFlying = true
    if (!isWatching) {
      isWatching = true
      root.viewTreeObserver.addOnPreDrawListener(this)
    }
    root.invalidate()
  }

  private fun linger() {
    isWaiting = true
    root.removeCallbacks(stopWaiting)
    root.postDelayed(stopWaiting, PATIENCE)
  }

  /** The first light comes from a slightly larger ring. */
  private fun spread() {
    from.set(wanted)
    from.rect.inset(-14 * density, -14 * density)
    from.radius += 14 * density
  }

  override fun onTouchModeChanged(isInTouchMode: Boolean) {
    if (isInTouchMode) hide()
  }

  private fun hide() {
    if (button == null) return
    button = null
    isFlying = false
    isWaiting = false
    if (isWatching) {
      isWatching = false
      root.viewTreeObserver.removeOnPreDrawListener(this)
    }
    invalidateSelf()
    shown.rect.setEmpty()
  }

  /** A page with nothing to press holds the focus itself: the arrows scroll it. */
  private fun isPage(view: View) = view is ScrollView || view is HorizontalScrollView

  /** Buttons move: pages scroll, sheets rise. The light keeps up with them. */
  override fun onPreDraw(): Boolean {
    if (isWaiting) return true
    val button = button?.get()
    if (button == null || !button.isAttachedToWindow || !button.isShown) {
      hide()
      return true
    }
    val goal = if (isHeld) 1f else 0f
    val isGripping = abs(goal - grip) > 0.02f
    grip = if (isGripping) grip + (goal - grip) * 0.3f else goal
    locate(button)
    if (isFlying || isGripping || !isClose(shown.rect, wanted.rect)) step(isGripping)
    return true
  }

  private fun isClose(a: RectF, b: RectF) =
    abs(a.left - b.left) < 0.5f && abs(a.top - b.top) < 0.5f &&
      abs(a.right - b.right) < 0.5f && abs(a.bottom - b.bottom) < 0.5f

  private fun step(isGripping: Boolean) {
    val part = ((SystemClock.uptimeMillis() - leftAt).toFloat() / FLIGHT).coerceIn(0f, 1f)
    val rest = 1 - part
    isFlying = part < 1
    place()
    if (isFlying) shown.mix(from, wanted, 1 - rest * rest * rest) else shown.set(wanted)
    place()
    if (isFlying || isGripping) root.postInvalidateOnAnimation()
  }

  /** Only the part of the window where the light is gets drawn again. */
  private fun place() {
    val air = (REACH + 2) * density
    val area = shown.rect
    setBounds(
      (area.left - air).roundToInt(), (area.top - air).roundToInt(),
      (area.right + air).roundToInt(), (area.bottom + air).roundToInt(),
    )
    invalidateSelf()
  }

  /** Words are typed into a part of the field, but what one sees is the whole piece of glass. */
  private fun frameOf(focused: View): View {
    val field = focused.parent as? ViewGroup ?: return focused
    return if (focused is EditText && glassUnder(field) != null) field else focused
  }

  private fun glassUnder(view: ViewGroup): GlassView? {
    for (index in 0 until view.childCount) {
      val glass = view.getChildAt(index) as? GlassView
      if (glass?.width == view.width) return glass
    }
    return null
  }

  /** Where the button is in the window, with everything that moves or scales it on the way. */
  private fun locate(focused: View) {
    val button = frameOf(focused)
    val area = wanted.rect
    area.set(0f, 0f, button.width.toFloat(), button.height.toFloat())
    wanted.radius = radiusOf(button)
    var view: View = button
    while (view !== root) {
      if (!view.matrix.isIdentity) view.matrix.mapRect(area)
      val parent = view.parent as? View ?: break
      area.offset((view.left - parent.scrollX).toFloat(), (view.top - parent.scrollY).toFloat())
      view = parent
    }
    val gap = GAP * density * (1 - 1.4f * grip)
    area.inset(-gap, -gap)
    wanted.radius += gap
  }

  @OptIn(UnstableReactNativeAPI::class)
  private fun radiusOf(view: View): Float {
    val half = minOf(view.width, view.height) / 2f
    val own = BackgroundStyleApplicator.getBorderRadius(view, BorderRadiusProp.BORDER_RADIUS)
      ?.resolve(half * 2 / density) ?: 0f
    if (own > 0) return minOf(own * density, half)
    // Often the shape is that of the glass which lies under the words.
    val glass = (view as? ViewGroup)?.let(::glassUnder)
    if (glass != null) return minOf(glass.radius * density, half)
    // A sign without anything around it.
    val isRound = abs(view.width - view.height) < 6 * density && half < 40 * density
    return if (isRound) half else minOf(PLAIN * density, half)
  }

  override fun draw(canvas: Canvas) {
    val area = shown.rect
    if (area.isEmpty) return
    canvas.drawRoundRect(area, shown.radius, shown.radius, body)
    for ((width, light) in GLOW) {
      line.strokeWidth = width * density
      line.alpha = light
      canvas.drawRoundRect(area, shown.radius, shown.radius, line)
    }
  }

  override fun setAlpha(alpha: Int) = Unit
  override fun setColorFilter(filter: ColorFilter?) = Unit

  @Deprecated("Nobody asks for it any more", ReplaceWith("PixelFormat.TRANSLUCENT"))
  override fun getOpacity() = PixelFormat.TRANSLUCENT

  companion object {
    /** In milliseconds. The arrow may be held down, and the next button must not wait. */
    private const val FLIGHT = 190f

    /** How long the light stays where a button was, in milliseconds. */
    private const val PATIENCE = 120L

    /** Between the button and the light, in points. */
    private const val GAP = 3f

    /** Half of the widest glow. */
    private const val REACH = 11

    /** The corners of a button that says nothing about them. */
    private const val PLAIN = 16f

    /** From the soft glow to the bright line: how wide, how light. */
    private val GLOW = listOf(22f to 14, 14f to 22, 8f to 38, 2.4f to 245)

    private var last: WeakReference<FocusLight>? = null

    /** Where the button is on the screen that the arrows stand on, or have just stood on. */
    fun place(): RectF? = last?.get()?.takeIf { it.button != null }?.let { RectF(it.wanted.rect) }

    /** The middle button of the remote has been pressed or let go. */
    fun hold(isDown: Boolean) {
      val light = last?.get() ?: return
      if (light.isHeld == isDown) return
      light.isHeld = isDown
      if (light.button != null) light.root.invalidate()
    }

    fun attach(activity: Activity) {
      val root = activity.window.decorView as? ViewGroup ?: return
      if (last?.get()?.root === root) return
      val light = FocusLight(root)
      last = WeakReference(light)
      root.overlay.add(light)
      root.viewTreeObserver.addOnGlobalFocusChangeListener(light)
      root.viewTreeObserver.addOnTouchModeChangeListener(light)
      root.findFocus()?.let { light.onGlobalFocusChanged(null, it) }
    }
  }
}
