package io.github.liximiya.holyplayer

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import expo.modules.kotlin.AppContext
import kotlin.math.exp
import kotlin.math.sin

/** Four bars that jump to the bass: they mark the song that is playing now. */
internal class BarsView(context: Context, appContext: AppContext) : Decoration(context, appContext), Beat.Mover {
  /** The music plays. Otherwise the bars stand still at different heights. */
  var isMoving = false

  /** In points. */
  var barHeight = 20f

  private val density = resources.displayMetrics.density
  private val white = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
  private val visible = Rect()
  private val heights = FloatArray(REST.size) { REST[it] }
  private var time = 0f
  private var isOnScreen = false
  private var isWatching = false

  override val every = 3

  private val canMove: Boolean
    get() = isMoving && isOnScreen && ValueAnimator.areAnimatorsEnabled()

  /** Called after JavaScript has changed something. */
  fun update() {
    if (canMove != isWatching) {
      isWatching = canMove
      if (isWatching) Pulse.watch() else Pulse.unwatch()
    }
    // On pause they sink to their places.
    if (isOnScreen && ValueAnimator.areAnimatorsEnabled()) Beat.join(this) else Beat.leave(this)
    repaint()
  }

  override fun onBeat(seconds: Float): Boolean {
    if (!getLocalVisibleRect(visible)) return true
    time = (time + seconds) % 3600f
    val level = if (canMove) Pulse.now() else 0f
    var isChanging = false
    for (index in heights.indices) {
      val wanted = if (canMove) {
        val wave = 0.5f + 0.5f * sin(time * PACE[index] + index * 1.9f)
        (0.24f + 0.42f * wave + 0.50f * level * (0.45f + 0.55f * wave)).coerceAtMost(1f)
      } else {
        REST[index]
      }
      val way = wanted - heights[index]
      heights[index] += way * (1 - exp(-seconds / if (way > 0) 0.05f else 0.13f))
      if (way > 0.01f || way < -0.01f) isChanging = true
    }
    repaint()
    return canMove || isChanging
  }

  override fun paint(canvas: Canvas) {
    val tall = barHeight * density
    val wide = maxOf(2.5f * density, tall * 0.15f)
    val step = wide * 1.9f
    val foot = height / 2f + tall / 2
    var x = width / 2f - (step * (heights.size - 1) + wide) / 2
    for (part in heights) {
      canvas.drawRoundRect(x, foot - tall * part, x + wide, foot, wide / 2, wide / 2, white)
      x += step
    }
  }

  override fun onVisibilityAggregated(isVisible: Boolean) {
    super.onVisibilityAggregated(isVisible)
    isOnScreen = isVisible
    update()
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    isOnScreen = false
    update()
  }

  private companion object {
    val REST = floatArrayOf(0.45f, 0.80f, 0.34f, 0.60f)
    val PACE = floatArrayOf(6.8f, 5.1f, 8.3f, 5.8f)
  }
}
