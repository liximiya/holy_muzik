package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Canvas
import android.graphics.ComposeShader
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.os.Build
import android.view.View
import android.view.ViewTreeObserver
import expo.modules.kotlin.AppContext

/**
 * Lies over the upper edge of what scrolls and shows the living colour of the page once more, so
 * everything that goes under it melts into that colour. A [MeltView] would do the same, but it draws
 * its contents aside first, which is too much for a whole page.
 */
internal class CurtainView(context: Context, appContext: AppContext) :
  Decoration(context, appContext), ViewTreeObserver.OnPreDrawListener {

  /** How far from its top it is whole, in points. From there on it melts. */
  var whole = 0f

  private val density = resources.displayMetrics.density
  private val paints = Array(2) { Paint(Paint.FILTER_BITMAP_FLAG or Paint.DITHER_FLAG) }
  private val eraser = Paint().apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN) }
  private var page: GlassTargetView? = null
  private var made = ""

  /** Where it is on the colour of the page. */
  private val place = FloatArray(2)

  /** Called after JavaScript has changed something. */
  fun update() = repaint()

  override fun paint(canvas: Canvas) {
    val colour = page?.colour ?: return
    if (width == 0 || height == 0 || !colour.isReady || !locate(colour)) return
    val (x, y) = place
    val shape = "${colour.made} $x $y $width $height $whole"
    if (shape != made) {
      made = shape
      val gradient = curtain(y + height, y + whole * density)
      eraser.shader = gradient
      for (index in paints.indices) {
        paints[index].shader = colour.shaderOf(index)?.let {
          if (CAN_COMPOSE) ComposeShader(it, gradient, PorterDuff.Mode.DST_IN) else it
        }
      }
    }
    canvas.translate(-x, -y)
    if (CAN_COMPOSE) {
      canvas.drawRect(x, y, x + width, y + height, paints[colour.front])
    } else {
      val layer = canvas.saveLayer(x, y, x + width, y + height, null)
      canvas.drawRect(x, y, x + width, y + height, paints[colour.front])
      canvas.drawRect(x, y, x + width, y + height, eraser)
      canvas.restoreToCount(layer)
    }
  }

  private fun locate(colour: View): Boolean {
    var x = -colour.left.toFloat()
    var y = -colour.top.toFloat()
    var view: View = this
    while (view !== page) {
      x += view.left
      y += view.top
      view = view.parent as? View ?: return false
    }
    place[0] = x
    place[1] = y
    return true
  }

  /** What stands above it has grown and moved it, and there the colour is another one. */
  override fun onPreDraw(): Boolean {
    val (x, y) = place
    val colour = page?.colour
    if (colour != null && locate(colour) && (place[0] != x || place[1] != y)) repaint()
    return true
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnPreDrawListener(this)
    var view = parent
    while (view != null && view !is GlassTargetView) view = view.parent
    page = view as? GlassTargetView
    page?.add(this)
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(this)
    page?.remove(this)
    page = null
    super.onDetachedFromWindow()
  }

  private companion object {
    /** Android 11 and 12 forget to smooth a picture inside of another shader, and cannot be told to. */
    val CAN_COMPOSE = Build.VERSION.SDK_INT !in Build.VERSION_CODES.R..Build.VERSION_CODES.S_V2
  }
}
