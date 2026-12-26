package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Outline
import android.view.View
import android.view.ViewOutlineProvider
import android.view.ViewTreeObserver
import expo.modules.kotlin.AppContext

/**
 * A window that grows from a small capsule to the whole screen while what is seen through it stays
 * in its place. Its first child leads it: as far as that child is moved to the right, so far the
 * window is open. This way the animation runs without JavaScript and without a new layout.
 */
internal class RevealView(context: Context, appContext: AppContext) :
  ZoneView(context, appContext), ViewTreeObserver.OnPreDrawListener {

  // The capsule, in points.
  var fromX = 0f
  var fromY = 0f
  var fromWidth = 0f
  var fromHeight = 0f
  var fromRadius = 0f

  /** The corners of the open window: those of the screen. */
  var toRadius = 0f

  private val density = resources.displayMetrics.density
  private var shown = -1f

  init {
    clipToOutline = true
    outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) = outline(outline)
    }
  }

  private fun outline(outline: Outline) {
    val open = shown.coerceIn(0f, 1f)
    if (open >= 0.999f) {
      outline.setRect(0, 0, width, height)
      return
    }
    // It becomes wide before it becomes tall, as a drop spreads.
    val wide = 1 - (1 - open) * (1 - open)
    fun mix(from: Float, to: Float, part: Float) = (from * density + (to - from * density) * part).toInt()
    val left = mix(fromX, 0f, wide)
    val top = mix(fromY, 0f, open)
    val right = mix(fromX + fromWidth, width.toFloat(), wide)
    val bottom = mix(fromY + fromHeight, height.toFloat(), wide)
    val radius = fromRadius + (toRadius - fromRadius) * open
    outline.setRoundRect(left, top, right, bottom, radius * density)
  }

  /** Called after JavaScript has changed something. */
  fun update() = invalidateOutline()

  override fun onPreDraw(): Boolean {
    val open = (getChildAt(0)?.translationX ?: 0f) / density / WAY
    if (open != shown) {
      shown = open
      invalidateOutline()
    }
    return true
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(this)
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(this)
    super.onDetachedFromWindow()
  }

  private companion object {
    /** The leading child goes so many points while the window opens. */
    const val WAY = 1000f
  }
}
