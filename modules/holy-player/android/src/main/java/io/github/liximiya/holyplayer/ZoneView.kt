package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Rect
import android.graphics.RectF
import android.os.SystemClock
import android.view.FocusFinder
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.HorizontalScrollView
import android.widget.ScrollView
import com.facebook.react.uimanager.util.ReactFindViewUtil
import com.facebook.react.views.view.ReactViewGroup
import expo.modules.kotlin.AppContext
import java.lang.ref.WeakReference
import kotlin.math.hypot

/**
 * A part of the screen for those who go from button to button with the arrows of a remote or of a
 * keyboard. What covers it shuts it, and they do not wander underneath. When it is open again, or
 * comes back to the screen, they stand where they were, and at first on the button named [FIRST].
 */
internal open class ZoneView(context: Context, appContext: AppContext) :
  Container(context, appContext), ReactFindViewUtil.OnViewFoundListener {

  private var last: WeakReference<View>? = null

  /** That button is in this very part, not in another one inside of it. */
  private var isMine = false

  /** The button has gone from under the arrows, and for a moment they stand nowhere. */
  private var isLost = false

  /** The arrows were here when it was shut. */
  private var wasInside = true

  /** It has been opened, and the arrows are to be led to a button as soon as there is one to be seen. */
  private var isWaiting = false
  private var openedAt = 0L
  private val beforeDraw = ViewTreeObserver.OnPreDrawListener {
    if (hasMoved || isShut || isInTouchMode || enter()) stopWaiting()
    true
  }

  /** Nobody is taken away from the button they have chosen themselves. */
  private val hasMoved get() = movedAt > openedAt

  /** The middle button of the remote has been held so long that it has opened a menu. */
  private var isHeld = false

  /** It stands beside a page: one comes to it by going left, and it never calls anybody. */
  var isAside = false

  var isShut = false
    set(value) {
      if (field == value) return
      field = value
      if (value) {
        wasInside = hasFocus()
        descendantFocusability = FOCUS_BLOCK_DESCENDANTS
        // Other parts are shut together with this one: until then the focus must not run there.
        post { if (isShut && !isInTouchMode) leave() }
      } else {
        descendantFocusability = FOCUS_BEFORE_DESCENDANTS
        if (wasInside || (last == null && !isAside)) lead()
      }
    }

  /** Not at once: just now the page is being put together, and its first button may not have its place yet. */
  private fun lead() {
    openedAt = SystemClock.uptimeMillis()
    if (isWaiting || isInTouchMode || !isAttachedToWindow) return
    isWaiting = true
    viewTreeObserver.addOnPreDrawListener(beforeDraw)
  }

  private fun stopWaiting() {
    if (isWaiting) viewTreeObserver.removeOnPreDrawListener(beforeDraw)
    isWaiting = false
  }

  /** Another part is going to be opened and will call the focus itself. */
  private fun leave() {
    isLeaving = true
    findFocus()?.clearFocus()
    isLeaving = false
  }

  private fun enter(): Boolean {
    if (isInTouchMode || !isAttachedToWindow || !isOpen(this)) return false
    if (take(remembered())) return true
    val page = if (isAside) this else page() ?: this
    if (page !== this) return page.enter()
    if (take(ReactFindViewUtil.findView(this, FIRST))) return true
    // A page is not scrolled down to its only button while the rest is still on its way.
    return !isAside && take(buttons().firstOrNull(::isInView))
  }

  /** One need not scroll to it. */
  private fun isInView(button: View) = button.isShown && placeOf(button).intersects(0, 0, width, height)

  /** In this part, and not on the screen: the page itself may still be flying in from the side. */
  private fun placeOf(button: View) =
    Rect(0, 0, button.width, button.height).also { offsetDescendantRectToMyCoords(button, it) }

  /**
   * Somebody has to have the focus: a finger or a mouse has given way to the arrows, or the button they
   * stood on is gone. Android would take the first thing there is, be it a title for a screen reader.
   */
  override fun onRequestFocusInDescendants(direction: Int, previouslyFocusedRect: Rect?): Boolean {
    val page = page() ?: this
    if (isLeaving || page.isLost) return false
    if (page.isWaiting && SystemClock.uptimeMillis() - page.openedAt < PATIENCE) return false
    // From a page with nothing to press the arrows lead to what stands beside it.
    return page.enter() || take(buttons().firstOrNull())
  }

  /**
   * From the top down, without a text that can only be scrolled: nobody begins with it. Android has an
   * order of its own, but the glass behind a card makes one row of everything that lies on it.
   */
  private fun buttons() = getFocusables(FOCUS_DOWN).filter { it !is ScrollView }
    .map { it to placeOf(it) }
    .sortedWith(compareBy({ (_, place) -> place.top }, { (_, place) -> place.left }))
    .map { (button) -> button }

  /**
   * Android would give the focus to whatever gets its place first, not to what stands first, and scroll
   * to it on a page that has no height yet.
   */
  override fun focusableViewAvailable(view: View) = Unit

  private fun take(button: View?) = button != null && isInTree(button) && button.requestFocus()

  private fun remembered() = last?.get()?.takeIf { it.isAttachedToWindow }

  /** A row has been taken out of a list, or the list has been replaced: what is near now is meant. */
  override fun clearChildFocus(child: View) {
    super.clearChildFocus(child)
    if (!isMine || isLost || isShut || isLeaving || isInTouchMode) return
    val place = FocusLight.place() ?: return
    isLost = true
    // The new one needs a moment to appear.
    postDelayed({
      isLost = false
      if (!hasMoved) enter() else if (!isShut && !isInTouchMode) take(nearest(place))
    }, 50)
  }

  private fun nearest(place: RectF): View? {
    val corner = IntArray(2)
    return getFocusables(FOCUS_DOWN).filter { it.isShown }.minByOrNull {
      it.getLocationInWindow(corner)
      hypot(corner[0] + it.width / 2f - place.centerX(), corner[1] + it.height / 2f - place.centerY())
    }
  }

  override fun focusSearch(focused: View, direction: Int): View? {
    val next = when (direction) {
      FOCUS_UP, FOCUS_DOWN -> nextInColumn(focused, direction)
      FOCUS_RIGHT -> focused.buttonsInside().firstOrNull() ?: super.focusSearch(focused, direction)
      FOCUS_LEFT -> rowOf(focused)?.let { FocusFinder.getInstance().findNextFocus(it, focused, direction) ?: it }
        ?: super.focusSearch(focused, direction)
        ?: aside()
      else -> super.focusSearch(focused, direction)
    }
    val zone = next?.let(::zoneOf) ?: return next
    if (!isAside || zone === this) return next
    return zone.remembered()?.takeIf(::isSeen) ?: next
  }

  /** At the end of a page one stays there and does not slip into what stands beside it. */
  private fun nextInColumn(focused: View, direction: Int): View? {
    val next = FocusFinder.getInstance().findNextFocus(this, focused, direction)
      ?: super.focusSearch(focused, direction)?.takeIf { isInColumn(focused, it) }
    return next?.let { wholeRow(focused, it) }
  }

  private fun isInColumn(one: View, other: View): Boolean {
    val a = IntArray(2).also(one::getLocationInWindow)[0]
    val b = IntArray(2).also(other::getLocationInWindow)[0]
    return a < b + other.width && b < a + one.width
  }

  /** While several songs are being chosen, the way to what can be done with them. */
  private fun aside(): View? {
    val zone = zones.firstOrNull { it.isAside && !it.isShut && it !== this } ?: return null
    return zone.remembered() ?: zone.getFocusables(FOCUS_LEFT).firstOrNull()
  }

  /** A row is often a button with another one inside, at its end. */
  private fun rowOf(button: View): ViewGroup? {
    var row = button.parent
    while (row is ViewGroup && row !== this) {
      if (row.isFocusable && row.isClickable) return row
      row = row.parent
    }
    return null
  }

  /** Or the small button stands beside the large one. */
  private fun besideOf(button: View): View? {
    val row = button.parent as? ViewGroup ?: return null
    if (button.width > row.width / 2) return null
    return (0 until row.childCount).map(row::getChildAt).firstOrNull {
      it.isFocusable && it.isClickable && it.width > row.width / 2 && it.top < button.bottom && button.top < it.bottom
    }
  }

  /** From row to row, or along the small buttons at their ends, but not from one to the other. */
  private fun wholeRow(from: View?, to: View): View {
    if (from != null && (rowOf(from) ?: besideOf(from)) != null) return to
    return (rowOf(to) ?: besideOf(to))?.takeIf { it !== from } ?: to
  }

  private fun View.buttonsInside() = getFocusables(FOCUS_RIGHT).filter { it !== this && isButton(it) }

  /** Some things can be focused only for a screen reader to name them, and a line that runs by is no button. */
  private fun isButton(view: View) =
    view !is HorizontalScrollView && (view.isClickable || view !is ReactViewGroup)

  override fun addFocusables(views: ArrayList<View>, direction: Int, focusableMode: Int) {
    val found = ArrayList<View>()
    super.addFocusables(found, direction, focusableMode)
    found.filterTo(views, ::isButton)
  }

  override fun getNativeId() = FIRST

  /** The first button has come only now, with what the page was waiting for. */
  override fun onViewFound(view: View) {
    // React forgets who has asked as soon as it has answered.
    post { if (isAttachedToWindow) ask() }
    if (view.isAttachedToWindow) {
      post { call(view) }
      return
    }
    // And it makes a view long before it gives it a place.
    view.addOnAttachStateChangeListener(object : OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(view: View) {
        view.removeOnAttachStateChangeListener(this)
        post { call(view) }
      }

      override fun onViewDetachedFromWindow(view: View) = Unit
    })
  }

  private fun ask() {
    ReactFindViewUtil.removeViewListener(this)
    ReactFindViewUtil.addViewListener(this)
  }

  private fun call(button: View) {
    if (!isShut && !isAside && !hasMoved && !isInTouchMode && zoneOf(button) === this) take(button)
  }

  override fun requestChildFocus(child: View, focused: View?) {
    if (focused != null && !isShut && !isLeaving && !isLost) {
      last = WeakReference(focused)
      isMine = zoneOf(focused) === this
      if (isMine && !isInTouchMode) post { show(focused) }
    }
    super.requestChildFocus(child, focused)
  }

  /** What is chosen does not stand at the very edge: one sees where the arrows lead. */
  private fun show(button: View) {
    if (!button.isFocused) return
    fun air(whole: Int, part: Int) = minOf(whole * AIR, (whole - part) / 2f).toInt().coerceAtLeast(0)
    val x = air(width, button.width)
    val y = air(height, button.height)
    button.requestRectangleOnScreen(Rect(-x, -y, button.width + x, button.height + y))
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (mend()) return true
    // The button that has opened a page is let go there, or is still being held.
    if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) movedAt = SystemClock.uptimeMillis()
    if (event.keyCode !in PRESS) return goOn(event)
    val isDown = event.action == KeyEvent.ACTION_DOWN
    FocusLight.hold(isDown)
    if (isDown && event.isLongPress) isHeld = openMenu()
    if (!isHeld) return super.dispatchKeyEvent(event)
    // The button has done its work already, letting it go must not press the row.
    if (!isDown) isHeld = false
    return true
  }

  /** Should the focus have gone away with a page all the same, it comes back with the next key. */
  private fun mend(): Boolean {
    var group: ViewGroup = this
    while (true) {
      val child = group.focusedChild ?: return false
      if (group.indexOfChild(child) < 0) {
        group.clearChildFocus(child)
        page()?.enter()
        return true
      }
      group = child as? ViewGroup ?: return false
    }
  }

  /** What scrolls finds the next thing by itself, and knows neither rows nor what is no button at all. */
  private fun goOn(event: KeyEvent): Boolean {
    val before = findFocus()
    val isDone = super.dispatchKeyEvent(event)
    val now = findFocus() ?: return isDone
    val next = when {
      before == null -> now
      now === before -> if (isDone && isStuck(event, before)) focusSearch(before, FOCUS_LEFT) ?: now else now
      isButton(now) -> now
      else -> focusSearch(before, directionOf(event.keyCode)) ?: before
    }
    if (next === before) before.takeIf { it !== now }?.requestFocus()
    else wholeRow(before, next).takeIf { it !== now }?.requestFocus()
    return isDone
  }

  /** A line of cards that stops at each of them keeps the arrow to itself even at its very beginning. */
  private fun isStuck(event: KeyEvent, button: View): Boolean {
    if (event.action != KeyEvent.ACTION_DOWN || event.keyCode != KeyEvent.KEYCODE_DPAD_LEFT) return false
    val line = generateSequence(button.parent) { it.parent }.takeWhile { it !== this }
      .firstOrNull { it is HorizontalScrollView } as? HorizontalScrollView
    return line != null && !line.canScrollHorizontally(-1)
  }

  /** A button that is held opens the menu of the row, as a long press of a finger does. */
  private fun openMenu(): Boolean {
    val row = findFocus() ?: return false
    val menu = row.buttonsInside().lastOrNull() ?: return false
    row.isPressed = false
    return menu.performClick()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    // A page that has come back is entered, even if it is opened only a moment later.
    wasInside = true
    zones.add(this)
    ask()
    if (!isAside && !isShut) lead()
  }

  override fun onDetachedFromWindow() {
    ReactFindViewUtil.removeViewListener(this)
    zones.remove(this)
    stopWaiting()
    super.onDetachedFromWindow()
  }

  companion object {
    /** `FIRST` in `modules/holy-player/index.ts` */
    private const val FIRST = "first"

    /** The middle of the remote, and what stands for it on a keyboard and on a gamepad. */
    val PRESS = setOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_BUTTON_A)

    /** This part of the zone is left free around the button, if there is something to scroll. */
    private const val AIR = 0.23f

    /** Those on the screen now. */
    private val zones = LinkedHashSet<ZoneView>()

    private var isLeaving = false

    /** When a button of the remote was pressed last. */
    private var movedAt = 0L

    /** So long a page may come without anything to press, in milliseconds. */
    private const val PATIENCE = 1500

    /** What lies on top, but not beside it. */
    private fun page() = zones.lastOrNull { !it.isAside && isOpen(it) && isInTree(it) }

    private fun isOpen(zone: ZoneView) = generateSequence(zone) { zoneOf(it) }.none { it.isShut }

    /**
     * A page that flies away still knows its parent, but is no child of it any more. Should the focus
     * get there, Android would not find it in the window with the next arrow, and stop the app.
     */
    private fun isInTree(view: View): Boolean {
      if (!view.isAttachedToWindow) return false
      var child = view
      var parent = child.parent
      while (parent is ViewGroup) {
        if (parent.indexOfChild(child) < 0) return false
        child = parent
        parent = child.parent
      }
      return true
    }

    private fun isSeen(view: View) = view.isShown && view.getGlobalVisibleRect(Rect())

    private fun directionOf(key: Int) = when (key) {
      KeyEvent.KEYCODE_DPAD_UP -> FOCUS_UP
      KeyEvent.KEYCODE_DPAD_LEFT -> FOCUS_LEFT
      KeyEvent.KEYCODE_DPAD_RIGHT -> FOCUS_RIGHT
      else -> FOCUS_DOWN
    }

    private fun zoneOf(view: View): ZoneView? {
      var parent = view.parent
      while (parent != null && parent !is ZoneView) parent = parent.parent
      return parent as? ZoneView
    }
  }
}
