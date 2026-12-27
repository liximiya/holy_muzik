package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.view.View
import androidx.annotation.Keep
import androidx.core.graphics.PathParser

/**
 * The icons of the app. Each of them comes as a text with a part on each line: what is done with it, and its
 * path on a square of 24 points.
 */
internal object Sign {
  private enum class Kind { LINE, SHAPE, SOLID, SOFT, HOLE }

  private class Part(val kind: Kind, val path: Path)

  private data class Key(val parts: String, val size: Float)

  private const val GRID = 24f
  private val known = HashMap<Key, List<Part>>()
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    strokeCap = Paint.Cap.ROUND
    strokeJoin = Paint.Join.ROUND
  }

  /** From the upper left corner of the canvas. [isFilled] is the heart of a liked song, the icon of the open tab. */
  fun draw(canvas: Canvas, parts: String, size: Float, tint: Int, thickness: Float, isFilled: Boolean = false) {
    val scale = size / GRID
    paint.strokeWidth = thickness * scale
    for (part in known.getOrPut(Key(parts, size)) { read(parts, scale) }) {
      paint.color = if (part.kind == Kind.HOLE && isFilled) Color.BLACK else tint
      if (part.kind == Kind.SOFT) paint.alpha /= 2
      if (part.kind == Kind.SOLID || part.kind == Kind.SHAPE && isFilled) {
        paint.style = Paint.Style.FILL
        canvas.drawPath(part.path, paint)
      }
      if (part.kind != Kind.SOLID) {
        paint.style = Paint.Style.STROKE
        canvas.drawPath(part.path, paint)
      }
    }
  }

  /** The paths themselves are made larger. A canvas that is told to do it blurs them before Android 9. */
  private fun read(parts: String, scale: Float): List<Part> {
    val larger = Matrix().apply { setScale(scale, scale) }
    return parts.lines().filter(String::isNotEmpty).map {
      val (kind, path) = it.split(' ', limit = 2)
      Part(Kind.valueOf(kind.uppercase()), PathParser.createPathFromPathData(path).apply { transform(larger) })
    }
  }
}

/**
 * An icon. It is one view, however many lines it has: a page has dozens of icons, and as trees of
 * SVG they were a quarter of all it consisted of.
 */
internal class SignView @Keep constructor(context: Context) : View(context) {
  var parts = ""
  var tint = Color.WHITE
  var thickness = 1.8f
  var isFilled = false

  override fun onDraw(canvas: Canvas) = Sign.draw(canvas, parts, width.toFloat(), tint, thickness, isFilled)
}
