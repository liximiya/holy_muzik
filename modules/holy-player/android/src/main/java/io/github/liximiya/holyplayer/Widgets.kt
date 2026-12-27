@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentCallbacks2
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** The cover and the name on it. */
class CoverWidget : HolyWidget()

/** The whole player with the words of the song. The larger it is, the more it shows. */
class PlayerWidget : HolyWidget()

abstract class HolyWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    WidgetPainter.forget(ids)
    redraw(context)
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
    redraw(context)

  private fun redraw(context: Context) {
    if (Engine.peek()?.refreshWidgets() == true) return
    // The app may be closed, and the system must not put it to sleep before everything is drawn.
    val work = goAsync()
    Widgets.showSaved(context) { work?.finish() }
  }
}

/** Buttons of the widgets. */
class WidgetActions : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val engine = Engine.peek()
    if (intent.action == LIKE) return like(context, engine)
    // Nothing is loaded: the app was closed. The service restores the queue and plays on.
    if (engine == null || engine.player.mediaItemCount == 0) return resume(context)
    when (intent.action) {
      TOGGLE -> if (engine.player.playWhenReady && engine.player.playbackState != Player.STATE_ENDED) {
        engine.player.pause()
      } else if (engine.session == null) {
        resume(context)
      } else {
        engine.play()
      }
      NEXT -> engine.next()
      PREVIOUS -> engine.previous()
      REPEAT -> engine.cycleRepeat()
    }
  }

  /** Works for a closed app as well: the heart changes at once, and the list of likes hears of it later. */
  private fun like(context: Context, engine: Engine?) {
    if (engine != null && engine.player.mediaItemCount > 0) return engine.toggleLike()
    val song = WidgetSong.saved(context) ?: return
    Widgets.setLiked(context, song.id, !song.isLiked)
    Likes.send(context, song.id, !song.isLiked)
    // The system must not put the app to sleep before it has written the like down.
    val work = goAsync()
    Handler(Looper.getMainLooper()).postDelayed({ work.finish() }, AWAKE_MS)
  }

  private fun resume(context: Context) {
    if (!Engine.hasSavedQueue(context)) {
      context.openAppIntent()?.send()
      return
    }
    val play = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY)
    val intent = Intent(Intent.ACTION_MEDIA_BUTTON)
      .setClass(context, PlaybackService::class.java)
      .putExtra(Intent.EXTRA_KEY_EVENT, play)
    try {
      ContextCompat.startForegroundService(context, intent)
    } catch (_: IllegalStateException) {
      // The system did not allow it from the background: open the app instead.
      context.openAppIntent()?.send()
    }
  }

  internal companion object {
    const val TOGGLE = "holy.widget.toggle"
    const val NEXT = "holy.widget.next"
    const val PREVIOUS = "holy.widget.previous"
    const val REPEAT = "holy.widget.repeat"
    const val LIKE = "holy.widget.like"
    private const val AWAKE_MS = 8_000L

    fun intent(context: Context, action: String): PendingIntent = PendingIntent.getBroadcast(
      context,
      0,
      Intent(context, WidgetActions::class.java).setAction(action),
      PendingIntent.FLAG_IMMUTABLE,
    )
  }
}

/** What the widgets show. Kept on disk, so that after a restart of the phone they are not empty. */
internal data class WidgetSong(
  val id: String,
  val title: String,
  val artist: String,
  val cover: String?,
  val isPlaying: Boolean,
  val isLiked: Boolean,
  val repeat: Int,
) {
  fun save(context: Context, moment: Moment) {
    val json = JSONObject().put("id", id).put("title", title).put("artist", artist).put("cover", cover)
      .put("isLiked", isLiked).put("repeat", repeat)
      .put("position", moment.positionMs).put("duration", moment.durationMs)
    context.notes.edit().putString("song", json.toString()).apply()
  }

  companion object {
    private val Context.notes get() = getSharedPreferences("holy_widgets", Context.MODE_PRIVATE)

    fun note(context: Context): JSONObject? = context.notes.getString("song", null)?.let(::JSONObject)

    fun forget(context: Context) = context.notes.edit().remove("song").apply()

    fun of(engine: Engine): WidgetSong? {
      val player = engine.player
      val item = player.currentMediaItem ?: return null
      val about = item.mediaMetadata
      return WidgetSong(
        id = item.mediaId,
        title = about.title?.toString().orEmpty(),
        artist = about.artist?.toString().orEmpty(),
        cover = about.artworkUri?.toString(),
        isPlaying = player.playWhenReady &&
          player.playbackState != Player.STATE_ENDED && player.playbackState != Player.STATE_IDLE,
        isLiked = engine.isLiked,
        repeat = player.repeatMode,
      )
    }

    /** The song playing now, or the last one. Only for the main thread, where the player lives. */
    fun saved(context: Context): WidgetSong? {
      Engine.peek()?.let { engine -> of(engine)?.let { return it } }
      val json = note(context) ?: return null
      return WidgetSong(
        id = json.getString("id"),
        title = json.getString("title"),
        artist = json.getString("artist"),
        cover = json.text("cover"),
        isPlaying = false,
        isLiked = json.optBoolean("isLiked"),
        repeat = json.optInt("repeat"),
      )
    }
  }
}

internal class WidgetLine(val timeMs: Long, val text: String)

/** The place in the song: which of its words sound now and how much is left. */
internal class Moment(
  val words: List<WidgetLine> = emptyList(),
  val line: Int = -1,
  val positionMs: Long = 0,
  val durationMs: Long = 0,
) {
  companion object {
    /** The place where the last song was left. */
    fun saved(context: Context): Moment {
      val note = WidgetSong.note(context) ?: return Moment()
      return Moment(positionMs = note.optLong("position"), durationMs = note.optLong("duration"))
    }
  }
}

/**
 * Keeps the widgets up to date. If there are none on the home screen, does nothing; while the screen
 * is off or the app itself is open, the words stand still.
 */
internal class Widgets(private val context: Context, private val engine: () -> Engine) : ComponentCallbacks2 {
  private val main = Handler(Looper.getMainLooper())
  private val redraw = Runnable(::draw)
  private val tick = Runnable(::follow)
  private val onScreenOn = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      WidgetPainter.wake()
      follow()
    }
  }

  /** What the button of the widgets says now. */
  private var saysPlaying: Boolean? = null

  private var words: List<WidgetLine> = emptyList()
  private var wordsOf: String? = null

  /** The cover of the next song, already asked for. */
  private var expected: String? = null

  /** Whether there is a place for the words. Changes only when it is known if the new song has them. */
  private var hasWords = false

  init {
    context.registerComponentCallbacks(this)
    val screenOn = IntentFilter(Intent.ACTION_SCREEN_ON)
    ContextCompat.registerReceiver(context, onScreenOn, screenOn, ContextCompat.RECEIVER_NOT_EXPORTED)
  }

  /** The home screen has turned together with the phone, and its places have another shape now. */
  override fun onConfigurationChanged(configuration: Configuration) = refresh()

  @Deprecated("Only for old versions of Android", ReplaceWith("Unit"))
  override fun onLowMemory() = WidgetPainter.forget()

  override fun onTrimMemory(level: Int) {
    if (level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) WidgetPainter.forget()
  }

  /** Several changes usually come at once; they are drawn as one. Only the button answers right away. */
  fun refresh() {
    val isPlaying = WidgetSong.of(engine())?.isPlaying == true
    if (saysPlaying != null && isPlaying != saysPlaying) WidgetPainter.press(context, isPlaying)
    saysPlaying = isPlaying
    main.removeCallbacks(redraw)
    main.postDelayed(redraw, 150)
  }

  /** Nothing is left to play, and the last song is not in the app any more. */
  fun clear() {
    main.removeCallbacks(redraw)
    main.removeCallbacks(tick)
    WidgetSong.forget(context)
    if (isUsed(context)) WidgetPainter.show(context, null, Moment(), hasWords = false)
  }

  fun rest() {
    main.removeCallbacks(tick)
    refresh()
  }

  fun setWords(trackId: String, json: String) {
    wordsOf = trackId
    words = try {
      val lines = JSONArray(json)
      List(lines.length()) { lines.getJSONArray(it).run { WidgetLine(getLong(0), getString(1)) } }
    } catch (_: JSONException) {
      emptyList()
    }
    hasWords = words.isNotEmpty()
    refresh()
  }

  private fun draw() {
    val song = WidgetSong.of(engine()) ?: return
    if (song.id != wordsOf) {
      wordsOf = null
      words = emptyList()
    }
    val moment = moment()
    song.save(context, moment)
    if (!isUsed(context)) return
    WidgetPainter.show(context, song, moment, hasWords)
    waitAfter(moment)
  }

  private fun moment(): Moment {
    val player = engine().player
    val position = player.currentPosition
    val duration = player.duration.takeIf { it != C.TIME_UNSET && it > 0 } ?: 0
    return Moment(words, words.indexOfLast { it.timeMs <= position + LEAD_MS }, position, duration)
  }

  /** Shows the line being sung and how far the song has gone. */
  private fun follow() {
    main.removeCallbacks(tick)
    // Nobody sees them now. They catch up when the screen lights up or the app is left.
    if (isCovered || !context.getSystemService(PowerManager::class.java).isInteractive) return
    if (!isUsed(context)) return
    val song = WidgetSong.of(engine()) ?: return
    val moment = moment()
    WidgetPainter.show(context, song, moment, hasWords)
    waitAfter(moment)
    val next = nextCover()
    if (next != null && next != expected) WidgetPainter.expect(context, next)
    expected = next
  }

  private fun nextCover(): String? {
    val player = engine().player
    val next = player.nextMediaItemIndex
    return if (next == C.INDEX_UNSET) null else player.getMediaItemAt(next).mediaMetadata.artworkUri?.toString()
  }

  private fun waitAfter(moment: Moment) {
    main.removeCallbacks(tick)
    if (!engine().player.isPlaying) return
    val next = words.getOrNull(moment.line + 1)?.let { it.timeMs - LEAD_MS - moment.positionMs }
    main.postDelayed(tick, (next ?: LONGEST_PAUSE_MS).coerceIn(200, LONGEST_PAUSE_MS))
  }

  companion object {
    private const val LEAD_MS = 150L

    /** The progress moves at least so often. */
    private const val LONGEST_PAUSE_MS = 5_000L

    /** The app itself is on the screen, so the home screen is not. Only for the main thread. */
    var isCovered = false

    val kinds: List<Class<out HolyWidget>> = listOf(CoverWidget::class.java, PlayerWidget::class.java)

    fun ids(context: Context, kind: Class<out HolyWidget>): IntArray =
      AppWidgetManager.getInstance(context)?.getAppWidgetIds(ComponentName(context, kind)) ?: IntArray(0)

    fun isUsed(context: Context): Boolean = kinds.any { ids(context, it).isNotEmpty() }

    /** The last song, although nothing is in the player. */
    fun showSaved(context: Context, onShown: () -> Unit = {}) = WidgetPainter.show(
      context.applicationContext, WidgetSong.saved(context), Moment.saved(context), hasWords = false, onShown,
    )

    /** The last song has a heart even before it is in the player again. */
    fun setLiked(context: Context, trackId: String, isLiked: Boolean) {
      val song = WidgetSong.saved(context)?.takeIf { it.id == trackId && it.isLiked != isLiked } ?: return
      val changed = song.copy(isLiked = isLiked)
      val moment = Moment.saved(context)
      changed.save(context, moment)
      if (isUsed(context)) WidgetPainter.show(context.applicationContext, changed, moment, hasWords = false)
    }

    /** Asks the launcher to put a widget on the home screen. False if it cannot do that. */
    fun pin(context: Context, kind: String): Boolean {
      val manager = AppWidgetManager.getInstance(context) ?: return false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || !manager.isRequestPinAppWidgetSupported) return false
      val widget = if (kind == "cover") CoverWidget::class.java else PlayerWidget::class.java
      return manager.requestPinAppWidget(ComponentName(context, widget), null, null)
    }
  }
}
