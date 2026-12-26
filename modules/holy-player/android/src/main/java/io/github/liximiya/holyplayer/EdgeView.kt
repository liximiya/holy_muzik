package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Rect
import android.os.Build
import expo.modules.kotlin.AppContext

/**
 * A place where a finger coming from the edge of the screen belongs to the app. Without it a slider
 * pulled from its very beginning is taken by Android for the gesture "back".
 */
internal class EdgeView(context: Context, appContext: AppContext) : Container(context, appContext) {
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    super.onLayout(changed, left, top, right, bottom)
    if (changed && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      systemGestureExclusionRects = listOf(Rect(0, 0, right - left, bottom - top))
    }
  }
}
