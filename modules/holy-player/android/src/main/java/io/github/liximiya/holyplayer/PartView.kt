package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Canvas
import android.view.ViewTreeObserver
import expo.modules.kotlin.AppContext

/**
 * A part of a long page. Far from the screen nothing of it is drawn: otherwise everything the page has
 * would be gone through for each picture of something alive. A part that seldom changes can also
 * be kept as one picture.
 */
internal class PartView(context: Context, appContext: AppContext) :
  Container(context, appContext), ViewTreeObserver.OnPreDrawListener {

  /** Kept as a picture while it is near. */
  var isPicture = false

  private var isNear = true
  private val place = IntArray(2)

  init {
    // A row of covers goes on beyond the part, to the edges of the screen.
    clipChildren = false
    clipToPadding = false
  }

  /** Called after JavaScript has changed something. */
  fun update() = keep()

  private fun keep() {
    val layer = if (isPicture && isNear) LAYER_TYPE_HARDWARE else LAYER_TYPE_NONE
    if (layerType != layer) setLayerType(layer, null)
  }

  // It is moved by all kinds of parents, and only this is always called.
  override fun onPreDraw(): Boolean {
    val screen = rootView
    val spare = maxOf(screen.width, screen.height) * SPARE
    getLocationInWindow(place)
    val (x, y) = place
    val near = x + width > -spare && x < screen.width + spare && y + height > -spare && y < screen.height + spare
    if (near != isNear) {
      isNear = near
      keep()
      invalidate()
    }
    return true
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (isNear) super.dispatchDraw(canvas)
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
    /** How early it appears, in parts of the screen. */
    const val SPARE = 0.3f
  }
}
