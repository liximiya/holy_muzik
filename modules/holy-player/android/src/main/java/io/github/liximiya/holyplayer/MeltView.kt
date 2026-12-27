package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Shader
import expo.modules.kotlin.AppContext

/**
 * Lets its contents melt away towards the edges. With a living colour behind the page nothing can
 * simply be covered with a gradient of that colour.
 */
internal class MeltView(context: Context, appContext: AppContext) : Container(context, appContext) {
  // How far from each edge the contents are not yet whole, in points.
  var fromTop = 0f
  var fromBottom = 0f
  var fromLeft = 0f

  private val density = resources.displayMetrics.density
  private val top = eraser()
  private val bottom = eraser()
  private val left = eraser()

  private fun eraser() = Paint().apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN) }

  /** Called after JavaScript has changed something. */
  fun update() {
    paint()
    invalidate()
  }

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    paint()
  }

  private fun paint() {
    top.shader = curtain(0f, fromTop * density)
    bottom.shader = curtain(height.toFloat(), height - fromBottom * density)
    left.shader = curtain(0f, fromLeft * density, isAcross = true)
  }

  override fun dispatchDraw(canvas: Canvas) {
    val isWhole = fromTop <= 0 && fromBottom <= 0 && fromLeft <= 0
    if (width == 0 || height == 0 || isWhole) return super.dispatchDraw(canvas)
    val w = width.toFloat()
    val h = height.toFloat()
    val layer = canvas.saveLayer(0f, 0f, w, h, null)
    super.dispatchDraw(canvas)
    if (fromTop > 0) canvas.drawRect(0f, 0f, w, fromTop * density, top)
    if (fromBottom > 0) canvas.drawRect(0f, h - fromBottom * density, w, h, bottom)
    if (fromLeft > 0) canvas.drawRect(0f, 0f, fromLeft * density, h, left)
    canvas.restoreToCount(layer)
  }
}

/** From nothing to everything, slow at both ends: a straight gradient has a visible beginning. */
internal fun curtain(from: Float, to: Float, isAcross: Boolean = false): Shader {
  val steps = 8
  val colors = IntArray(steps + 1) {
    val part = it / steps.toFloat()
    ((255 * part * part * (3 - 2 * part)).toInt() shl 24) or 0xFFFFFF
  }
  val end = if (to == from) from + 0.01f else to
  return if (isAcross) {
    LinearGradient(from, 0f, end, 0f, colors, null, Shader.TileMode.CLAMP)
  } else {
    LinearGradient(0f, from, 0f, end, colors, null, Shader.TileMode.CLAMP)
  }
}
