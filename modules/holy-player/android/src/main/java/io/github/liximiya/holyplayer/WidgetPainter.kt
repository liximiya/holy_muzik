package io.github.liximiya.holyplayer

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.withTranslation
import androidx.media3.common.Player
import java.util.concurrent.Executors
import kotlin.math.sqrt

/**
 * Draws the widgets. A launcher can show only simple things, so everything beautiful —
 * the glass, the cover, the light — is painted here as one picture, and only the buttons
 * and the words lie on top of it.
 */
internal object WidgetPainter {
  private enum class Shape(val layout: Int) {
    COVER(R.layout.holy_widget_cover),
    BADGE(R.layout.holy_widget_badge),
    STRIP(R.layout.holy_widget_strip),
    CARD(R.layout.holy_widget_card),
    TALL(R.layout.holy_widget_tall),
  }

  private class Place(val id: Int, val shape: Shape, val width: Float, val height: Float) {
    /** Only the cover: no words and no progress. */
    val isCover get() = shape == Shape.COVER || shape == Shape.BADGE

    /** A low and short place: the name of the song matters more than the way back. */
    val isTight get() = shape == Shape.STRIP && width < 300f
  }

  private class Art(val cover: Bitmap?, val backdrop: Bitmap?, val halo: Int)

  private val worker = Executors.newSingleThreadExecutor { Thread(it, "holy-widgets") }

  // Used only by the worker.
  private var artOf: String? = null
  private var art = Art(null, null, DEFAULT_LIGHT)

  /** Draws everything anew. */
  fun show(context: Context, song: WidgetSong?, moment: Moment, hasWords: Boolean) = work {
    val isWide = context.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
    val places = places(context, isWide)
    if (places.isEmpty()) return@work
    val art = artOf(context, song)
    val manager = AppWidgetManager.getInstance(context)
    if (song?.isPlaying == true) {
      for (place in places) manager.updateAppWidget(place.id, build(context, place, song, art, moment, hasWords))
      return@work
    }
    // The app may be closed by the time the phone is turned, so both pictures are left with the launcher.
    for ((here, there) in places.zip(places(context, !isWide))) {
      val now = build(context, here, song, art, moment, hasWords, share = 0.5f)
      val turned = build(context, there, song, art, moment, hasWords, share = 0.5f)
      manager.updateAppWidget(here.id, if (isWide) RemoteViews(now, turned) else RemoteViews(turned, now))
    }
  }

  /** Changes only the words and the progress of a playing song; the picture under them stays. */
  fun sing(context: Context, song: WidgetSong, moment: Moment) = work {
    val manager = AppWidgetManager.getInstance(context)
    val isWide = context.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
    for (place in places(context, isWide)) {
      if (place.isCover) continue
      val views = RemoteViews(context.packageName, place.shape.layout)
      write(context, views, place, song, moment, scale(context, place))
      manager.partiallyUpdateAppWidget(place.id, views)
    }
  }

  private fun write(
    context: Context,
    views: RemoteViews,
    place: Place,
    song: WidgetSong?,
    moment: Moment,
    scale: Float,
  ) {
    views.setImageViewBitmap(R.id.holy_widget_words, words(context, place, song, moment, scale))
    views.setContentDescription(R.id.holy_widget_words, moment.words.getOrNull(moment.line)?.text)
    if (place.shape != Shape.STRIP) {
      views.setProgressBar(R.id.holy_widget_progress, moment.durationMs.toInt(), moment.positionMs.toInt(), false)
    }
  }

  private fun work(task: () -> Unit) = worker.execute { harmless("drawing a widget", task) }

  private fun places(context: Context, isWide: Boolean): List<Place> {
    val manager = AppWidgetManager.getInstance(context) ?: return emptyList()
    return Widgets.kinds.flatMap { kind ->
      Widgets.ids(context, kind).map { id ->
        val options = manager.getAppWidgetOptions(id)
        val width = options.getInt(
          if (isWide) AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH,
        )
        val height = options.getInt(
          if (isWide) AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT,
        )
        val isCover = kind == CoverWidget::class.java
        val w = if (width > 0) width.toFloat() else if (isCover) 160f else 320f
        val h = if (height > 0) height.toFloat() else 160f
        val shape = when {
          isCover -> if (h < 150) Shape.BADGE else Shape.COVER
          h < 104 -> Shape.STRIP
          h < 205 || w / h > 1.6f -> Shape.CARD
          else -> Shape.TALL
        }
        Place(id, shape, w, h)
      }
    }
  }

  private fun artOf(context: Context, song: WidgetSong?): Art {
    val url = song?.cover
    if (url == null) return Art(null, null, DEFAULT_LIGHT)
    if (url == artOf) return art
    return try {
      val cover = Artwork.load(context, url, COVER_PX)
      Art(cover, Artwork.backdrop(cover), Color.parseColor(Artwork.colors(cover).getValue("halo"))).also {
        artOf = url
        art = it
      }
    } catch (_: Exception) {
      Art(null, null, DEFAULT_LIGHT)
    }
  }

  // region The picture

  private fun build(
    context: Context,
    place: Place,
    song: WidgetSong?,
    art: Art,
    moment: Moment,
    hasWords: Boolean,
    share: Float = 1f,
  ): RemoteViews {
    val views = RemoteViews(context.packageName, place.shape.layout)
    val isPlaying = song?.isPlaying == true
    val scale = scale(context, place, share)
    val picture = Bitmap.createBitmap(
      (place.width * scale).toInt().coerceAtLeast(1),
      (place.height * scale).toInt().coerceAtLeast(1),
      Bitmap.Config.ARGB_8888,
    )
    val canvas = Canvas(picture)
    canvas.scale(scale, scale)
    // Everything below is drawn in points.
    val ring = if (place.isCover) {
      paintCover(context, canvas, place, song, art)
    } else {
      paintGlass(context, canvas, place, song, art, hasWords)
    }
    lamp(canvas, scale, picture, ring, art.halo, isPlaying)
    round(picture, corner(context) * scale)

    views.setImageViewBitmap(R.id.holy_widget_picture, picture)
    views.setContentDescription(R.id.holy_widget_picture, song?.let { "${it.title}, ${it.artist}" })
    context.openAppIntent()?.let { views.setOnClickPendingIntent(R.id.holy_widget_picture, it) }
    views.setImageViewResource(
      R.id.holy_widget_toggle,
      if (isPlaying) R.drawable.holy_pause else R.drawable.holy_play,
    )
    views.setContentDescription(
      R.id.holy_widget_toggle,
      context.getString(if (isPlaying) R.string.holy_pause else R.string.holy_play),
    )
    // Nothing was ever played: the button leads to the app, where there is something to choose.
    val toggle = if (song == null) context.openAppIntent() else WidgetActions.intent(context, WidgetActions.TOGGLE)
    views.setOnClickPendingIntent(R.id.holy_widget_toggle, toggle)

    if (!place.isCover) write(context, views, place, song, moment, scale)

    // While music plays the light of the ring slowly swells and calms down.
    views.removeAllViews(R.id.holy_widget_light)
    if (isPlaying) {
      val light = RemoteViews(context.packageName, R.layout.holy_widget_light)
      light.setImageViewBitmap(R.id.holy_widget_glow, glow(place, ring, art.halo))
      views.addView(R.id.holy_widget_light, light)
    }

    if (place.shape != Shape.BADGE) {
      views.setOnClickPendingIntent(R.id.holy_widget_next, WidgetActions.intent(context, WidgetActions.NEXT))
      views.setOnClickPendingIntent(R.id.holy_widget_previous, WidgetActions.intent(context, WidgetActions.PREVIOUS))
    }
    if (place.shape == Shape.STRIP) {
      views.setViewVisibility(R.id.holy_widget_previous, if (place.isTight) View.GONE else View.VISIBLE)
    }
    if (place.shape == Shape.CARD || place.shape == Shape.TALL) {
      views.setOnClickPendingIntent(R.id.holy_widget_repeat, WidgetActions.intent(context, WidgetActions.REPEAT))
      views.setImageViewResource(
        R.id.holy_widget_repeat,
        if (song?.repeat == Player.REPEAT_MODE_ONE) R.drawable.holy_repeat_one else R.drawable.holy_repeat,
      )
      views.setInt(
        R.id.holy_widget_repeat,
        "setImageAlpha",
        if (song == null || song.repeat == Player.REPEAT_MODE_OFF) 120 else 255,
      )
      views.setViewVisibility(R.id.holy_widget_progress, if (song == null) View.INVISIBLE else View.VISIBLE)
    }
    return views
  }

  /** The cover from edge to edge, darker below, where the name is. Returns the place of the ring. */
  private fun paintCover(context: Context, canvas: Canvas, place: Place, song: WidgetSong?, art: Art): RectF {
    val all = RectF(0f, 0f, place.width, place.height)
    canvas.drawColor(Color.BLACK)
    art.cover?.let { canvas.drawBitmap(it, square(it, place.width / place.height), all, smooth) }
    shade(canvas, all, 0f, place.height * 0.42f, 0x73000000, 0)
    shade(canvas, all, place.height * 0.36f, place.height, 0, 0xEB000000.toInt())
    // The buttons lie below the name if there is room for them, otherwise there is one beside it.
    val isBadge = place.shape == Shape.BADGE
    val width = place.width - 28f - if (isBadge) BUTTON else 0f
    val name = text(context, song?.title ?: context.getString(R.string.holy_nothing), 15f, Font.BOLD, 1f, width, 1)
    val who = text(context, song?.artist.orEmpty(), 12.5f, Font.MEDIUM, 0.72f, width, 1)
    val top = place.height - (if (isBadge) 14f else BUTTONS) - who.height - name.height
    canvas.withTranslation(14f, top) { name.draw(this) }
    canvas.withTranslation(14f, top + name.height) { who.draw(this) }
    val radius = place.width * 0.20f
    return ring(place.width / 2, place.height * 0.17f, radius)
  }

  /** Glass in the colours of the cover, and the cover on it. Returns the place of the ring. */
  private fun paintGlass(
    context: Context,
    canvas: Canvas,
    place: Place,
    song: WidgetSong?,
    art: Art,
    hasWords: Boolean,
  ): RectF {
    val all = RectF(0f, 0f, place.width, place.height)
    canvas.drawColor(0xFF0E0C0B.toInt())
    art.backdrop?.let { canvas.drawBitmap(it, square(it, place.width / place.height), all, smooth) }
    shade(canvas, all, 0f, place.height, 0x1A000000, 0x73000000)

    val side: Float
    val left: Float
    val top: Float
    when (place.shape) {
      Shape.STRIP -> {
        side = minOf(52f, place.height - 22f)
        left = 14f
        top = (place.height - side) / 2 + 4f
      }
      Shape.CARD -> {
        val room = place.width * COVER_PART
        side = minOf(room - 26f, place.height - 46f)
        left = (room - side) / 2 + 3f
        top = (place.height - side) / 2 + 8f
      }
      else -> {
        // A song without words: the cover takes their place.
        val room = place.height - CONTROLS
        side = if (hasWords) 60f else minOf(room - 44f, place.width * 0.42f)
        left = 18f
        top = if (hasWords) 26f else (room - side) / 2 + 7f
      }
    }
    val isLarge = place.shape == Shape.TALL && !hasWords
    val frame = RectF(left, top, left + side, top + side)
    val radius = if (place.shape == Shape.CARD || isLarge) 12f else 9f
    if (art.cover != null) {
      canvas.drawRoundRect(frame, radius, radius, rounded(art.cover, frame))
    } else {
      canvas.drawRoundRect(frame, radius, radius, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x1AFFFFFF })
    }

    if (place.shape != Shape.STRIP) {
      val x = if (place.shape == Shape.CARD) place.width * COVER_PART + 4f else left + side + 14f
      val width = place.width - x - 16f
      val title = song?.title ?: context.getString(R.string.holy_nothing)
      val name = text(context, title, if (isLarge) 20f else 16f, Font.BOLD, 1f, width, if (isLarge) 3 else 1)
      val who =
        text(context, song?.artist.orEmpty(), if (isLarge) 14f else 13f, Font.MEDIUM, 0.66f, width, if (isLarge) 2 else 1)
      val y = if (place.shape == Shape.CARD) 14f else top + (side - name.height - who.height) / 2
      canvas.withTranslation(x, y) { name.draw(this) }
      canvas.withTranslation(x, y + name.height) { who.draw(this) }
    }
    return ring(frame.centerX(), frame.top - side * 0.045f, side * 0.29f)
  }

  private fun ring(x: Float, y: Float, radius: Float) = RectF(x - radius, y - radius * 0.23f, x + radius, y + radius * 0.23f)

  private fun light(ring: RectF, scale: Float) = Glow().apply {
    x = ring.centerX() * scale
    y = ring.centerY() * scale
    radiusX = ring.width() / 2 * scale
    radiusY = ring.height() / 2 * scale
    thickness = maxOf(1.6f, ring.width() * 0.026f) * scale
    reach = ring.width() * 0.30f * scale
    fall = ring.width() * 0.9f * scale
  }

  private fun lamp(canvas: Canvas, scale: Float, picture: Bitmap, ring: RectF, color: Int, isLit: Boolean) {
    canvas.setMatrix(Matrix())
    val glow = light(ring, scale).apply {
      tint = color
      lit = if (isLit) 1f else 0.14f
      level = 0.12f
    }
    PaintedLamp().draw(canvas, glow, picture.width, picture.height)
  }

  /** Only the soft light, small: the launcher fades it in and out over the picture. */
  private fun glow(place: Place, ring: RectF, color: Int): Bitmap {
    val picture = Bitmap.createBitmap(
      place.width.toInt().coerceAtLeast(1),
      place.height.toInt().coerceAtLeast(1),
      Bitmap.Config.ARGB_8888,
    )
    val glow = light(ring, 1f).apply {
      tint = color
      lit = 0.75f
      level = 1f
    }
    PaintedLamp(hasRing = false).draw(Canvas(picture), glow, picture.width, picture.height)
    return picture
  }

  // endregion

  // region The words

  private fun words(
    context: Context,
    place: Place,
    song: WidgetSong?,
    moment: Moment,
    scale: Float,
  ): Bitmap {
    val lines = moment.words
    val current = moment.line
    val width: Float
    val height: Float
    when (place.shape) {
      Shape.STRIP -> {
        width = place.width - 80f - 8f - if (place.isTight) 90f else 132f
        height = place.height
      }
      Shape.CARD -> {
        width = place.width * (1 - COVER_PART) - 20f
        height = place.height - 60f - 62f
      }
      else -> {
        width = place.width - 36f
        height = place.height - 98f - CONTROLS
      }
    }
    val picture = Bitmap.createBitmap(
      (width * scale).toInt().coerceAtLeast(1),
      (height * scale).toInt().coerceAtLeast(1),
      Bitmap.Config.ARGB_8888,
    )
    val canvas = Canvas(picture)
    canvas.scale(scale, scale)
    val now = lines.getOrNull(current)?.text.orEmpty()
    when (place.shape) {
      Shape.STRIP -> {
        val name = text(context, song?.title.orEmpty(), 15f, Font.BOLD, 1f, width, 1)
        val second = text(context, now.ifEmpty { song?.artist.orEmpty() }, 12.5f, Font.MEDIUM, 0.72f, width, 1)
        canvas.withTranslation(0f, (height - name.height - second.height) / 2) {
          name.draw(this)
          translate(0f, name.height.toFloat())
          second.draw(this)
        }
      }
      Shape.CARD -> {
        val line = whole(context, now, floatArrayOf(15f, 13.5f, 12f), Font.SEMIBOLD, 0.94f, width, height)
        canvas.withTranslation(0f, maxOf(0f, (height - line.height) / 2)) { line.draw(this) }
      }
      else -> {
        val coming = (maxOf(0, current)..current + 4).filter { !lines.getOrNull(it)?.text.isNullOrEmpty() }
        if (height < LOW) {
          // There is a place for one line only: the one being sung or, in a pause, the next one.
          val index = coming.firstOrNull() ?: return picture
          val alpha = if (index == current) 1f else 0.5f
          val sizes = floatArrayOf(18f, 16f, 14.5f, 13f)
          val line = whole(context, lines[index].text, sizes, Font.BOLD, alpha, width, height - AIR)
          canvas.withTranslation(0f, maxOf(0f, (height - line.height) / 2)) { line.draw(this) }
          return picture
        }
        // The line being sung stands a third from the top, the coming ones fade away below.
        var y = 4f
        val before = lines.getOrNull(current - 1)?.text
        if (before != null && height > 120f) {
          val line = text(context, before, 17f, Font.SEMIBOLD, 0.34f, width, 1)
          canvas.withTranslation(0f, y) { line.draw(this) }
          y += line.height + 8f
        }
        for (index in coming) {
          val isNow = index == current
          val alpha = if (isNow) 1f else 0.5f - (index - current) * 0.1f
          val line = text(context, lines[index].text, if (isNow) 21f else 17f, Font.BOLD, alpha, width, 2)
          if (y + line.height > height) break
          canvas.withTranslation(0f, y) { line.draw(this) }
          y += line.height + 8f
        }
      }
    }
    return picture
  }

  private enum class Font(val file: String, val fallback: Int) {
    MEDIUM("onest_500medium", Typeface.NORMAL),
    SEMIBOLD("onest_600semi_bold", Typeface.BOLD),
    BOLD("onest_700bold", Typeface.BOLD),
  }

  private val fonts = HashMap<Font, Typeface>()

  /** The font of the app. It belongs to the app, not to this module, hence the search by name. */
  private fun Font.typeface(context: Context): Typeface = fonts.getOrPut(this) {
    val id = context.resources.getIdentifier(file, "font", context.packageName)
    (if (id == 0) null else ResourcesCompat.getFont(context, id)) ?: Typeface.defaultFromStyle(fallback)
  }

  /** The text in the largest of the sizes that shows it to the end; if none does, in the smallest. */
  private fun whole(
    context: Context,
    value: String,
    sizes: FloatArray,
    font: Font,
    alpha: Float,
    width: Float,
    height: Float,
  ): StaticLayout {
    val tries = sizes.asSequence().map { size ->
      text(context, value, size, font, alpha, width, maxOf(1, (height / (size * ROW)).toInt()))
    }
    return tries.firstOrNull { it.getEllipsisCount(it.lineCount - 1) == 0 } ?: tries.last()
  }

  private fun text(
    context: Context,
    value: String,
    size: Float,
    font: Font,
    alpha: Float,
    width: Float,
    lines: Int,
  ): StaticLayout {
    val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      typeface = font.typeface(context)
      textSize = size
      letterSpacing = -0.01f
      color = Color.argb((255 * alpha).toInt().coerceIn(0, 255), 255, 255, 255)
      isSubpixelText = true
      isLinearText = true
    }
    return StaticLayout.Builder.obtain(value, 0, value.length, paint, width.toInt().coerceAtLeast(1))
      .setMaxLines(lines)
      .setEllipsize(TextUtils.TruncateAt.END)
      .setAlignment(Layout.Alignment.ALIGN_NORMAL)
      .setIncludePad(false)
      .setLineSpacing(0f, 1.12f)
      .build()
  }

  // endregion

  // region Tools

  private val smooth = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)

  /** Pixels in a point: sharp, but never more than the system agrees to take, and that depends on the screen. */
  private fun scale(context: Context, place: Place, share: Float = 1f): Float {
    val screen = context.resources.displayMetrics
    val pixels = share * minOf(MAX_PIXELS, 0.6f * screen.widthPixels * screen.heightPixels)
    return minOf(screen.density, sqrt(pixels / (place.width * place.height)))
  }

  private fun corner(context: Context): Float {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return 22f
    val radius = context.resources.getDimension(android.R.dimen.system_app_widget_background_radius)
    return radius / context.resources.displayMetrics.density
  }

  /** The largest middle part of a picture with these proportions. */
  private fun square(picture: Bitmap, ratio: Float): Rect {
    val width = minOf(picture.width.toFloat(), picture.height * ratio)
    val height = width / ratio
    val left = (picture.width - width) / 2
    val top = (picture.height - height) / 2
    return Rect(left.toInt(), top.toInt(), (left + width).toInt(), (top + height).toInt())
  }

  private fun shade(canvas: Canvas, area: RectF, from: Float, to: Float, first: Int, last: Int) {
    val paint = Paint().apply { shader = LinearGradient(0f, from, 0f, to, first, last, Shader.TileMode.CLAMP) }
    canvas.drawRect(area.left, minOf(from, to), area.right, maxOf(from, to), paint)
  }

  private fun rounded(cover: Bitmap, frame: RectF) = Paint(smooth).apply {
    val source = RectF(square(cover, 1f))
    shader = BitmapShader(cover, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
      setLocalMatrix(Matrix().apply { setRectToRect(source, frame, Matrix.ScaleToFit.FILL) })
    }
  }

  private fun round(picture: Bitmap, radius: Float) {
    val copy = picture.copy(Bitmap.Config.ARGB_8888, false)
    val area = RectF(0f, 0f, picture.width.toFloat(), picture.height.toFloat())
    picture.eraseColor(Color.TRANSPARENT)
    Canvas(picture).drawRoundRect(area, radius, radius, Paint(smooth).apply {
      shader = BitmapShader(copy, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
    })
  }

  // endregion

  private const val COVER_PX = 480
  private const val COVER_PART = 0.38f
  private const val BUTTON = 48f

  /** Heights of the rows of buttons below the cover and below the words. */
  private const val BUTTONS = 58f
  private const val CONTROLS = 69f

  /** In a place lower than this there is one line of the song, without its neighbours. */
  private const val LOW = 92f

  /** Between the line being sung and what stands above and below it. */
  private const val AIR = 6f

  /** How much height a line of text takes, compared with its size. */
  private const val ROW = 1.28f
  private const val MAX_PIXELS = 1_100_000f
  private const val DEFAULT_LIGHT = 0xFFFFC58C.toInt()
}
