package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import expo.modules.kotlin.AppContext
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin

/**
 * The halo with covers circling along it as discs of glass. The far ones pass behind the light and
 * the near ones before it; with music they go faster, and a hit of the bass pushes them.
 */
internal class OrbitView(context: Context, appContext: AppContext) : HaloView(context, appContext) {

  /** Covers wanted by JavaScript. */
  var covers: List<String> = emptyList()

  /** Radius of a disc on the near side, in points. */
  var discRadius = 30f

  private var asked: List<String> = emptyList()
  private var discs: List<Disc> = emptyList()
  private var order = IntArray(0)
  private var turn = 0f
  private var pace = 0.2f

  private val shade = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rim = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = 0.045f
    shader = LinearGradient(
      -0.7f, -1f, 0.7f, 1f,
      intArrayOf(Color.argb(235, 255, 255, 255), Color.argb(50, 255, 255, 255), Color.argb(150, 255, 255, 255)),
      floatArrayOf(0f, 0.55f, 1f), Shader.TileMode.CLAMP,
    )
  }

  /** Light that slides over the upper half of a glass button. */
  private val gloss = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    shader = LinearGradient(
      0f, -1f, 0f, 0.35f, Color.argb(105, 255, 255, 255), Color.TRANSPARENT, Shader.TileMode.CLAMP,
    )
  }

  /** The circle has a radius of one: whoever draws it sets the size. */
  private class Disc(picture: Bitmap) {
    val cover = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    val light = Paint(Paint.ANTI_ALIAS_FLAG)
    var birth = 0f

    init {
      val side = minOf(picture.width, picture.height).toFloat()
      cover.shader = BitmapShader(picture, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
        setLocalMatrix(
          Matrix().apply {
            setTranslate(-picture.width / 2f, -picture.height / 2f)
            postScale(2 / side, 2 / side)
          },
        )
      }
      val color = Color.parseColor(Artwork.colors(picture).getValue("halo"))
      light.shader = RadialGradient(
        0f, 0f, HALO,
        intArrayOf(color and 0xFFFFFF or (0x9A shl 24), color and 0xFFFFFF or (0x2C shl 24), color and 0xFFFFFF),
        floatArrayOf(0.5f, 0.75f, 1f), Shader.TileMode.CLAMP,
      )
    }
  }

  override fun update() {
    if (covers != asked) {
      asked = covers
      val wanted = covers
      loader.execute {
        val found = wanted.mapNotNull { url ->
          try {
            Disc(Artwork.load(context, url, 160))
          } catch (_: Exception) {
            null
          }
        }
        post {
          if (asked != wanted) return@post
          // Those already circling do not appear for a second time.
          discs = found
          order = IntArray(found.size) { it }
          super.update()
        }
      }
    }
    super.update()
  }

  override fun step(seconds: Float) {
    super.step(seconds)
    val wanted = if (listens && isLit) 0.42f + 0.9f * glow.level * glow.level else 0.20f
    pace += (wanted - pace) * (1 - exp(-seconds / 0.45f))
    turn = (turn + seconds * pace) % (2 * PI.toFloat())
    for ((index, disc) in discs.withIndex()) {
      // One after another.
      if (index == 0 || discs[index - 1].birth > 0.25f) disc.birth = minOf(1f, disc.birth + seconds / 0.55f)
    }
    for (i in 1 until order.size) {
      val moved = order[i]
      val height = depth(moved)
      var j = i - 1
      while (j >= 0 && depth(order[j]) > height) {
        order[j + 1] = order[j]
        j--
      }
      order[j + 1] = moved
    }
  }

  override val isChanging: Boolean
    get() = super.isChanging || discs.any { it.birth < 1f }

  private fun angle(index: Int) = turn + index * 2 * PI.toFloat() / maxOf(1, discs.size)

  private fun depth(index: Int) = sin(angle(index))

  override fun drawBehind(canvas: Canvas) = drawDiscs(canvas, isNear = false)

  override fun drawBefore(canvas: Canvas) = drawDiscs(canvas, isNear = true)

  private fun drawDiscs(canvas: Canvas, isNear: Boolean) {
    val tilt = roll * PI.toFloat() / 180
    for (index in order) {
      val depth = depth(index)
      if (depth >= 0 != isNear) continue
      val disc = discs[index]
      val birth = if (needsMotion) disc.birth else 1f
      if (birth == 0f) continue
      val near = 0.5f + 0.5f * depth
      val x = glow.radiusX * cos(angle(index))
      val y = glow.radiusY * squash * depth
      // It jumps out of the light and settles.
      val pop = birth * (1 + 0.9f * birth * (1 - birth))
      canvas.save()
      canvas.translate(
        glow.x + x * cos(tilt) - y * sin(tilt),
        glow.y + x * sin(tilt) + y * cos(tilt) + lift * glow.radiusY,
      )
      val size = discRadius * density * (0.60f + 0.48f * near) * pop
      canvas.scale(size, size)
      disc.light.alpha = (255 * (0.25f + 0.75f * near)).toInt()
      canvas.drawCircle(0f, 0f, HALO, disc.light)
      canvas.drawCircle(0f, 0f, 1f, disc.cover)
      canvas.drawCircle(0f, 0f, 1f, gloss)
      if (near < 1f) {
        shade.color = Color.argb((150 * (1 - near)).toInt(), 0, 0, 0)
        canvas.drawCircle(0f, 0f, 1f, shade)
      }
      canvas.drawCircle(0f, 0f, 0.975f, rim)
      canvas.restore()
    }
  }

  private companion object {
    /** How far the glow of a disc goes, in its radii. */
    const val HALO = 1.55f
    val loader = Executors.newSingleThreadExecutor { task -> Thread(task, "holy-orbit").apply { priority = Thread.MIN_PRIORITY } }
  }
}
