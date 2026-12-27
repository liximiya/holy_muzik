package io.github.liximiya.holyplayer

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.view.View
import android.view.animation.PathInterpolator

/**
 * Buttons give in under a finger. Nothing is prepared before one is touched: with an animation made
 * ready for each of its buttons, a page needed a quarter longer to open.
 */
internal object Press {
  private const val IN_MS = 120L
  private const val OUT_MS = 180L
  /** So much darker a pressed button is. */
  private const val SHADE = 0.18f
  private val EASE_OUT = PathInterpolator(0.23f, 1f, 0.32f, 1f)

  /** Before Android 10 this was not promised to exist, although it did. */
  private var canFade = true

  private class Sunk(private val button: View) {
    /** As it was before it was touched. */
    private val scaleX = button.scaleX
    private val scaleY = button.scaleY
    var least = 1f
    private var part = 0f
    private var mover: ValueAnimator? = null

    fun go(to: Float, time: Long) {
      mover?.cancel()
      mover = ValueAnimator.ofFloat(part, to).apply {
        duration = time
        interpolator = EASE_OUT
        addUpdateListener {
          show(it.animatedValue as Float)
          if (to == 0f && part == 0f) button.setTag(R.id.holy_press, null)
        }
        start()
      }
    }

    private fun show(next: Float) {
      part = next
      val scale = 1 - (1 - least) * part
      button.scaleX = scaleX * scale
      button.scaleY = scaleY * scale
      fade(button, 1 - SHADE * part)
    }
  }

  /** It gives in, down to this size. */
  fun sink(button: View, scale: Float) {
    val sunk = button.getTag(R.id.holy_press) as? Sunk ?: Sunk(button).also { button.setTag(R.id.holy_press, it) }
    sunk.least = scale
    sunk.go(1f, IN_MS)
  }

  fun rise(button: View) {
    (button.getTag(R.id.holy_press) as? Sunk)?.go(0f, OUT_MS)
  }

  /** Not its opacity: that belongs to React, which may change it at the same moment. */
  @SuppressLint("NewApi")
  private fun fade(button: View, opacity: Float) {
    if (!canFade) return
    try {
      button.transitionAlpha = opacity
    } catch (_: NoSuchMethodError) {
      canFade = false
    }
  }
}
