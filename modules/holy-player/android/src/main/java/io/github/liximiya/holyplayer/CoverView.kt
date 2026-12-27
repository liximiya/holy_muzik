package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.graphics.drawable.Drawable
import android.view.View
import androidx.annotation.Keep
import com.bumptech.glide.Glide
import com.bumptech.glide.load.resource.bitmap.DownsampleStrategy
import com.bumptech.glide.request.RequestOptions
import com.bumptech.glide.request.target.CustomTarget
import com.bumptech.glide.request.transition.Transition

/**
 * A cover with round corners, and a sign in place of one that does not exist. The library which shows
 * the large pictures needs five views for each of them, and a list has dozens of covers. This is a
 * single view with the same loader behind it, so what one of them has loaded is there for the other.
 */
internal class CoverView @Keep constructor(context: Context) : View(context) {
  var source: String? = null

  /** Taken when the first one does not open. */
  var spare: String? = null

  /** A smaller copy, most likely already loaded: it is shown while the sharp one is on its way. */
  var preview: String? = null

  /** Drawn when there is no picture, see [Sign]. Empty as long as it is not known whether there is one. */
  var sign = ""

  /** In points. */
  var corner = 0f

  private val density = resources.displayMetrics.density
  private val loader = Glide.with(context.applicationContext)
  private val plate = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = PLATE }
  private val picture = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)

  /** The [source] and the width it has been looked for with. */
  private var wanted: String? = null
  private var side = 0

  /** What it is showing or waiting for. */
  private var address: String? = null
  private var isMissing = false

  private val target = object : CustomTarget<Bitmap>() {
    override fun onResourceReady(resource: Bitmap, transition: Transition<in Bitmap>?) = show(resource)
    override fun onLoadCleared(placeholder: Drawable?) = show(null)
    override fun onLoadFailed(errorDrawable: Drawable?) {
      miss()
      // Nothing may be asked for before this call is over.
      post(::update)
    }
  }

  /** Called after JavaScript has changed something. */
  fun update() {
    if (source != wanted || width != side) {
      wanted = source
      side = width
      load(source ?: spare)
    } else if (isMissing && spare != null && spare != address) {
      load(spare)
    }
    invalidate()
  }

  fun release() = loader.clear(target)

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    update()
  }

  private fun load(next: String?) {
    address = next
    isMissing = false
    if (next == null || width == 0) {
      loader.clear(target)
      miss()
      return
    }
    val size = RequestOptions().override(width, height).downsample(NoLarger)
    val small = preview?.takeIf { it != next }?.let { loader.asBitmap().load(it).apply(size) }
    loader.asBitmap().load(next).apply(size).thumbnail(small).into(target)
  }

  private fun miss() {
    isMissing = true
    invalidate()
  }

  private fun show(cover: Bitmap?) {
    picture.shader = cover?.filling(width, height)
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val round = minOf(corner * density, width / 2f)
    val hasPicture = picture.shader != null
    canvas.drawRoundRect(0f, 0f, width.toFloat(), height.toFloat(), round, round, if (hasPicture) picture else plate)
    if (hasPicture || !isMissing || sign.isEmpty()) return
    // The lines of the sign must not be seen through each other, so all of it is made paler at once.
    canvas.saveLayerAlpha(0f, 0f, width.toFloat(), height.toFloat(), PALE)
    val size = width * SIGN
    canvas.translate((width - size) / 2, (height - size) / 2)
    Sign.draw(canvas, sign, size, Color.WHITE, if (width > LARGE * density) 1.3f else 1.8f)
    canvas.restore()
  }

  private companion object {
    /** `color.raised` of the app. */
    const val PLATE = 0x17FFFFFF
    const val PALE = 61

    /** So much of the cover the sign takes. On covers wider than this, in points, its lines are thinner. */
    const val SIGN = 0.42f
    const val LARGE = 160
  }
}

/** Pictures are decoded at the size they are shown, but never larger than they are. */
internal object NoLarger : DownsampleStrategy() {
  override fun getScaleFactor(sourceWidth: Int, sourceHeight: Int, wantedWidth: Int, wantedHeight: Int) =
    minOf(1f, maxOf(wantedWidth / sourceWidth.toFloat(), wantedHeight / sourceHeight.toFloat()))

  override fun getSampleSizeRounding(
    sourceWidth: Int, sourceHeight: Int, wantedWidth: Int, wantedHeight: Int,
  ) = SampleSizeRounding.QUALITY
}

/** Fills a place of this size with the picture. What does not fit in is cut off. */
internal fun Bitmap.filling(width: Int, height: Int): Shader {
  val scale = maxOf(width / this.width.toFloat(), height / this.height.toFloat())
  val place = Matrix().apply {
    setScale(scale, scale)
    postTranslate((width - this@filling.width * scale) / 2, (height - this@filling.height * scale) / 2)
  }
  return BitmapShader(this, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { setLocalMatrix(place) }
}
