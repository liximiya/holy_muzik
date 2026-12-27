package io.github.liximiya.holyplayer

import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.Choreographer
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver.OnPreDrawListener
import android.view.Window
import android.view.animation.DecelerateInterpolator
import android.window.SplashScreenView
import expo.modules.splashscreen.SplashScreenManager
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * The intro: the sign of the app opens its wings while the app itself is loading behind it, and
 * then we fly into the app through the halo. It has a surface and a thread of its own, so it
 * stays smooth however busy the app is. It begins with the picture of the splash screen, and
 * nobody sees where one becomes the other. If anything fails, there is just no intro.
 */
internal class Intro private constructor(private val activity: Activity) : SurfaceHolder.Callback, Choreographer.FrameCallback {
  private val context: Context = activity.applicationContext
  private val main = Handler(Looper.getMainLooper())
  private val thread = HandlerThread("holy-intro", Process.THREAD_PRIORITY_DISPLAY).apply { start() }
  private val worker = Handler(thread.looper)
  private val view = Screen(activity, dotsFor(context))

  // What follows belongs to the thread of the intro.
  private val stage = IntroStage()
  private var painter: IntroPainter? = null
  private var film: FutureTask<IntroFilm>? = null
  private var hasPicture = false
  private var isDrawing = false
  private var isSeen = false
  private var isAppReady = false
  private var isHurried = false
  private var time = 0f
  private var last = 0L
  /** The way through the halo, or how much of the intro has melted, from zero to one. */
  private var gone = 0f
  private var melted = 0f
  private var isLeaving = false
  private var isMelting = false
  private var pictures = 0
  private var longest = 0f

  // And this to the main one.
  private var hasAppeared = false
  private var mustHideSplash = false
  private var isEnded = false
  private var keys: Keys? = null
  private val begunAt = SystemClock.uptimeMillis()

  private val giveUp = Runnable {
    Log.w("HolyPlayer", "The intro did not begin in time")
    end()
  }

  private val start = Runnable {
    note("the clock starts")
    worker.post { isSeen = true }
  }

  /**
   * Keeps the splash until there is a picture to show instead of it. The clock of the intro starts when
   * the splash has gone: since Android 12 it ends as a copy of itself in the window of the app.
   */
  private val handover = object : OnPreDrawListener {
    override fun onPreDraw(): Boolean {
      if (!hasAppeared) return isEnded
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !hasSplash()) return true
      view.viewTreeObserver.removeOnPreDrawListener(this)
      main.removeCallbacks(start)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) view.viewTreeObserver.registerFrameCommitCallback(start)
      else view.postOnAnimation { view.postOnAnimation(start) }
      return true
    }
  }

  @SuppressLint("ClickableViewAccessibility")
  private fun begin() {
    worker.post { attempt(::prepare) }
    view.setZOrderOnTop(true)
    view.holder.setFormat(PixelFormat.TRANSLUCENT)
    view.holder.addCallback(this)
    view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    view.setOnTouchListener { _, event ->
      if (event.actionMasked == MotionEvent.ACTION_DOWN) hurry()
      true
    }
    val everything = ViewGroup.LayoutParams.MATCH_PARENT
    val window = activity.window.decorView as ViewGroup
    window.addView(view, everything, everything)
    window.viewTreeObserver.addOnPreDrawListener(handover)
    keys = activity.window.callback?.let(::Keys)?.also { activity.window.callback = it }
    main.postDelayed(giveUp, LONGEST_START)
  }

  private fun prepare() {
    painter = IntroPainter(context) { screen ->
      screen.setOnFrameAvailableListener({ hasPicture = true }, worker)
      // The decoder takes as long to open as everything else, so it opens at the same time.
      film = FutureTask { IntroFilm(context, Surface(screen)) }.also { Thread(it, "holy-intro-film").start() }
    }
  }

  override fun surfaceCreated(holder: SurfaceHolder) = Unit

  override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
    val density = activity.resources.displayMetrics.density
    val shown = max(1, view.width)
    worker.post {
      attempt {
        painter?.attach(holder.surface, density, shown)
        if (!isDrawing) {
          isDrawing = true
          Choreographer.getInstance().postFrameCallback(this)
        }
      }
    }
  }

  /** The surface must not be touched after this, so the thread has to let go of it first. */
  override fun surfaceDestroyed(holder: SurfaceHolder) {
    val isFree = CountDownLatch(1)
    worker.post {
      isDrawing = false
      attempt { painter?.detach() }
      isFree.countDown()
    }
    isFree.await(1, TimeUnit.SECONDS)
    // Not at once: right now the window goes through its views.
    main.post(::end)
  }

  override fun doFrame(now: Long) {
    if (isDrawing) attempt { step(now) }
  }

  private fun step(now: Long) {
    Choreographer.getInstance().postFrameCallback(this)
    val film = film?.takeIf { it.isDone }?.get() ?: return
    val passed = if (last == 0L) 0f else ((now - last) / 1e9f).coerceIn(0f, .1f)
    last = now
    if (isSeen) {
      time += passed
      pictures += 1
      longest = max(longest, passed)
    }
    // On a weak phone the film may be late; then the light waits for it.
    if (!film.isOver) time = min(time, max(film.shownAt, 0f) + LAG)
    film.moveTo(time + LEAD)
    if (!hasPicture) return

    if (isAppReady && !isLeaving && !isMelting) {
      if (isHurried && time < READY_TO_OPEN) isMelting = true
      else if (time >= (if (isHurried) READY_TO_OPEN else IntroStage.WHOLE)) isLeaving = true
      if (isLeaving) main.post(::letIn)
    }
    if (isLeaving) gone = min(1f, gone + passed / IntroStage.FLIGHT)
    if (isMelting) melted = min(1f, melted + passed / MELTING)
    painter?.draw(stage, time, gone, 1 - melted)
    if (!isSeen) main.post(::appear)
    if (gone >= 1 || melted >= 1) {
      isDrawing = false
      main.post(::end)
      note("$pictures pictures, the longest took ${(longest * 1000).roundToInt()} ms")
    }
  }

  /** The first picture is on the surface, so the splash may go. */
  private fun appear() {
    if (hasAppeared || isEnded) return
    hasAppeared = true
    note("the first picture is there")
    main.removeCallbacks(giveUp)
    main.postDelayed(giveUp, LONGEST)
    main.postDelayed(start, LONGEST_HANDOVER)
    SplashScreenManager.hide()
    view.invalidate()
  }

  private fun hasSplash(): Boolean {
    val window = activity.window.decorView as ViewGroup
    return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && (0 until window.childCount).any { window.getChildAt(it) is SplashScreenView }
  }

  /** The app comes closer while we fly to it. */
  private fun letIn() {
    if (isEnded) return
    val app = activity.findViewById<View>(android.R.id.content) ?: return
    val all = (IntroStage.FLIGHT * 1000).toLong()
    app.scaleX = CLOSER
    app.scaleY = CLOSER
    app.animate().scaleX(1f).scaleY(1f).setStartDelay(all * 15 / 100).setDuration(all * 85 / 100)
      .setInterpolator(DecelerateInterpolator(1.5f)).start()
  }

  private fun hurry() = worker.post { isHurried = true }

  private fun end() {
    if (isEnded) return
    isEnded = true
    if (current === this) current = null
    main.removeCallbacks(giveUp)
    main.removeCallbacks(start)
    if (mustHideSplash) SplashScreenManager.hide()
    view.viewTreeObserver.removeOnPreDrawListener(handover)
    (view.parent as? ViewGroup)?.removeView(view)
    keys?.takeIf { it === activity.window.callback }?.let { activity.window.callback = it.own }
    worker.post {
      isDrawing = false
      Choreographer.getInstance().removeFrameCallback(this)
      harmless("closing the film") { film?.get()?.close() }
      harmless("closing the intro") { painter?.close() }
      // One more tick of the clock may still be on its way.
      worker.postDelayed({ thread.quitSafely() }, 100)
    }
  }

  /** Seen after `adb shell setprop log.tag.HolyIntro DEBUG`. */
  private fun note(text: String) {
    if (Log.isLoggable("HolyIntro", Log.DEBUG)) Log.d("HolyIntro", "${SystemClock.uptimeMillis() - begunAt} ms: $text")
  }

  private inline fun attempt(task: () -> Unit) {
    try {
      task()
    } catch (error: Exception) {
      Log.w("HolyPlayer", "The intro has failed", error)
      isDrawing = false
      main.post(::end)
    }
  }

  /** A remote control must not press what is under the intro; its buttons skip it, like a touch. */
  private inner class Keys(val own: Window.Callback) : Window.Callback by own {
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
      if (event.keyCode in FOR_MUSIC) return own.dispatchKeyEvent(event)
      if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) hurry()
      return true
    }
  }

  private class Screen(context: Context, private val dots: Float) : SurfaceView(context) {
    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
      super.onSizeChanged(width, height, oldWidth, oldHeight)
      val part = sqrt(dots / max(1, width * height))
      if (part < 1) holder.setFixedSize((width * part).roundToInt(), (height * part).roundToInt())
    }
  }

  companion object {
    /** An intent with this comes from a widget or a notification: they are in a hurry. */
    const val DIRECT = "holy.direct"

    private const val LONGEST_START = 4000L
    private const val LONGEST_WAIT = 800L
    /** Without a splash there is nothing to wait for. */
    private const val LONGEST_HANDOVER = 500L
    private const val LONGEST = 15_000L
    /** A picture gets from the decoder to the texture not at once. */
    private const val LEAD = 1 / 60f
    private const val LAG = .05f
    /** Before this moment there is no halo to fly through. */
    private const val READY_TO_OPEN = 1.05f
    private const val MELTING = .22f
    private const val CLOSER = 1.14f
    private val FOR_MUSIC = setOf(
      KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_MUTE,
      KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE,
      KeyEvent.KEYCODE_MEDIA_NEXT, KeyEvent.KEYCODE_MEDIA_PREVIOUS, KeyEvent.KEYCODE_HEADSETHOOK,
    )

    @Volatile private var current: Intro? = null

    private val Context.notes get() = getSharedPreferences("holy_look", Context.MODE_PRIVATE)

    fun setWanted(context: Context, isWanted: Boolean) = context.notes.edit().putBoolean("intro", isWanted).apply()

    /** Only for somebody who opens the app itself: links, widgets and shortcuts lead straight to their place. */
    fun begin(activity: Activity) {
      harmless("starting the intro") {
        if (current == null && isWelcome(activity)) Intro(activity).also { current = it }.begin()
      }
    }

    private fun isWelcome(activity: Activity): Boolean {
      val intent = activity.intent ?: return false
      if (intent.action != Intent.ACTION_MAIN || intent.hasExtra(DIRECT)) return false
      // Somebody who has turned off all animations does not want this one either.
      val speed = Settings.Global.getFloat(activity.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
      return speed > 0 && activity.notes.getBoolean("intro", true)
    }

    /** The app is drawn and can be shown. Returns whether the intro takes care of it. */
    fun leave(): Boolean {
      val intro = current ?: return false
      intro.note("the app is ready")
      intro.worker.post { intro.isAppReady = true }
      intro.main.post {
        intro.mustHideSplash = true
        if (intro.isEnded) SplashScreenManager.hide()
        if (intro.isEnded || intro.hasAppeared) return@post
        intro.main.removeCallbacks(intro.giveUp)
        intro.main.postDelayed(intro.giveUp, LONGEST_WAIT)
      }
      return true
    }

    fun hurry() = current?.hurry()

    fun end(activity: Activity) {
      current?.takeIf { it.activity === activity }?.end()
    }

    private fun dotsFor(context: Context): Float {
      val activities = context.getSystemService(ActivityManager::class.java)
      val memory = ActivityManager.MemoryInfo().also(activities::getMemoryInfo)
      return if (activities.isLowRamDevice || memory.totalMem < 5_500L * 1024 * 1024) 1_200_000f else 2_800_000f
    }
  }
}
