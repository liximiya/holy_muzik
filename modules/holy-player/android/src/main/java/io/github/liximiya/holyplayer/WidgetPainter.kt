package io.github.liximiya.holyplayer

import android.app.ActivityManager
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RadialGradient
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.scale
import androidx.core.graphics.withTranslation
import androidx.media3.common.Player
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Draws the widgets. A launcher can show only simple things, so the cover melting into the colours of
 * the player, the light and the words are painted here as pictures. The launcher itself lays the
 * buttons over them, turns the lines of the song and swells the light.
 */
internal object WidgetPainter {
  /** [button] is how wide the white button is. */
  private enum class Shape(val layout: Int, val button: Float) {
    /** Narrow and very low: the name and one button beside it. */
    BADGE(R.layout.holy_widget_badge, 40f),

    /** Narrow and low: the button is above and the name is under it. */
    TILE(R.layout.holy_widget_tile, 40f),

    /** A poster with the name on it. */
    COVER(R.layout.holy_widget_cover, 44f),

    /** Too narrow for the name beside the button: the buttons are in a row below it. */
    PILLAR(R.layout.holy_widget_pillar, 40f),

    /** One row of the home screen. */
    STRIP(R.layout.holy_widget_strip, 40f),

    /** Two rows: the cover is at the side. */
    CARD(R.layout.holy_widget_card, 40f),

    /** The cover is above, the whole player is below. */
    TALL(R.layout.holy_widget_tall, 48f),
  }

  private class Place(val id: Int, val shape: Shape, val width: Float, val height: Float, val sings: Boolean)

  private class Art(val cover: Bitmap?, val ink: Ink, val halo: Int)

  /** The cover of the song: on its way, here, or out of reach. */
  private class Cover(val url: String) {
    private val since = SystemClock.elapsedRealtime()
    val age get() = SystemClock.elapsedRealtime() - since
    var art: Art? = null
    var hasFailed = false
  }

  /** A picture in a widget, and the one whose place it has taken. */
  private class Face(val picture: Bitmap, val side: Int = 0, val before: Bitmap = picture, val since: Long = 0) {
    /** The one before has not left yet. */
    val isComing get() = before !== picture && SystemClock.elapsedRealtime() - since < TURN_MS

    fun next(picture: Bitmap) = Face(picture, 1 - side, this.picture, SystemClock.elapsedRealtime())

    fun settled() = if (before === picture || isComing) this else Face(picture, side)
  }

  /** What a widget shows now: enough to show it again with a small change. */
  private class Shown(
    val plan: Plan,
    val song: WidgetSong?,
    val art: Art,
    val moment: Moment,
    val look: String,
    val cover: Face,
    val name: Face,
    val verse: Face?,
    val lines: String,
    /** Which of the [lights] is on. */
    val light: Int?,
  )

  private class Lamps(val halo: Bitmap, val glow: Bitmap?)

  private val dawn by lazy { Art(null, checkNotNull(Ink.of(DAWN)), DEFAULT_LIGHT) }
  private val worker = Executors.newSingleThreadScheduledExecutor { Thread(it, "holy-widgets") }

  /** A slow connection must hold back neither the buttons nor the next cover. */
  private val covers = Executors.newFixedThreadPool(2) { Thread(it, "holy-widget-covers") }

  @Volatile private var cover: Cover? = null

  // Used only by the worker.
  private val shown = HashMap<Int, Shown>()
  private val lamps = HashMap<String, Lamps>()
  private var lights = 0
  private var last: () -> Boolean = { true }
  private val waiting = ArrayList<() -> Unit>()

  /** Shows a song, or that there is none yet. */
  fun show(
    context: Context,
    song: WidgetSong?,
    moment: Moment,
    hasWords: Boolean,
    onShown: () -> Unit = {},
  ) = work {
    waiting += onShown
    last = { draw(context, song, moment, hasWords) }
    showAgain()
  }

  private fun showAgain() {
    var isShown = true
    harmless("drawing a widget") { isShown = last() }
    if (!isShown) return
    waiting.forEach { it() }
    waiting.clear()
  }

  /** False while the cover is on its way: until then the song before is shown. */
  private fun draw(context: Context, song: WidgetSong?, moment: Moment, hasWords: Boolean): Boolean {
    val screen = context.resources.configuration
    val isWide = screen.orientation == Configuration.ORIENTATION_LANDSCAPE
    val places = places(context, isWide)
    shown.keys.retainAll(places.map { it.id }.toSet())
    if (places.isEmpty()) return true
    val art = artOf(context, song?.cover) ?: return false
    // The home screen of a tablet turns together with it, and by then the app may be closed. So a song
    // that is not playing is left with the launcher in both shapes.
    val turned = if (song?.isPlaying != true && screen.smallestScreenWidthDp >= 600) places(context, !isWide) else emptyList()
    for ((index, place) in places.withIndex()) {
      val plan = Plan(context, place, song, hasWords)
      val there = turned.getOrNull(index)
      if (there == null) {
        update(context, plan, song, art, moment)
        continue
      }
      val (views) = build(context, plan, song, art, moment, null, 0.45f)
      val (other) = build(context, Plan(context, there, song, hasWords), song, art, moment, null, 0.45f)
      val both = if (isWide) RemoteViews(views, other) else RemoteViews(other, views)
      AppWidgetManager.getInstance(context).updateAppWidget(place.id, both)
      shown.remove(place.id)
    }
    return true
  }

  /** The button and the light answer at once; everything else comes a moment later. */
  fun press(context: Context, isPlaying: Boolean) = work {
    for (one in shown.values.toList()) {
      one.song?.let { update(context, one.plan, it.copy(isPlaying = isPlaying), one.art, one.moment) }
    }
  }

  /** The home screen has been opened, and the light over the button comes to life once more. */
  fun wake() = work { lights++ }

  /** The launcher has just laid these widgets out, and there is nothing in them. */
  fun forget(ids: IntArray) = work { shown.keys.removeAll(ids.toSet()) }

  /** The pictures are kept only to answer sooner. */
  fun forget() = work {
    shown.clear()
    lamps.clear()
    if (cover?.art != null) cover = null
  }

  private fun work(task: () -> Unit) = worker.execute { harmless("drawing a widget", task) }

  /**
   * Brings a widget up to date. The system repeats everything it has been told whenever anything changes, also
   * after a partial update, and to turn something over once more is to let it come once more. So each update
   * says everything, and turns over only what is new.
   */
  private fun update(
    context: Context,
    plan: Plan,
    song: WidgetSong?,
    art: Art,
    moment: Moment,
    isForced: Boolean = false,
  ) {
    val id = plan.place.id
    val before = shown[id]?.takeIf { it.plan.shape == plan.shape }
    if (!isForced && before?.art === art && before.look == look(context, plan, song, moment)) return
    val (views, now) = build(context, plan, song, art, moment, before, 1f)
    AppWidgetManager.getInstance(context).updateAppWidget(id, views)
    shown[id] = now
    if (isNew(now.cover, before?.cover)) {
      worker.schedule({ harmless("drawing a widget") { settle(context, id) } }, TURN_MS, TimeUnit.MILLISECONDS)
    }
  }

  /** The new cover has come, and there is no need to keep the one before under it. */
  private fun settle(context: Context, id: Int) {
    val now = shown[id] ?: return
    if (!now.cover.isComing) update(context, now.plan, now.song, now.art, now.moment, isForced = true)
  }

  /** Everything that can be seen in a widget. */
  private fun look(context: Context, plan: Plan, song: WidgetSong?, moment: Moment): String {
    val way = if (plan.hasProgress && moment.durationMs > 0) moment.positionMs * 300 / moment.durationMs else 0
    val light = if (isShining(context, song)) lights else null
    return listOf(
      plan.key, song?.isPlaying, song?.isLiked, song?.repeat, light, lines(plan, song, moment), way,
    ).joinToString("|")
  }

  /** A weak phone has better things to do than to swell the light over the button. */
  private fun isShining(context: Context, song: WidgetSong?): Boolean = song?.isPlaying == true &&
    !isWeak(context) && !context.getSystemService(PowerManager::class.java).isPowerSaveMode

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
        val sings = kind == PlayerWidget::class.java
        val w = if (width > 0) width.toFloat() else if (sings) 320f else 160f
        val h = if (height > 0) height.toFloat() else 160f
        val shape = when {
          w < 230f -> when {
            h < 88f -> Shape.BADGE
            h < (if (w < 165f) 170f else 112f) -> Shape.TILE
            w < 165f || h > 1.35f * w -> Shape.PILLAR
            else -> Shape.COVER
          }
          h < 124f -> Shape.STRIP
          h < 205f || w / h > 1.6f -> Shape.CARD
          else -> Shape.TALL
        }
        Place(id, shape, w, h, sings)
      }
    }
  }

  /** Null while the cover is on its way, but not for long. */
  private fun artOf(context: Context, url: String?): Art? {
    if (url == null) return dawn
    val known = cover?.takeIf { it.url == url && !(it.hasFailed && it.age > RETRY_MS) } ?: fetch(context, url)
    return known.art ?: dawn.takeIf { known.hasFailed || known.age >= PATIENCE_MS }
  }

  private fun fetch(context: Context, url: String): Cover {
    val wanted = Cover(url)
    cover = wanted
    covers.execute {
      // Ten songs may have been skipped since then.
      if (cover !== wanted) return@execute
      var art: Art? = null
      harmless("loading a cover") { art = load(context, url) }
      work {
        wanted.art = art
        wanted.hasFailed = art == null
        if (cover === wanted) showAgain()
      }
    }
    worker.schedule({ if (cover === wanted && wanted.art == null) showAgain() }, PATIENCE_MS, TimeUnit.MILLISECONDS)
    return wanted
  }

  /** The song that comes next will not have to wait for its cover. */
  fun expect(context: Context, url: String) = covers.execute {
    harmless("loading a cover") { if (!copyOf(context, url).exists()) bring(context, url) }
  }

  /** The last covers stay on the phone: when it has just been turned on, there is no connection yet. */
  private fun copyOf(context: Context, url: String) =
    File(File(context.noBackupFilesDir, "widgets"), UUID.nameUUIDFromBytes(url.toByteArray()).toString())

  private fun bring(context: Context, url: String): Bitmap {
    val cover = Artwork.load(context, url, if (isWeak(context)) 400 else 720)
    harmless("keeping a cover") {
      val copy = copyOf(context, url)
      val folder = checkNotNull(copy.parentFile).apply { mkdirs() }
      val part = File.createTempFile("cover", null, folder)
      part.outputStream().use { cover.compress(Bitmap.CompressFormat.JPEG, 92, it) }
      part.renameTo(copy)
      folder.listFiles().orEmpty().sortedByDescending(File::lastModified).drop(KEPT).forEach(File::delete)
    }
    return cover
  }

  private fun load(context: Context, url: String): Art {
    val copy = copyOf(context, url)
    val saved = if (copy.setLastModified(System.currentTimeMillis())) BitmapFactory.decodeFile(copy.path) else null
    val cover = saved ?: bring(context, url)
    val ink = Ink.of(Artwork.mesh(cover)) ?: dawn.ink
    return Art(cover, ink, Color.parseColor(Artwork.colors(cover).getValue("halo")))
  }

  private fun isWeak(context: Context): Boolean =
    context.getSystemService(ActivityManager::class.java).isLowRamDevice

  // region The plan

  /** Where the words of the song are. */
  private enum class Verse {
    NOWHERE,

    /** There is no room for both: the line being sung takes the place of the artist. */
    ONE_LINE,
    LINES,
  }

  /** Which way the cover melts. */
  private enum class Melting { DOWN, RIGHT, LEFT }

  /** Sizes of everything in one widget, in points. They repeat what its layout says. */
  private class Plan(context: Context, val place: Place, song: WidgetSong?, hasWords: Boolean) {
    val shape = place.shape

    val verse = when (shape) {
      Shape.BADGE, Shape.TILE, Shape.COVER, Shape.PILLAR -> Verse.NOWHERE
      Shape.STRIP -> Verse.ONE_LINE
      Shape.CARD, Shape.TALL -> when {
        place.height < (if (shape == Shape.CARD) 140f else 350f) -> Verse.ONE_LINE
        hasWords && place.sings -> Verse.LINES
        else -> Verse.NOWHERE
      }
    }

    val hasProgress = shape == Shape.TALL || shape == Shape.CARD && verse != Verse.ONE_LINE

    /** A strip is short, and a line of a song often needs two rows there. */
    val rows = if (shape == Shape.STRIP && place.sings && hasWords && place.height >= 84f) 2 else 1

    /** Nothing will stand under the name, so it may have that place too. */
    val isAlone = song?.artist.isNullOrEmpty() && !hasWords
    private val names = if (isAlone && !(shape == Shape.TILE && place.height < 104f)) 2 else 1

    /** The cover at the side takes so much. */
    private val side = when {
      song == null -> 0f
      shape == Shape.STRIP -> minOf(place.height * 1.3f, place.width * 0.36f)
      shape == Shape.CARD -> minOf(place.height * 1.12f, place.width * 0.54f)
      else -> 0f
    }

    /** In a short strip the name matters more than the second button, and on a low poster there is no room for it. */
    val hasNext = when (shape) {
      Shape.STRIP -> place.width >= 300f
      Shape.COVER -> place.height >= 146f
      else -> true
    }

    /** Where the words begin and how much room they have. */
    val left = maxOf(18f, side * if (shape == Shape.STRIP) 0.88f else 0.86f)
    val width = when (shape) {
      Shape.BADGE -> place.width - 80f
      Shape.COVER -> place.width - 76f
      Shape.TILE, Shape.PILLAR -> place.width - 28f
      Shape.STRIP -> place.width - left - if (hasNext) 114f else 70f
      Shape.CARD -> place.width - left - 16f
      Shape.TALL -> place.width - 36f
    }

    val title: StaticLayout
    val artist: StaticLayout?

    init {
      val name = song?.title ?: context.getString(R.string.holy_nothing)
      title = when (shape) {
        Shape.BADGE, Shape.TILE -> fitting(context, name, floatArrayOf(15f, 14f), Font.BOLD, width, names)
        Shape.COVER -> text(context, name, 16f, Font.BOLD, 1f, width, 1).takeIf(::isWhole)
          ?: fitting(context, name, floatArrayOf(14.5f, 13.5f), Font.BOLD, width, 2)
        Shape.PILLAR -> if (place.height < 200f) fitting(context, name, floatArrayOf(17f, 15.5f, 14f), Font.BOLD, width, 1)
        else fitting(context, name, floatArrayOf(19f, 17.5f, 16f), Font.BOLD, width, 2)
        Shape.STRIP -> fitting(context, name, floatArrayOf(16f, 15f), Font.BOLD, width, names)
        Shape.CARD -> if (verse == Verse.NOWHERE) {
          text(context, name, 21f, Font.BOLD, 1f, width, 1).takeIf(::isWhole)
            ?: fitting(context, name, floatArrayOf(18f, 16.5f), Font.BOLD, width, 2)
        } else {
          fitting(context, name, floatArrayOf(17.5f, 16f), Font.BOLD, width, 1)
        }
        Shape.TALL -> when (verse) {
          Verse.LINES -> fitting(context, name, floatArrayOf(25f, 22f, 20f), Font.BOLD, width, 1)
          Verse.ONE_LINE -> fitting(context, name, floatArrayOf(21f, 19f), Font.BOLD, width, 1)
          Verse.NOWHERE -> fitting(context, name, floatArrayOf(29f, 26f, 23f), Font.BOLD, width, 2)
        }
      }
      val size = when (shape) {
        Shape.BADGE, Shape.TILE, Shape.COVER, Shape.PILLAR -> 12.5f
        Shape.STRIP, Shape.CARD -> 13f
        Shape.TALL -> 15.5f
      }
      // On a very low one the button would lie on the name.
      val who = if (shape == Shape.TILE && place.height < 104f) "" else song?.artist.orEmpty()
      artist = if (verse == Verse.ONE_LINE || who.isEmpty()) null
      else text(context, who, size, Font.MEDIUM, 0.8f, width, 1)
    }

    /** Pictures of words have some air around them, or their shadow would be cut. */
    val nameHeight = AIR * 2 + title.height + (artist?.height ?: 0)

    /** What the name and the buttons of a card leave between them. */
    private val between = place.height - CARD_TOP - nameHeight + OVERLAP - UNDER_CARD - if (hasProgress) PROGRESS else 0f

    val verseHeight: Float = when (verse) {
      Verse.NOWHERE -> 0f
      Verse.ONE_LINE -> {
        val height = AIR * 2 + rows * ROW * if (shape == Shape.TALL) 15.5f else 13f
        if (shape == Shape.CARD) minOf(height, between) else height
      }
      Verse.LINES -> if (shape == Shape.CARD) {
        between
      } else {
        // The cover keeps almost a half; the rest is for the words, but not more than they need.
        val free = place.height - UNDER_TALL - nameHeight + OVERLAP + AIR
        minOf(free - 0.86f * minOf(place.width * 1.06f, place.height * 0.46f), 230f)
      }
    }.coerceAtLeast(1f)

    /** The place of the cover, which way it melts, and where that begins and ends. */
    val cover: RectF
    val melting: Melting
    var from = 0.36f
    var to = 0.94f

    init {
      val w = place.width
      val h = place.height
      when (shape) {
        Shape.BADGE -> {
          cover = RectF(maxOf(0f, w - h * 1.36f), 0f, w, h)
          melting = Melting.LEFT
          to = 0.92f
        }
        Shape.TILE -> {
          cover = RectF(0f, 0f, w, h)
          melting = Melting.DOWN
          calm(h - 5f - nameHeight + AIR)
        }
        Shape.STRIP, Shape.CARD -> {
          cover = RectF(0f, 0f, side, h)
          melting = Melting.RIGHT
          from = if (shape == Shape.CARD) 0.50f else 0.44f
          to = 0.92f
        }
        Shape.COVER -> {
          cover = RectF(0f, 0f, w, minOf(h, w * 1.36f))
          melting = Melting.DOWN
          calm(h - 12f - nameHeight + AIR)
        }
        Shape.PILLAR -> {
          // On a low one there is little room above the name, and a part of the cover is under it.
          val name = h - UNDER_PILLAR - nameHeight + AIR
          cover = RectF(0f, 0f, w, maxOf(name / 0.84f, minOf(h, w * 0.86f)))
          melting = Melting.DOWN
          calm(name)
        }
        Shape.TALL -> {
          // The cover has melted by the place where the name begins.
          val verse = if (verse == Verse.NOWHERE) 0f else verseHeight - OVERLAP
          val name = h - UNDER_TALL - verse - nameHeight + AIR
          val part = if (this.verse == Verse.LINES) 0.86f else if (this.verse == Verse.NOWHERE) 0.84f else 0.8f
          cover = RectF(0f, 0f, w, minOf(name / part, w * 1.6f))
          melting = Melting.DOWN
          from = 0.42f
        }
      }
    }

    /** White words cannot be read on a light cover, so it has almost melted where they begin. */
    private fun calm(words: Float) {
      to = minOf(to, (words + 20f) / cover.height())
      from = (to - 0.58f).coerceIn(0f, from)
    }

    /** Whatever changes the picture or the name. */
    val key = listOf(song?.id, song?.cover, song?.title, song?.artist, place.width, place.height, verse, rows)
      .joinToString("|")

    /** The line being sung, or the artist while nobody sings. */
    fun line(song: WidgetSong?, moment: Moment): String {
      val sung = if (place.sings) moment.words.getOrNull(moment.line)?.text else null
      return sung?.ifEmpty { null } ?: song?.artist.orEmpty()
    }
  }

  // endregion

  // region Views

  private fun build(
    context: Context,
    plan: Plan,
    song: WidgetSong?,
    art: Art,
    moment: Moment,
    before: Shown?,
    share: Float,
  ): Pair<RemoteViews, Shown> {
    val views = RemoteViews(context.packageName, plan.shape.layout)
    val isPlaying = song?.isPlaying == true
    val density = context.resources.displayMetrics.density
    val lines = lines(plan, song, moment)
    val isSameName = before?.plan?.key == plan.key
    val cover = face(before?.cover, isSameName && before?.art === art) { picture(context, plan, song, art, share) }
    val name = face(before?.name, isSameName) { name(plan, density) }
    val verse = if (plan.verse == Verse.NOWHERE) null
    else face(before?.verse, isSameName && before?.lines == lines) { verse(context, plan, song, moment, density) }

    // The new cover comes over the one before: the wallpaper is never seen through them.
    views.setImageViewBitmap(R.id.holy_widget_under, if (cover.isComing) cover.before else cover.picture)
    views.setImageViewBitmap(R.id.holy_widget_picture, cover.picture)
    if (isNew(cover, before?.cover)) views.setDisplayedChild(R.id.holy_widget_pictures, 0)
    turn(views, Flipper.NAME, name, before?.name)
    if (verse != null) turn(views, Flipper.VERSE, verse, before?.verse)
    if (plan.shape == Shape.TALL || plan.shape == Shape.CARD) {
      // In a card their place stays empty, or the buttons would go up.
      val absent = if (plan.shape == Shape.CARD) View.INVISIBLE else View.GONE
      views.setViewVisibility(Flipper.VERSE.id, if (verse == null) absent else View.VISIBLE)
    }
    if (plan.shape == Shape.STRIP) {
      // A name that is alone stands in the middle.
      views.setViewVisibility(Flipper.VERSE.id, if (plan.isAlone) View.GONE else View.VISIBLE)
    }
    describe(views, plan, song, moment)

    if (plan.shape == Shape.STRIP || plan.shape == Shape.CARD) {
      val start = (plan.left - AIR) * density
      val end = (if (plan.shape == Shape.CARD) 10f else 8f) * density
      val top = if (plan.shape == Shape.CARD) CARD_TOP * density else 0f
      val bottom = if (plan.shape == Shape.CARD) 9f * density else 0f
      views.setViewPadding(
        R.id.holy_widget_column, start.roundToInt(), top.roundToInt(), end.roundToInt(), bottom.roundToInt(),
      )
    }

    val isShining = isShining(context, song)
    val lamps = lamps(plan.shape, art.halo, isPlaying, isShining, density)
    views.setImageViewBitmap(R.id.holy_widget_halo, lamps.halo)
    lamps.glow?.let { views.setImageViewBitmap(R.id.holy_widget_glow, it) }
    // The light comes to life with every song and whenever the home screen is opened, and then calms down.
    val light = if (isShining && !cover.isComing) lights else null
    views.setViewVisibility(R.id.holy_widget_light, if (light == null) View.GONE else View.VISIBLE)
    if (light != null && light != before?.light) views.setDisplayedChild(R.id.holy_widget_glows, 0)

    context.openAppIntent()?.let { views.setOnClickPendingIntent(android.R.id.background, it) }
    buttons(context, views, plan, song)
    toggle(context, views, isPlaying)
    // Nothing was ever played: the button leads to the app, where there is something to choose.
    val press = if (song == null) context.openAppIntent() else WidgetActions.intent(context, WidgetActions.TOGGLE)
    views.setOnClickPendingIntent(R.id.holy_widget_toggle, press)
    progress(views, plan, song, moment)
    val look = look(context, plan, song, moment)
    return views to Shown(plan, song, art, moment, look, cover, name, verse, lines, light)
  }

  private fun lamps(shape: Shape, color: Int, isLit: Boolean, isShining: Boolean, density: Float): Lamps {
    if (lamps.size > 12) lamps.clear()
    return lamps.getOrPut("$shape $color $isLit $isShining") {
      Lamps(halo(shape, color, isLit, density), if (isShining) glow(shape, color) else null)
    }
  }

  /** The same picture as before, or a new one in its place. */
  private fun face(before: Face?, isSame: Boolean, draw: () -> Bitmap): Face = when {
    before == null -> Face(draw())
    isSame -> before.settled()
    else -> before.next(draw())
  }

  private fun isNew(now: Face, before: Face?): Boolean = before != null && before.picture !== now.picture

  /** Two pictures of words lie one over the other, and one of them is seen. */
  private enum class Flipper(val id: Int, val first: Int, val second: Int) {
    NAME(R.id.holy_widget_names, R.id.holy_widget_name_a, R.id.holy_widget_name_b),
    VERSE(R.id.holy_widget_verses, R.id.holy_widget_verse_a, R.id.holy_widget_verse_b),
  }

  /** New words come on the other side, and the old ones leave. */
  private fun turn(views: RemoteViews, flipper: Flipper, now: Face, before: Face?) {
    val (seen, other) = if (now.side == 0) flipper.first to flipper.second else flipper.second to flipper.first
    views.setImageViewBitmap(seen, now.picture)
    if (isNew(now, before)) views.setDisplayedChild(flipper.id, now.side)
    // What is leaving must look the same to the end.
    if (!now.isComing) views.setImageViewBitmap(other, now.picture)
  }

  private fun describe(views: RemoteViews, plan: Plan, song: WidgetSong?, moment: Moment) {
    val name = song?.let { listOf(it.title, it.artist).filter(String::isNotEmpty).joinToString() }
    views.setContentDescription(Flipper.NAME.first, name)
    views.setContentDescription(Flipper.NAME.second, name)
    if (plan.verse == Verse.NOWHERE) return
    val line = if (plan.place.sings) moment.words.getOrNull(moment.line)?.text else null
    views.setContentDescription(Flipper.VERSE.first, line)
    views.setContentDescription(Flipper.VERSE.second, line)
  }

  private fun toggle(context: Context, views: RemoteViews, isPlaying: Boolean) {
    views.setImageViewResource(
      R.id.holy_widget_toggle,
      if (isPlaying) R.drawable.holy_pause else R.drawable.holy_play,
    )
    views.setContentDescription(
      R.id.holy_widget_toggle,
      context.getString(if (isPlaying) R.string.holy_pause else R.string.holy_play),
    )
  }

  private fun buttons(context: Context, views: RemoteViews, plan: Plan, song: WidgetSong?) {
    // The launcher would name them in the language of the phone, and the app may have one of its own.
    fun button(id: Int, action: String, name: Int) {
      views.setOnClickPendingIntent(id, WidgetActions.intent(context, action))
      views.setContentDescription(id, context.getString(name))
    }
    if (plan.shape == Shape.BADGE || plan.shape == Shape.TILE) return
    button(R.id.holy_widget_next, WidgetActions.NEXT, R.string.holy_next)
    if (plan.shape == Shape.STRIP || plan.shape == Shape.COVER) {
      views.setViewVisibility(R.id.holy_widget_next, if (plan.hasNext) View.VISIBLE else View.GONE)
      return
    }
    button(R.id.holy_widget_previous, WidgetActions.PREVIOUS, R.string.holy_previous)
    if (plan.shape == Shape.PILLAR) return
    val isLiked = song?.isLiked == true
    button(R.id.holy_widget_like, WidgetActions.LIKE, if (isLiked) R.string.holy_unlike else R.string.holy_like)
    views.setImageViewResource(
      R.id.holy_widget_like,
      if (isLiked) R.drawable.holy_heart_full else R.drawable.holy_heart,
    )
    if (plan.shape == Shape.CARD) {
      // A narrow card keeps the buttons one cannot do without.
      views.setViewVisibility(R.id.holy_widget_like, if (plan.width >= 150f) View.VISIBLE else View.GONE)
      views.setViewVisibility(R.id.holy_widget_previous, if (plan.width >= 108f) View.VISIBLE else View.GONE)
      return
    }
    button(R.id.holy_widget_repeat, WidgetActions.REPEAT, R.string.holy_repeat)
    views.setImageViewResource(
      R.id.holy_widget_repeat,
      if (song?.repeat == Player.REPEAT_MODE_ONE) R.drawable.holy_repeat_one else R.drawable.holy_repeat,
    )
    val isOff = song == null || song.repeat == Player.REPEAT_MODE_OFF
    views.setInt(R.id.holy_widget_repeat, "setImageAlpha", if (isOff) 130 else 255)
  }

  private fun progress(views: RemoteViews, plan: Plan, song: WidgetSong?, moment: Moment) {
    if (plan.shape != Shape.TALL && plan.shape != Shape.CARD) return
    val visibility = if (!plan.hasProgress) View.GONE else if (song == null) View.INVISIBLE else View.VISIBLE
    views.setViewVisibility(R.id.holy_widget_progress, visibility)
    views.setProgressBar(R.id.holy_widget_progress, moment.durationMs.toInt(), moment.positionMs.toInt(), false)
  }

  // endregion

  // region Pictures

  /** The cover melting into the colours of the player. */
  private fun picture(context: Context, plan: Plan, song: WidgetSong?, art: Art, share: Float): Bitmap {
    val width = plan.place.width
    val height = plan.place.height
    val scale = scale(context, plan, share)
    // Every song flows in its own way.
    val time = 40f + abs(song?.id.hashCode() % 1000) * 0.37f
    val picture = art.ink.still(
      (width * scale).roundToInt().coerceAtLeast(1),
      (height * scale).roundToInt().coerceAtLeast(1),
      time,
      veil = if (plan.shape == Shape.TALL) 0.45f else 0.25f,
    )
    val canvas = Canvas(picture)
    canvas.scale(scale, scale)
    if (art.cover != null) melt(canvas, art.cover, plan, scale) else if (song != null) mark(context, canvas, plan)
    val radius = corner(context)
    val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = 1f
      color = 0x21FFFFFF
    }
    canvas.drawRoundRect(0.5f, 0.5f, width - 0.5f, height - 0.5f, radius - 0.5f, radius - 0.5f, edge)
    val corners = Path().apply {
      fillType = Path.FillType.INVERSE_WINDING
      addRoundRect(0f, 0f, width, height, radius, radius, Path.Direction.CW)
    }
    canvas.drawPath(corners, eraser)
    // The launcher will read it where it is: otherwise it would be copied at every line of the song.
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) picture.asShared() else picture
  }

  /** A note instead of a cover, where nothing else would be at the side. */
  private fun mark(context: Context, canvas: Canvas, plan: Plan) {
    if (plan.melting != Melting.RIGHT) return
    val note = context.getDrawable(R.drawable.holy_no_cover) ?: return
    val size = plan.cover.height() * 0.36f
    val left = plan.cover.width() * 0.46f - size / 2
    val top = plan.cover.centerY() - size / 2
    note.alpha = 72
    note.setBounds(left.toInt(), top.toInt(), (left + size).toInt(), (top + size).toInt())
    note.draw(canvas)
  }

  private fun melt(canvas: Canvas, cover: Bitmap, plan: Plan, scale: Float) {
    val area = plan.cover
    var picture = cover
    // A large picture drawn small at once would be all in grains.
    while (minOf(picture.width, picture.height) >= 2 * scale * maxOf(area.width(), area.height())) {
      picture = picture.scale(picture.width / 2, picture.height / 2)
    }
    val fading = when (plan.melting) {
      Melting.DOWN -> LinearGradient(0f, area.top, 0f, area.bottom, FADE, plan.stops, Shader.TileMode.CLAMP)
      Melting.RIGHT -> LinearGradient(area.left, 0f, area.right, 0f, FADE, plan.stops, Shader.TileMode.CLAMP)
      Melting.LEFT -> LinearGradient(area.right, 0f, area.left, 0f, FADE, plan.stops, Shader.TileMode.CLAMP)
    }
    canvas.saveLayer(area, null)
    canvas.drawBitmap(picture, part(picture, area.width() / area.height()), area, smooth)
    // Not only the area: it ends in the middle of a pixel, and a thin line would be left of the cover.
    canvas.drawPaint(Paint().apply {
      shader = fading
      xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN)
    })
    canvas.restore()
  }

  private val Plan.stops: FloatArray
    get() = FloatArray(FADE.size) { from + (to - from) * it / (FADE.size - 1) }

  /** The largest part of a picture with these proportions. Faces are above the middle. */
  private fun part(picture: Bitmap, ratio: Float): Rect {
    val width = minOf(picture.width.toFloat(), picture.height * ratio)
    val height = width / ratio
    val left = (picture.width - width) / 2
    val top = (picture.height - height) * 0.3f
    return Rect(left.toInt(), top.toInt(), (left + width).toInt(), (top + height).toInt())
  }

  /** The ring over the button and the light around it. When the music stops, the ring goes out. */
  private fun halo(shape: Shape, color: Int, isLit: Boolean, density: Float): Bitmap {
    val button = shape.button * density
    val picture = Bitmap.createBitmap(
      (button * 2.4f).roundToInt(), (button * 2.2f).roundToInt(), Bitmap.Config.ARGB_8888,
    )
    val canvas = Canvas(picture)
    if (isLit) shine(canvas, button, color, 0.55f)
    lamp(canvas, button, color, if (isLit) 1f else 0f, level = 0.35f, PaintedLamp())
    return picture
  }

  /** Only the soft light: the launcher makes it swell and calm down. */
  private fun glow(shape: Shape, color: Int): Bitmap {
    val button = shape.button * 1.5f
    val picture = Bitmap.createBitmap(
      (button * 2.4f).roundToInt(), (button * 2.2f).roundToInt(), Bitmap.Config.ARGB_8888,
    )
    val canvas = Canvas(picture)
    shine(canvas, button, color, 0.7f)
    lamp(canvas, button, color, 0.8f, level = 1f, PaintedLamp(hasRing = false))
    return picture
  }

  /** The light around the button, but not on it. */
  private fun shine(canvas: Canvas, button: Float, color: Int, power: Float) {
    val x = button * 1.2f
    val y = button * 1.1f
    val reach = button * 1.05f
    fun tint(part: Float) = Color.argb(
      (255 * power * part).toInt(), Color.red(color), Color.green(color), Color.blue(color),
    )
    val light = RadialGradient(
      x, y, reach,
      intArrayOf(tint(1f), tint(1f), tint(0.52f), tint(0.2f), tint(0.05f), tint(0f)),
      floatArrayOf(0f, 0.47f, 0.6f, 0.75f, 0.9f, 1f),
      Shader.TileMode.CLAMP,
    )
    canvas.drawCircle(x, y, reach, Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = light })
    canvas.drawCircle(x, y, button / 2 - 0.5f, eraser)
  }

  private fun lamp(canvas: Canvas, button: Float, color: Int, power: Float, level: Float, lamp: Lamp) {
    val glow = Glow().apply {
      x = button * 1.2f
      y = button * 0.54f
      radiusX = button * 0.47f
      radiusY = button * 0.113f
      thickness = button * 0.036f
      reach = button * 0.42f
      tint = color
      lit = power
      this.level = level
    }
    canvas.save()
    canvas.rotate(4f, glow.x, glow.y)
    lamp.draw(canvas, glow, canvas.width, canvas.height)
    canvas.restore()
  }

  // endregion

  // region Words

  private fun name(plan: Plan, density: Float): Bitmap = words(plan.width, plan.nameHeight, density) {
    plan.title.draw(this)
    translate(0f, plan.title.height.toFloat())
    plan.artist?.draw(this)
  }

  /** Changes together with what the picture of the words says. */
  private fun lines(plan: Plan, song: WidgetSong?, moment: Moment): String = when (plan.verse) {
    Verse.NOWHERE -> ""
    Verse.ONE_LINE -> plan.line(song, moment)
    Verse.LINES -> if (!plan.place.sings || moment.words.isEmpty()) "" else "${song?.id} ${moment.line}"
  }

  private fun verse(context: Context, plan: Plan, song: WidgetSong?, moment: Moment, density: Float): Bitmap =
    words(plan.width, plan.verseHeight, density) {
      val room = plan.verseHeight - AIR * 2
      val lines = if (plan.place.sings) moment.words else emptyList()
      val now = moment.line
      when {
        plan.verse == Verse.ONE_LINE -> {
          val sizes = if (plan.shape == Shape.TALL) floatArrayOf(15.5f, 14.5f, 13.5f, 12.5f) else floatArrayOf(13f, 12f)
          fitting(context, plan.line(song, moment), sizes, Font.MEDIUM, plan.width, plan.rows, 0.86f).draw(this)
        }
        plan.shape == Shape.CARD -> {
          val line = lines.getOrNull(now)?.text.orEmpty()
          val sizes = floatArrayOf(15.5f, 14.5f, 13.5f, 12.5f)
          translate(0f, 2f)
          whole(context, line, sizes, Font.SEMIBOLD, plan.width, room - 2f).draw(this)
        }
        else -> {
          // The line being sung is above, the coming ones fade away below it.
          var y = 10f
          var alpha = 0.42f
          for (index in maxOf(0, now) until lines.size) {
            val value = lines[index].text
            if (value.isEmpty()) continue
            val line = if (index == now) {
              whole(context, value, floatArrayOf(24f, 21f, 18f), Font.BOLD, plan.width, minOf(room - y, 64f))
            } else {
              text(context, value, 20f, Font.BOLD, alpha, plan.width, 2, hasShadow = false).also { alpha *= 0.56f }
            }
            if (index != now && y + line.height > room + 2f) break
            withTranslation(0f, y) { line.draw(this) }
            y += line.height + 5f
          }
        }
      }
    }

  /** A picture for words, with some air around them. */
  private fun words(width: Float, height: Float, density: Float, paint: Canvas.() -> Unit): Bitmap {
    val picture = Bitmap.createBitmap(
      ((width + AIR * 2) * density).roundToInt().coerceAtLeast(1),
      (height * density).roundToInt().coerceAtLeast(1),
      Bitmap.Config.ARGB_8888,
    )
    Canvas(picture).apply {
      scale(density, density)
      translate(AIR, AIR)
      paint()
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

  private fun isWhole(text: StaticLayout): Boolean = text.getEllipsisCount(text.lineCount - 1) == 0

  /** The text in the largest of the sizes that shows it to the end in so many lines, or in the smallest. */
  private fun fitting(
    context: Context,
    value: String,
    sizes: FloatArray,
    font: Font,
    width: Float,
    lines: Int,
    alpha: Float = 1f,
  ): StaticLayout {
    val tries = sizes.asSequence().map { text(context, value, it, font, alpha, width, lines) }
    return tries.firstOrNull(::isWhole) ?: tries.last()
  }

  /** The same for a place of this height, in as many lines as it takes. */
  private fun whole(
    context: Context,
    value: String,
    sizes: FloatArray,
    font: Font,
    width: Float,
    height: Float,
  ): StaticLayout {
    val tries = sizes.asSequence().map { size ->
      text(context, value, size, font, 1f, width, maxOf(1, (height / (size * ROW)).toInt()))
    }
    return tries.firstOrNull(::isWhole) ?: tries.last()
  }

  private fun text(
    context: Context,
    value: String,
    size: Float,
    font: Font,
    alpha: Float,
    width: Float,
    lines: Int,
    hasShadow: Boolean = true,
  ): StaticLayout {
    val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      typeface = font.typeface(context)
      textSize = size
      letterSpacing = -0.018f
      color = Color.argb((255 * alpha).toInt().coerceIn(0, 255), 255, 255, 255)
      isSubpixelText = true
      isLinearText = true
      // What is left of the cover under the words must not disturb them.
      if (hasShadow) setShadowLayer(AIR, 0f, 0.5f, 0x4D000000)
    }
    return StaticLayout.Builder.obtain(value, 0, value.length, paint, width.toInt().coerceAtLeast(1))
      .setMaxLines(lines)
      .setEllipsize(TextUtils.TruncateAt.END)
      .setAlignment(Layout.Alignment.ALIGN_NORMAL)
      .setIncludePad(false)
      .setLineSpacing(0f, if (lines > 1) 0.98f else 1f)
      .build()
  }

  // endregion

  // region Tools

  private val smooth = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
  private val eraser = Paint(Paint.ANTI_ALIAS_FLAG).apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR) }

  /** Pixels in a point: sharp, but the system takes only so many pictures, and that depends on the screen. */
  private fun scale(context: Context, plan: Plan, share: Float): Float {
    val screen = context.resources.displayMetrics
    val lamps = 2 * 2.4f * 2.2f * plan.shape.button * plan.shape.button
    val words = (plan.width + AIR * 2) * (plan.nameHeight + plan.verseHeight)
    // There are two covers while one of them takes the place of the other.
    val free = 1.4f * screen.widthPixels * screen.heightPixels - (words + lamps) * screen.density * screen.density
    val pixels = (free / 2).coerceIn(50_000f, if (isWeak(context)) 500_000f else 1_300_000f)
    return minOf(screen.density, sqrt(share * pixels / (plan.place.width * plan.place.height)))
  }

  private fun corner(context: Context): Float {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return 24f
    val radius = context.resources.getDimension(android.R.dimen.system_app_widget_background_radius)
    return radius / context.resources.displayMetrics.density
  }

  // endregion

  /** So long a new cover comes: the animations in `res/anim` take no longer. */
  private const val TURN_MS = 750L

  /** A song waits for its cover no longer than this. */
  private const val PATIENCE_MS = 1_500L

  /** So many covers stay on the phone. */
  private const val KEPT = 5

  /** A cover that was out of reach is asked for once more. */
  private const val RETRY_MS = 30_000L

  /** The air around pictures of words, on every side. */
  private const val AIR = 6f

  /** The words lie so much over the air below the name. */
  private const val OVERLAP = 10f

  /** From the words of a high widget down to its edge: the progress, the buttons and the air between. */
  private const val UNDER_TALL = 102f

  /** The same for a pillar: the buttons and the air around them. */
  private const val UNDER_PILLAR = 66f

  /** The same for a card without its progress, and the air above its name. */
  private const val UNDER_CARD = 67f
  private const val CARD_TOP = 7f
  private const val PROGRESS = 4f

  /** How much height a line of text takes, compared with its size. */
  private const val ROW = 1.28f

  private const val DEFAULT_LIGHT = 0xFFFFC58C.toInt()

  /** From solid to nothing along a smooth curve: a straight one would show where it begins. */
  private val FADE = IntArray(11) {
    val part = it / 10f
    Color.argb((255 * (1 - part * part * (3 - 2 * part))).toInt(), 0, 0, 0)
  }

  /** The same colours as `DAWN` in the theme of the app: there is no cover to take them from. */
  private const val DAWN = "E8843FDE6248B8406A5B3BA8" + "D0583CC43A5C7C2F863A3FA6" +
    "8E2F4C6A246834308A1F4A8E" + "4A1D4A2E1C5C1B2C6A16405F"
}
