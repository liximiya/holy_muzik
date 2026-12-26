package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Canvas
import android.graphics.ComposeShader
import android.graphics.Paint
import android.graphics.PorterDuff
import android.view.View
import expo.modules.kotlin.AppContext

/**
 * Lies over the upper edge of what scrolls and shows the living colour of the page once more, so
 * everything that goes under it melts into that colour. A [MeltView] would do the same, but it draws
 * its contents aside first, which is too much for a whole page.
 */
internal class CurtainView(context: Context, appContext: AppContext) : Decoration(context, appContext) {
  /** How far from its top it is whole, in points. From there on it melts. */
  var whole = 0f

  private val density = resources.displayMetrics.density
  private val paints = Array(2) { Paint(Paint.FILTER_BITMAP_FLAG or Paint.DITHER_FLAG) }
  private var page: GlassTargetView? = null
  private var made = ""

  /** Called after JavaScript has changed something. */
  fun update() = repaint()

  override fun paint(canvas: Canvas) {
    val colour = page?.colour ?: return
    if (width == 0 || height == 0 || !colour.isReady) return
    var x = -colour.left.toFloat()
    var y = -colour.top.toFloat()
    var view: View = this
    while (view !== page) {
      x += view.left
      y += view.top
      view = view.parent as? View ?: return
    }
    val shape = "${colour.made} $x $y $width $height $whole"
    if (shape != made) {
      made = shape
      val gradient = curtain(y + height, y + whole * density)
      for (index in paints.indices) {
        paints[index].shader = colour.shaderOf(index)?.let { ComposeShader(it, gradient, PorterDuff.Mode.DST_IN) }
      }
    }
    canvas.translate(-x, -y)
    canvas.drawRect(x, y, x + width, y + height, paints[colour.front])
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    var view = parent
    while (view != null && view !is GlassTargetView) view = view.parent
    page = view as? GlassTargetView
    page?.add(this)
  }

  override fun onDetachedFromWindow() {
    page?.remove(this)
    page = null
    super.onDetachedFromWindow()
  }
}
