package io.github.liximiya.holyplayer

import android.app.Activity
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.view.FrameMetrics
import android.view.Window

/**
 * Watches whether the phone copes with real glass. Memory says little about the graphics chip, so
 * the work itself is measured: that of the thread which draws and that of the graphics chip. If either
 * needs longer than there is between two pictures, motion must stutter, however early it begins.
 * When this goes on for several seconds, the app makes itself lighter.
 */
internal class Smoothness(private val onHeavy: () -> Unit) : Window.OnFrameMetricsAvailableListener {
  private var window: Window? = null
  private var thread: HandlerThread? = null
  private var seen = 0
  private var late = 0
  private var badParts = 0

  fun watch(activity: Activity?) {
    stop()
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    val shown = activity?.window ?: return
    val worker = HandlerThread("holy-smoothness").apply { start() }
    seen = 0
    late = 0
    badParts = 0
    thread = worker
    window = shown
    shown.addOnFrameMetricsAvailableListener(this, Handler(worker.looper))
  }

  fun stop() {
    window?.let { shown -> harmless("no longer watching frames") { shown.removeOnFrameMetricsAvailableListener(this) } }
    window = null
    thread?.quitSafely()
    thread = null
  }

  override fun onFrameMetricsAvailable(window: Window, metrics: FrameMetrics, dropped: Int) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    if (metrics.getMetric(FrameMetrics.FIRST_DRAW_FRAME) == 1L) return
    seen += 1
    if (maxOf(renderer(metrics), metrics.getMetric(FrameMetrics.GPU_DURATION)) > LONGEST) late += 1
    if (seen < PART) return
    badParts = if (late > PART * TOO_MANY) badParts + 1 else 0
    seen = 0
    late = 0
    if (badParts >= PARTS) {
      badParts = 0
      onHeavy()
    }
  }

  private fun renderer(metrics: FrameMetrics) =
    metrics.getMetric(FrameMetrics.SYNC_DURATION) + metrics.getMetric(FrameMetrics.COMMAND_ISSUE_DURATION)

  private companion object {
    /** Between two pictures when there are sixty a second, in nanoseconds. More than sixty are not demanded. */
    const val LONGEST = 16_700_000L

    /** From two seconds of motion on. */
    const val PART = 120
    const val PARTS = 4
    const val TOO_MANY = 0.4f
  }
}
