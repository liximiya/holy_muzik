@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentCallbacks
import android.content.ComponentName
import android.content.Context
import android.content.Intent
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

/** The cover under its halo and one button. */
class CoverWidget : HolyWidget()

/** The whole player: the cover, the line being sung, the buttons. The larger it is, the more it shows. */
class PlayerWidget : HolyWidget()

abstract class HolyWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = redraw(context)

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
    redraw(context)

  private fun redraw(context: Context) {
    if (Engine.peek()?.refreshWidgets() == true) return
    WidgetPainter.show(context.applicationContext, WidgetSong.saved(context), Moment(), hasWords = false)
  }
}

/** Buttons of the widgets. */
class WidgetActions : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val engine = Engine.peek()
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

    fun intent(context: Context, action: String): PendingIntent = PendingIntent.getBroadcast(
      context,
      0,
      Intent(context, WidgetActions::class.java).setAction(action),
      PendingIntent.FLAG_IMMUTABLE,
    )
  }
}

/** What the widgets show. Kept on disk, so that after a restart of the phone they are not empty. */
internal class WidgetSong(
  val id: String,
  val title: String,
  val artist: String,
  val cover: String?,
  val isPlaying: Boolean,
  val repeat: Int,
) {
  fun save(context: Context) {
    val json = JSONObject().put("id", id).put("title", title).put("artist", artist).put("cover", cover)
      .put("repeat", repeat)
    context.notes.edit().putString("song", json.toString()).apply()
  }

  companion object {
    private val Context.notes get() = getSharedPreferences("holy_widgets", Context.MODE_PRIVATE)

    fun of(player: Player): WidgetSong? {
      val item = player.currentMediaItem ?: return null
      val about = item.mediaMetadata
      return WidgetSong(
        id = item.mediaId,
        title = about.title?.toString().orEmpty(),
        artist = about.artist?.toString().orEmpty(),
        cover = about.artworkUri?.toString(),
        isPlaying = player.playWhenReady &&
          player.playbackState != Player.STATE_ENDED && player.playbackState != Player.STATE_IDLE,
        repeat = player.repeatMode,
      )
    }

    /** The song playing now, or the last one. Only for the main thread, where the player lives. */
    fun saved(context: Context): WidgetSong? {
      Engine.peek()?.let { engine -> of(engine.player)?.let { return it } }
      val json = context.notes.getString("song", null)?.let(::JSONObject) ?: return null
      return WidgetSong(
        id = json.getString("id"),
        title = json.getString("title"),
        artist = json.getString("artist"),
        cover = json.text("cover"),
        isPlaying = false,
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
)

/**
 * Keeps the widgets up to date. If there are none on the home screen, does nothing; while
 * the screen is off the words stand still.
 */
internal class Widgets(private val context: Context, private val player: () -> Player) : ComponentCallbacks {
  private val main = Handler(Looper.getMainLooper())
  private val redraw = Runnable(::draw)
  private val tick = Runnable(::follow)

  private var words: List<WidgetLine> = emptyList()
  private var wordsOf: String? = null

  /** Whether there is a place for the words. Changes only when it is known if the new song has them. */
  private var hasWords = false

  init {
    context.registerComponentCallbacks(this)
  }

  /** The home screen has turned together with the phone, and its places have another shape now. */
  override fun onConfigurationChanged(configuration: Configuration) = refresh()

  @Deprecated("Only for old versions of Android", ReplaceWith("Unit"))
  override fun onLowMemory() = Unit

  /** Several changes usually come at once; they are drawn as one. */
  fun refresh() {
    main.removeCallbacks(redraw)
    main.postDelayed(redraw, 150)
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
    val song = WidgetSong.of(player()) ?: return
    song.save(context)
    if (song.id != wordsOf) {
      wordsOf = null
      words = emptyList()
    }
    if (!isUsed(context)) return
    val moment = moment()
    WidgetPainter.show(context, song, moment, hasWords)
    waitAfter(moment)
  }

  private fun moment(): Moment {
    val position = player().currentPosition
    val duration = player().duration.takeIf { it != C.TIME_UNSET && it > 0 } ?: 0
    return Moment(words, words.indexOfLast { it.timeMs <= position + LEAD_MS }, position, duration)
  }

  /** Shows the line being sung and how far the song has gone. */
  private fun follow() {
    if (!isUsed(context)) return
    val song = WidgetSong.of(player()) ?: return
    val moment = moment()
    if (context.getSystemService(PowerManager::class.java).isInteractive) WidgetPainter.sing(context, song, moment)
    waitAfter(moment)
  }

  private fun waitAfter(moment: Moment) {
    main.removeCallbacks(tick)
    if (!player().isPlaying) return
    val next = words.getOrNull(moment.line + 1)?.let { it.timeMs - LEAD_MS - moment.positionMs }
    main.postDelayed(tick, (next ?: LONGEST_PAUSE_MS).coerceIn(200, LONGEST_PAUSE_MS))
  }

  companion object {
    private const val LEAD_MS = 150L
    private const val LONGEST_PAUSE_MS = 15_000L

    val kinds: List<Class<out HolyWidget>> = listOf(CoverWidget::class.java, PlayerWidget::class.java)

    fun ids(context: Context, kind: Class<out HolyWidget>): IntArray =
      AppWidgetManager.getInstance(context)?.getAppWidgetIds(ComponentName(context, kind)) ?: IntArray(0)

    fun isUsed(context: Context): Boolean = kinds.any { ids(context, it).isNotEmpty() }

    /** Asks the launcher to put a widget on the home screen. False if it cannot do that. */
    fun pin(context: Context, kind: String): Boolean {
      val manager = AppWidgetManager.getInstance(context) ?: return false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || !manager.isRequestPinAppWidgetSupported) return false
      val widget = if (kind == "cover") CoverWidget::class.java else PlayerWidget::class.java
      return manager.requestPinAppWidget(ComponentName(context, widget), null, null)
    }
  }
}
