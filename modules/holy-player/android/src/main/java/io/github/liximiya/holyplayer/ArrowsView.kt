package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Rect
import android.view.KeyEvent
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher

/**
 * Something that a finger moves: the arrows of a remote do it too. The place in a song goes to the
 * left and to the right as soon as one stands on it. A song in a list [isCarried] up and down, but
 * only between two presses of the middle button, or the arrows could not pass it by.
 */
internal class ArrowsView(context: Context, appContext: AppContext) : Container(context, appContext) {
  private val onStep by EventDispatcher<Map<String, Any>>()
  private val onTake by EventDispatcher<Map<String, Any>>()

  var isCarried = false

  private var isTaken = false
    set(value) {
      if (field == value) return
      field = value
      onTake(mapOf("isTaken" to value))
    }

  init {
    // At both ends of a line its round handle sticks out.
    clipChildren = false
    clipToPadding = false
    isFocusable = true
    // A screen reader has its own way to move what is inside.
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
    if (isCarried) return carry(keyCode, event) || super.onKeyDown(keyCode, event)
    val way = when (keyCode) {
      KeyEvent.KEYCODE_DPAD_LEFT -> -1
      KeyEvent.KEYCODE_DPAD_RIGHT -> 1
      else -> return super.onKeyDown(keyCode, event)
    }
    // The longer the arrow is held, the farther each step goes.
    onStep(mapOf("by" to way * minOf(6, 1 + event.repeatCount / 6)))
    return true
  }

  private fun carry(keyCode: Int, event: KeyEvent): Boolean {
    when (keyCode) {
      in ZoneView.PRESS -> if (event.repeatCount == 0) isTaken = !isTaken
      KeyEvent.KEYCODE_DPAD_UP -> if (isTaken) onStep(mapOf("by" to -1))
      KeyEvent.KEYCODE_DPAD_DOWN -> if (isTaken) onStep(mapOf("by" to 1))
      KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> Unit
      else -> return false
    }
    return isTaken || keyCode in ZoneView.PRESS
  }

  override fun onFocusChanged(gainFocus: Boolean, direction: Int, before: Rect?) {
    super.onFocusChanged(gainFocus, direction, before)
    if (!gainFocus) isTaken = false
  }
}
