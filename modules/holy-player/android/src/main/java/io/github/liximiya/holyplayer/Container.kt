package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Canvas
import android.graphics.Rect
import android.view.View
import com.facebook.react.uimanager.PointerEvents
import com.facebook.react.uimanager.ReactPointerEventsView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/** A view that holds others. React says where each of them is, so Android must not arrange them in a row. */
internal abstract class Container(context: Context, appContext: AppContext) :
  ExpoView(context, appContext), ReactPointerEventsView {
  /** A finger is meant for what is inside or behind, never for the container. */
  override val pointerEvents: PointerEvents = PointerEvents.BOX_NONE

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit
}

/**
 * Light, colour or glass: something to look at, which a finger goes through.
 *
 * It is painted on a sheet inside, and this view is clipped. React does not clip its views, so
 * Android never knows how far a change in one of them reaches: it draws the whole screen again, and
 * once more for each glass the screen is seen through. What changes on the sheet surely stays here.
 */
internal abstract class Decoration(context: Context, appContext: AppContext) : Container(context, appContext) {
  override val pointerEvents = PointerEvents.NONE

  private val sheet = object : View(context) {
    override fun onDraw(canvas: Canvas) = paint(canvas)
  }

  init {
    addView(sheet)
  }

  protected abstract fun paint(canvas: Canvas)

  /** To be used instead of `invalidate`, which leaves the sheet as it is. */
  fun repaint() = sheet.invalidate()

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    clipBounds = Rect(0, 0, width, height)
    sheet.layout(0, 0, width, height)
  }
}
