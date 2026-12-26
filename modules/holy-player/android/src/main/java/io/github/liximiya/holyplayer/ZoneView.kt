package io.github.liximiya.holyplayer

import android.content.Context
import android.view.FocusFinder
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import com.facebook.react.uimanager.util.ReactFindViewUtil
import expo.modules.kotlin.AppContext
import java.lang.ref.WeakReference

/**
 * A part of the screen for those who go from button to button with the arrows of a remote or of a
 * keyboard. What covers it shuts it, and they do not wander underneath. When it is open again, or
 * comes back to the screen, they stand where they were, and at first on the button named [FIRST].
 */
internal open class ZoneView(context: Context, appContext: AppContext) :
  Container(context, appContext), ReactFindViewUtil.OnViewFoundListener {

  private var last: WeakReference<View>? = null

  /** The arrows were here when it was shut. */
  private var wasInside = true

  /** Nobody is taken away from the button they have chosen themselves. */
  private var hasMoved = false

  /** The middle button of the remote has been held so long that it has opened a menu. */
  private var isHeld = false

  var isShut = false
    set(value) {
      if (field == value) return
      field = value
      if (value) {
        wasInside = hasFocus()
        descendantFocusability = FOCUS_BLOCK_DESCENDANTS
        // Other parts are shut together with this one: until then the focus must not run there.
        post { if (isShut && !isInTouchMode) findFocus()?.clearFocus() }
      } else {
        descendantFocusability = FOCUS_BEFORE_DESCENDANTS
        post { if (wasInside || last == null) enter() }
      }
    }

  private fun enter() {
    if (isShut || isInTouchMode || !isAttachedToWindow) return
    val button = last?.get()?.takeIf { it.isAttachedToWindow } ?: ReactFindViewUtil.findView(this, FIRST)
    button?.requestFocus()
  }

  /**
   * A row is often a button with another one inside, at its end. Android goes only to what lies beside,
   * so by itself it would never find the way in, nor the way back to the row.
   */
  override fun focusSearch(focused: View, direction: Int): View? {
    if (direction == FOCUS_RIGHT) {
      focused.getFocusables(direction).firstOrNull { it !== focused }?.let { return it }
    } else if (direction == FOCUS_LEFT) {
      var row = focused.parent
      while (row is ViewGroup && row !== this) {
        // What scrolls can hold the focus too, but it is no button.
        if (row.isFocusable && row.isClickable) {
          return FocusFinder.getInstance().findNextFocus(row, focused, direction) ?: row
        }
        row = row.parent
      }
    }
    return super.focusSearch(focused, direction)
  }

  override fun getNativeId() = FIRST

  /** The first button has come only now, with what the page was waiting for. */
  override fun onViewFound(view: View) {
    post {
      if (isShut || hasMoved || isInTouchMode) return@post
      var parent = view.parent
      while (parent != null && parent !== this) parent = parent.parent
      if (parent != null) view.requestFocus()
    }
  }

  override fun requestChildFocus(child: View, focused: View?) {
    if (!isShut && focused != null) last = WeakReference(focused)
    super.requestChildFocus(child, focused)
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    hasMoved = true
    if (event.keyCode !in PRESS) return super.dispatchKeyEvent(event)
    val isDown = event.action == KeyEvent.ACTION_DOWN
    FocusLight.hold(isDown)
    if (isDown && event.isLongPress) isHeld = openMenu()
    if (!isHeld) return super.dispatchKeyEvent(event)
    // The button has done its work already, letting it go must not press the row.
    if (!isDown) isHeld = false
    return true
  }

  /** A button that is held opens the menu of the row, as a long press of a finger does. */
  private fun openMenu(): Boolean {
    val row = findFocus() ?: return false
    val menu = row.getFocusables(FOCUS_RIGHT).lastOrNull { it !== row } ?: return false
    row.isPressed = false
    return menu.performClick()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    hasMoved = false
    ReactFindViewUtil.addViewListener(this)
    post(::enter)
  }

  override fun onDetachedFromWindow() {
    ReactFindViewUtil.removeViewListener(this)
    super.onDetachedFromWindow()
  }

  private companion object {
    /** `FIRST` in `modules/holy-player/index.ts` */
    const val FIRST = "first"

    /** The middle of the remote, and what stands for it on a keyboard and on a gamepad. */
    val PRESS = setOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_BUTTON_A)
  }
}
