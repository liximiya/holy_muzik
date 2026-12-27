package io.github.liximiya.holyplayer

import android.animation.ValueAnimator
import android.content.Context
import android.os.Build
import android.provider.Settings
import android.view.Choreographer

/**
 * One clock for everything that moves by itself. The fastest thing on the screen sets the rhythm and
 * the slower ones change only in its pictures: taking turns, they would cost as much as something
 * faster than any of them, for the screen is drawn each time. Between the beats the phone sleeps.
 */
internal object Beat : Choreographer.FrameCallback {
  interface Mover {
    /** It wants to change once in so many sixtieths of a second, or a little less often. */
    val every: Int

    /** Returns false when it has come to rest. */
    fun onBeat(seconds: Float): Boolean
  }

  private class Seat(val mover: Mover, var last: Long) {
    /** Sixtieths of a second since it has changed. */
    var waited = 0
  }

  /** A screen may show more pictures a second, but that would only waste the battery. */
  private const val SIXTIETH = 16_666_667L

  /** So much earlier the next picture is asked for: it comes with the next refresh of the screen. */
  private const val EARLY = 5_000_000L

  private val seats = ArrayList<Seat>()
  private var last = 0L

  /** For how many sixtieths of a second it sleeps now, 0 = it does not wait for a beat. */
  private var pause = 0

  /** Whether anything may move by itself: the settings of Android have a switch, and saving power turns it off too. */
  fun isWelcome(context: Context): Boolean = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
    ValueAnimator.areAnimatorsEnabled()
  } else {
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0
  }

  fun join(mover: Mover) {
    if (seats.none { it.mover === mover }) seats += Seat(mover, System.nanoTime())
    schedule()
  }

  fun leave(mover: Mover) {
    seats.removeAll { it.mover === mover }
  }

  private fun schedule() {
    val rhythm = seats.minOfOrNull { it.mover.every } ?: return
    if (pause in 1..rhythm) return
    val choreographer = Choreographer.getInstance()
    if (pause > 0) choreographer.removeFrameCallback(this)
    pause = rhythm
    val wait = last + rhythm * SIXTIETH - EARLY - System.nanoTime()
    choreographer.postFrameCallbackDelayed(this, maxOf(0, wait / 1_000_000))
  }

  override fun doFrame(frameTimeNanos: Long) {
    val passed = ((frameTimeNanos - last + EARLY) / SIXTIETH).toInt().coerceIn(1, 60)
    last = frameTimeNanos
    pause = 0
    for (index in seats.indices.reversed()) {
      val seat = seats.getOrNull(index) ?: continue
      seat.waited += passed
      if (seat.waited < seat.mover.every) continue
      seat.waited = 0
      val seconds = ((frameTimeNanos - seat.last) / 1e9f).coerceIn(0f, 0.15f)
      seat.last = frameTimeNanos
      if (!seat.mover.onBeat(seconds)) seats.remove(seat)
    }
    schedule()
  }
}
