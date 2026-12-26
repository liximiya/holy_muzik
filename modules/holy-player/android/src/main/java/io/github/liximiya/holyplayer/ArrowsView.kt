package io.github.liximiya.holyplayer

import android.content.Context
import android.view.KeyEvent
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher

/** Something that is moved to the left and to the right, such as the place in a song: arrows do it too. */
internal class ArrowsView(context: Context, appContext: AppContext) : Container(context, appContext) {
  private val onStep by EventDispatcher<Map<String, Any>>()

  init {
    isFocusable = true
    // A screen reader has its own way to move what is inside.
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
    val way = when (keyCode) {
      KeyEvent.KEYCODE_DPAD_LEFT -> -1
      KeyEvent.KEYCODE_DPAD_RIGHT -> 1
      else -> return super.onKeyDown(keyCode, event)
    }
    // The longer the arrow is held, the farther each step goes.
    onStep(mapOf("by" to way * minOf(6, 1 + event.repeatCount / 6)))
    return true
  }
}
