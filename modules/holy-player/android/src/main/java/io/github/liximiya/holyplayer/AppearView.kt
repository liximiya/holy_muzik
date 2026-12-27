package io.github.liximiya.holyplayer

import android.content.Context
import android.view.animation.PathInterpolator
import expo.modules.kotlin.AppContext

/** Fades in when it comes into being, and comes from a little aside if it is told so. */
internal class AppearView(context: Context, appContext: AppContext) : Container(context, appContext) {
  /** How far from its place it starts, in points. */
  var fromX = 0f
  var fromY = 0f

  /** In milliseconds. With no duration it is simply there. */
  var duration = 0
  var delay = 0

  private var hasAppeared = false

  init {
    // What is inside may throw a shadow or go on beyond the edge.
    clipChildren = false
    clipToPadding = false
  }

  /** Otherwise a whole page would be painted aside first, for each picture. */
  override fun hasOverlappingRendering() = false

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (hasAppeared) return
    hasAppeared = true
    if (duration == 0) return
    val density = resources.displayMetrics.density
    alpha = 0f
    translationX = fromX * density
    translationY = fromY * density
    animate().alpha(1f).translationX(0f).translationY(0f)
      .setStartDelay(delay.toLong()).setDuration(duration.toLong()).setInterpolator(EASE_OUT)
  }

  /** A page that is left halfway must be whole when one comes back to it. */
  override fun onDetachedFromWindow() {
    animate().cancel()
    alpha = 1f
    translationX = 0f
    translationY = 0f
    super.onDetachedFromWindow()
  }

  private companion object {
    val EASE_OUT = PathInterpolator(0.23f, 1f, 0.32f, 1f)
  }
}
