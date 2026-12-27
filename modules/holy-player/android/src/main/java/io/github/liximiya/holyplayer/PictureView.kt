package io.github.liximiya.holyplayer

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.drawable.Drawable
import android.view.View
import androidx.annotation.Keep
import androidx.core.graphics.ColorUtils
import androidx.core.graphics.scale
import com.bumptech.glide.Glide
import com.bumptech.glide.load.engine.bitmap_recycle.BitmapPool
import com.bumptech.glide.load.resource.bitmap.BitmapTransformation
import com.bumptech.glide.request.RequestOptions
import com.bumptech.glide.request.target.CustomTarget
import com.bumptech.glide.request.transition.Transition
import java.security.MessageDigest
import kotlin.math.floor

/**
 * The picture of a card. Towards the words it melts into a fog of its own colours, and the fog takes on the
 * colour of the glass the words are written on.
 *
 * It is melted once, while it is being loaded. As two pictures and a mask it had to be put together
 * again each time the card moved.
 */
internal class PictureView @Keep constructor(context: Context) : View(context) {
  var source: String? = null

  /** The colour of the glass. */
  var surface = Color.BLACK

  private val density = resources.displayMetrics.density
  private val loader = Glide.with(context.applicationContext)
  private val picture = Paint(Paint.FILTER_BITMAP_FLAG)
  private val glass = Paint(Paint.DITHER_FLAG)
  private val birth = ValueAnimator.ofInt(0, 255).apply {
    duration = BIRTH_MS
    addUpdateListener {
      picture.alpha = it.animatedValue as Int
      invalidate()
    }
  }

  /** What is shown or on its way, and for which width. */
  private var address: String? = null
  private var side = 0
  private var isAsking = false

  private val target = object : CustomTarget<Bitmap>() {
    override fun onResourceReady(resource: Bitmap, transition: Transition<in Bitmap>?) {
      picture.shader = resource.filling(width, height)
      picture.alpha = 255
      // A picture that was at hand is simply there.
      if (!isAsking) birth.start()
      invalidate()
    }

    override fun onLoadCleared(placeholder: Drawable?) {
      birth.cancel()
      picture.shader = null
      invalidate()
    }
  }

  /** Called after JavaScript has changed something. */
  fun update() {
    if (width == 0) return
    glass.shader = glass(surface, height)
    if (source != address || width != side) {
      address = source
      side = width
      load()
    }
    invalidate()
  }

  fun release() = loader.clear(target)

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    update()
  }

  private fun load() {
    if (source == null) return loader.clear(target)
    // More than twice as many pixels as points nobody sees.
    val part = minOf(1f, 2 / density)
    val options = RequestOptions()
      .override((width * part).toInt(), (height * part).toInt()).downsample(NoLarger).transform(Melt)
    isAsking = true
    loader.asBitmap().load(source).apply(options).into(target)
    isAsking = false
  }

  override fun onDraw(canvas: Canvas) {
    val w = width.toFloat()
    val h = height.toFloat()
    if (picture.shader != null) canvas.drawRect(0f, 0f, w, h, picture)
    canvas.drawRect(0f, h * FROM, w, h, glass)
  }

  /** Makes the picture as large as it is asked for and melts its lower part. */
  private object Melt : BitmapTransformation() {
    override fun transform(pool: BitmapPool, toTransform: Bitmap, outWidth: Int, outHeight: Int): Bitmap {
      val melted = pool.get(outWidth, outHeight, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(melted)
      val w = outWidth.toFloat()
      val h = outHeight.toFloat()
      val brush = Paint(Paint.FILTER_BITMAP_FLAG)
      brush.shader = toTransform.filling(outWidth, outHeight)
      canvas.drawRect(0f, 0f, w, h, brush)
      // From a whole pixel on: half of one would be seen as a line across the picture.
      val from = floor(h * FROM)
      val fog = fog(melted)
      canvas.saveLayer(0f, from, w, h, null)
      brush.shader = null
      canvas.drawBitmap(fog, null, RectF(0f, 0f, w, h), brush)
      brush.shader = curtain(from, h * (FROM + OVER))
      brush.xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN)
      canvas.drawRect(0f, from, w, h, brush)
      canvas.restore()
      return melted
    }

    override fun equals(other: Any?) = other === this
    override fun hashCode() = NAME.hashCode()
    override fun updateDiskCacheKey(messageDigest: MessageDigest) = messageDigest.update(NAME.toByteArray())
  }

  private companion object {
    const val NAME = "holy.fog"
    const val BIRTH_MS = 260L

    /** Where it begins to melt, and over which part of the height it does. */
    const val FROM = 0.44f
    const val OVER = 0.24f

    /** The fog is so many points wide and high, and each of them is mixed with so many on every side. */
    const val FOG = 32
    const val REACH = 3

    /** Three times the average of the neighbours is as smooth as a real blur. */
    fun fog(picture: Bitmap): Bitmap {
      var pixels = IntArray(FOG * FOG)
      picture.scale(FOG * 4, FOG * 4).scale(FOG, FOG).getPixels(pixels, 0, FOG, 0, 0, FOG, FOG)
      repeat(3) { pixels = soften(soften(pixels)) }
      return Bitmap.createBitmap(pixels, FOG, FOG, Bitmap.Config.ARGB_8888)
    }

    /** Mixes each point with its neighbours in the row and turns the picture on its side. */
    private fun soften(pixels: IntArray) = IntArray(pixels.size) { index ->
      val row = index % FOG
      val column = index / FOG
      val count = 2 * REACH + 1
      var red = count / 2
      var green = count / 2
      var blue = count / 2
      for (step in -REACH..REACH) {
        val color = pixels[row * FOG + (column + step).coerceIn(0, FOG - 1)]
        red += Color.red(color)
        green += Color.green(color)
        blue += Color.blue(color)
      }
      Color.rgb(red / count, green / count, blue / count)
    }

    /** It is not there before the picture has begun to melt, and it is almost whole at the lower edge. */
    fun glass(color: Int, height: Int): Shader {
      val steps = 14
      val colors = IntArray(steps + 1) {
        val part = it / steps.toFloat()
        val depth = if (part < 0.48f) 0.55f * part / 0.48f else 0.55f + 0.25f * (part - 0.48f) / 0.52f
        val melted = minOf(1f, part * (1 - FROM) / OVER)
        ColorUtils.setAlphaComponent(color, (255 * depth * melted * melted * (3 - 2 * melted)).toInt())
      }
      return LinearGradient(0f, height * FROM, 0f, height.toFloat(), colors, null, Shader.TileMode.CLAMP)
    }
  }
}
