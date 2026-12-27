@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.media.audiofx.AudioEffect
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.RenderersFactory
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.MediaCodecAudioRenderer
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSession.MediaItemsWithStartPosition
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread

/**
 * The player itself. One per process: it outlives both the screen and the JavaScript
 * side, so music goes on after the app is swiped away. Main thread only.
 */
internal class Engine private constructor(private val context: Context) : Player.Listener {

  /** Events for JavaScript. */
  interface Listener {
    fun onState(state: Map<String, Any?>)
    fun onTrackFailed(trackId: String, code: String, message: String)
    fun onRepeat(mode: String)
    fun onVolume(volume: Double)
  }

  private val main = Handler(Looper.getMainLooper())
  private val settings = context.getSharedPreferences("holy_player", Context.MODE_PRIVATE)
  private val queueFile = queueFile(context)
  private val database = StandaloneDatabaseProvider(context)
  private val cache = SimpleCache(
    File(context.cacheDir, "audio"),
    LeastRecentlyUsedCacheEvictor(settings.getLong("cacheBytes", DEFAULT_CACHE_BYTES)),
    database,
  )
  val offline = Offline(context, database).apply { setWifiOnly(settings.getBoolean("wifiOnly", false)) }

  var session: MediaSession? = null
  var isLiked = false
    private set

  /** Volume levelling. Only makes loud tracks quieter: the opposite would cause clipping. */
  private val gains = HashMap<String, Float>()
  private var isLevelling = settings.getBoolean("levelling", true)
  private var fade = 1f

  private val failures = HashMap<String, Int>()
  private var skippedInRow = 0
  private var networkCallback: ConnectivityManager.NetworkCallback? = null

  private val widgets = Widgets(context) { this }

  private var sleepAt = 0L
  private val sleepTick = Runnable { onSleepTick() }

  val sources = MediaSources(context, cache, offline) { trackId, stream ->
    main.post {
      gains[trackId] = stream.gain
      applyVolume()
    }
  }

  val player: ExoPlayer = ExoPlayer.Builder(context, audioOnly())
    .setMediaSourceFactory(sources)
    .setLoadControl(
      // Load three minutes, then let the radio sleep until one minute is left.
      DefaultLoadControl.Builder()
        .setBufferDurationsMs(60_000, 180_000, 700, 2_000)
        .setPrioritizeTimeOverSizeThresholds(true)
        .build(),
    )
    .setAudioAttributes(
      AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
      true,
    )
    .setHandleAudioBecomingNoisy(true)
    .setWakeMode(C.WAKE_MODE_NETWORK)
    .setDeviceVolumeControlEnabled(true)
    .build()
    .also { it.addListener(this) }

  /** Without video and subtitle decoders: they are never needed and only take space. */
  private fun audioOnly() = RenderersFactory { handler, _, audioListener, _, _ ->
    val output = ListeningSink(DefaultAudioSink.Builder(context).build())
    arrayOf(MediaCodecAudioRenderer(context, MediaCodecSelector.DEFAULT, handler, audioListener, output))
  }

  // region Commands

  fun setQueue(items: List<MediaItem>, index: Int, positionMs: Long, play: Boolean) {
    failures.clear()
    skippedInRow = 0
    player.setMediaItems(items, index, positionMs)
    if (play) play() else player.pause()
    if (items.isEmpty()) widgets.clear()
  }

  /** New order around the current track, which keeps playing. */
  fun reorder(items: List<MediaItem>, index: Int) {
    val current = player.currentMediaItemIndex
    if (player.mediaItemCount == 0 || items.getOrNull(index)?.mediaId != player.currentMediaItem?.mediaId) {
      return setQueue(items, index, 0, player.playWhenReady)
    }
    player.removeMediaItems(current + 1, player.mediaItemCount)
    player.removeMediaItems(0, current)
    player.addMediaItems(0, items.subList(0, index))
    player.addMediaItems(index + 1, items.subList(index + 1, items.size))
  }

  fun play() {
    if (player.mediaItemCount == 0) return
    PlaybackService.start(context)
    if (player.playbackState == Player.STATE_ENDED) player.seekToDefaultPosition()
    wakeUp()
    fade = 1f
    applyVolume()
    player.play()
  }

  fun skipTo(index: Int) {
    if (index !in 0 until player.mediaItemCount) return
    skippedInRow = 0
    player.seekTo(index, 0)
    play()
  }

  fun next() {
    if (!player.hasNextMediaItem()) return
    skippedInRow = 0
    player.seekToNextMediaItem()
    wakeUp()
  }

  fun previous() {
    skippedInRow = 0
    player.seekToPrevious()
    wakeUp()
  }

  /** After an error the player sleeps. If there is still no connection, it will say so again. */
  private fun wakeUp() {
    stopWaitingForNetwork()
    if (player.playbackState == Player.STATE_IDLE) player.prepare()
  }

  /** A cover found later than the track was queued. The sound is not interrupted. */
  fun setCover(trackId: String, url: String) {
    for (index in 0 until player.mediaItemCount) {
      val item = player.getMediaItemAt(index)
      if (item.mediaId == trackId && item.mediaMetadata.artworkUri == null) {
        player.replaceMediaItem(index, item.withCover(url))
      }
    }
    thread(name = "holy-cover") { harmless("saving a cover") { offline.addCover(trackId, url) } }
  }

  /** The user has given a song another name or cover. The sound is not interrupted. */
  fun describe(item: MediaItem) {
    for (index in 0 until player.mediaItemCount) {
      if (player.getMediaItemAt(index).mediaId == item.mediaId) player.replaceMediaItem(index, item)
    }
  }

  fun setLiked(trackId: String, liked: Boolean) {
    val current = player.currentMediaItem?.mediaId ?: return Widgets.setLiked(context, trackId, liked)
    if (current != trackId || isLiked == liked) return
    isLiked = liked
    refreshButtons()
    widgets.refresh()
  }

  /** Pressed in the notification or in a widget. */
  fun toggleLike() {
    val trackId = player.currentMediaItem?.mediaId ?: return
    setLiked(trackId, !isLiked)
    Likes.send(context, trackId, isLiked)
  }

  /** Pressed in the notification or in a widget: off, the whole queue, this song, off. */
  fun cycleRepeat() {
    player.repeatMode = when (player.repeatMode) {
      Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
      Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
      else -> Player.REPEAT_MODE_OFF
    }
    listener?.onRepeat(repeat)
  }

  var repeat: String
    get() = when (player.repeatMode) {
      Player.REPEAT_MODE_ONE -> "one"
      Player.REPEAT_MODE_ALL -> "all"
      else -> "off"
    }
    set(mode) {
      player.repeatMode = when (mode) {
        "one" -> Player.REPEAT_MODE_ONE
        "all" -> Player.REPEAT_MODE_ALL
        else -> Player.REPEAT_MODE_OFF
      }
    }

  private fun refreshButtons() {
    session?.setMediaButtonPreferences(PlaybackService.buttons(context, isLiked, player.repeatMode))
  }

  /** Draws the widgets anew, words and all. False if there is no song to show. */
  fun refreshWidgets(): Boolean {
    if (player.currentMediaItem == null) return false
    widgets.refresh()
    return true
  }

  /** Words of the song that is playing, for the widgets: `[[ms, "line"], …]`. */
  fun setLyrics(trackId: String, lines: String) {
    if (player.currentMediaItem?.mediaId == trackId) widgets.setWords(trackId, lines)
  }

  fun configure(levelling: Boolean?, cacheBytes: Long?, wifiOnly: Boolean?) {
    val editor = settings.edit()
    if (levelling != null) {
      isLevelling = levelling
      editor.putBoolean("levelling", levelling)
      applyVolume()
    }
    if (wifiOnly != null) {
      editor.putBoolean("wifiOnly", wifiOnly)
      offline.setWifiOnly(wifiOnly)
    }
    // Takes effect at the next start: the cache cannot change its limit on the fly.
    if (cacheBytes != null) editor.putLong("cacheBytes", cacheBytes)
    editor.apply()
  }

  fun cacheBytes(): Long = cache.cacheSpace

  fun offlineBytes(): Long = offline.cache.cacheSpace

  fun clearCache() {
    thread(name = "holy-clear-cache") { harmless("clearing the cache") { cache.keys.forEach(cache::removeResource) } }
  }

  // endregion

  // region Sleep timer

  /** [delayMs] = 0 switches the timer off. */
  fun setSleepTimer(delayMs: Long, atEndOfTrack: Boolean) {
    main.removeCallbacks(sleepTick)
    player.pauseAtEndOfMediaItems = atEndOfTrack
    sleepAt = if (delayMs > 0) System.currentTimeMillis() + delayMs else 0
    fade = 1f
    applyVolume()
    if (delayMs > 0) main.postDelayed(sleepTick, maxOf(0, delayMs - FADE_MS))
    emitState()
  }

  private fun onSleepTick() {
    val left = sleepAt - System.currentTimeMillis()
    if (left > 0 && player.isPlaying) {
      fade = (left.toFloat() / FADE_MS).coerceIn(0f, 1f)
      applyVolume()
      main.postDelayed(sleepTick, 200)
      return
    }
    sleepAt = 0
    player.pause()
    fade = 1f
    applyVolume()
    emitState()
  }

  private fun applyVolume() {
    val gain = if (isLevelling) gains[player.currentMediaItem?.mediaId] ?: 1f else 1f
    player.volume = gain * fade
  }

  // endregion

  // region Player events

  override fun onEvents(player: Player, events: Player.Events) {
    if (events.contains(Player.EVENT_MEDIA_ITEM_TRANSITION)) applyVolume()
    if (events.contains(Player.EVENT_IS_PLAYING_CHANGED) && player.isPlaying) onPlaybackStarted()
    if (events.containsAny(*PLACE_EVENTS)) savePlace()
    if (events.containsAny(*VISIBLE_EVENTS)) emitState()
    if (events.containsAny(*WIDGET_EVENTS)) widgets.refresh()
  }

  override fun onRepeatModeChanged(repeatMode: Int) = refreshButtons()

  override fun onTimelineChanged(timeline: Timeline, reason: Int) {
    if (reason != Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) return
    // Changing the order takes a few steps: only the last of them is worth writing down.
    main.removeCallbacks(saveQueue)
    main.postDelayed(saveQueue, 1000)
  }

  override fun onDeviceVolumeChanged(volume: Int, muted: Boolean) {
    listener?.onVolume(volume())
  }

  override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
    if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) {
      player.pauseAtEndOfMediaItems = false
    }
  }

  private fun onPlaybackStarted() {
    // The song may have been downloaded, and then there is nothing to wait for.
    stopWaitingForNetwork()
    skippedInRow = 0
    failures.remove(player.currentMediaItem?.mediaId)
  }

  fun state(): Map<String, Any?> {
    val item = player.currentMediaItem
    return mapOf(
      "trackId" to item?.mediaId,
      "index" to if (item == null) -1 else player.currentMediaItemIndex,
      "isPlaying" to player.isPlaying,
      "wantsToPlay" to player.playWhenReady,
      "status" to when {
        networkCallback != null -> "offline"
        player.playbackState == Player.STATE_BUFFERING -> "buffering"
        player.playbackState == Player.STATE_READY -> "ready"
        player.playbackState == Player.STATE_ENDED -> "ended"
        else -> "idle"
      },
      "positionMs" to player.currentPosition.toDouble(),
      "durationMs" to (player.duration.takeIf { it != C.TIME_UNSET } ?: 0L).toDouble(),
      "timestamp" to System.currentTimeMillis().toDouble(),
      "sleepAt" to sleepAt.toDouble(),
      "sleepsAtEnd" to player.pauseAtEndOfMediaItems,
    )
  }

  private fun emitState() {
    listener?.onState(state())
  }

  // endregion

  // region Recovery

  override fun onPlayerError(error: PlaybackException) {
    val resolve = error.causes.filterIsInstance<ResolveException>().firstOrNull()
    val current = player.currentMediaItem?.mediaId ?: return
    val trackId = resolve?.trackId ?: current
    val isConnection = resolve?.code == "network" ||
      (resolve == null && error.errorCode in CONNECTION_ERRORS)
    when {
      isConnection && !context.isOnline() -> waitForNetwork()
      resolve != null -> skip(trackId, resolve.code, resolve.message.orEmpty())
      else -> {
        // The address has expired or this phone cannot play the format: ask for another one.
        val attempts = (failures[trackId] ?: 0) + 1
        failures[trackId] = attempts
        StreamResolver.markFailed(trackId)
        if (attempts <= MAX_ATTEMPTS) player.prepare()
        else skip(trackId, "unavailable", error.message.orEmpty())
      }
    }
  }

  /** Goes on to the next track, but does not run through the whole queue if everything fails. */
  private fun skip(trackId: String, code: String, message: String) {
    listener?.onTrackFailed(trackId, code, message)
    failures.remove(trackId)
    skippedInRow += 1
    val current = player.currentMediaItemIndex
    // A failure of the next track is reported while the current one is still finishing.
    val failed = if (player.currentMediaItem?.mediaId == trackId) current else current + 1
    if (!player.playWhenReady || skippedInRow > MAX_SKIPPED || failed + 1 >= player.mediaItemCount) {
      player.pause()
      return
    }
    player.seekTo(failed + 1, 0)
    player.prepare()
  }

  private fun waitForNetwork() {
    if (networkCallback != null) return
    val callback = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        // A moment for DNS and routes to settle.
        main.postDelayed({
          stopWaitingForNetwork()
          if (player.playbackState == Player.STATE_IDLE && player.mediaItemCount > 0) player.prepare()
        }, 800)
      }
    }
    networkCallback = callback
    context.connectivity.registerDefaultNetworkCallback(callback)
    emitState()
  }

  private fun stopWaitingForNetwork() {
    networkCallback?.let(context.connectivity::unregisterNetworkCallback)
    networkCallback = null
  }

  // endregion

  // region Saved queue

  /**
   * For [PlaybackService.Callback.onPlaybackResumption]; the app itself restores its queue on its own.
   * Saved while playing as well: Android may close the app at any moment.
   */
  private val saveQueue = Runnable {
    val count = player.mediaItemCount
    if (count == 0) return@Runnable
    val tracks = List(count) { player.getMediaItemAt(it).trackJson }
    thread(name = "holy-save-queue") {
      synchronized(queueFile) {
        try {
          queueFile.writeText(tracks.joinToString(",", "[", "]"))
        } catch (_: IOException) {
          queueFile.delete()
        }
      }
    }
  }

  private fun savePlace() {
    if (player.mediaItemCount == 0) return
    settings.edit()
      .putInt("index", player.currentMediaItemIndex)
      .putString("trackId", player.currentMediaItem?.mediaId)
      .putLong("positionMs", player.currentPosition)
      .putInt("repeat", player.repeatMode)
      .apply()
  }

  fun savedQueue(): MediaItemsWithStartPosition? {
    val items = try {
      parseTracks(synchronized(queueFile) { queueFile.readText() })
    } catch (_: Exception) {
      return null
    }
    if (items.isEmpty()) return null
    // If the app was closed right between the two notes, the song itself shows the place.
    val trackId = settings.getString("trackId", null)
    val noted = settings.getInt("index", 0).coerceIn(items.indices)
    val index = if (trackId == null || items[noted].mediaId == trackId) noted else items.indexOfFirst { it.mediaId == trackId }
    if (index < 0) return null
    player.repeatMode = settings.getInt("repeat", Player.REPEAT_MODE_OFF)
    return MediaItemsWithStartPosition(items, index, settings.getLong("positionMs", 0))
  }

  // endregion

  /** The service is gone: free the decoder and the buffers, keep the queue and the position. */
  fun rest() {
    session = null
    widgets.rest()
    stopWaitingForNetwork()
    main.removeCallbacks(sleepTick)
    sleepAt = 0
    player.pause()
    player.stop()
  }

  fun volume(): Double {
    val info = player.deviceInfo
    val range = info.maxVolume - info.minVolume
    return if (range <= 0) 1.0 else (player.deviceVolume - info.minVolume).toDouble() / range
  }

  fun setVolume(value: Double) {
    val info = player.deviceInfo
    val level = info.minVolume + Math.round(value * (info.maxVolume - info.minVolume)).toInt()
    player.setDeviceVolume(level.coerceIn(info.minVolume, info.maxVolume), 0)
  }

  /** Opens the sound settings made by the phone's vendor. Null if there are none. */
  fun equalizerIntent(): Intent? {
    val intent = Intent(AudioEffect.ACTION_DISPLAY_AUDIO_EFFECT_CONTROL_PANEL)
      .putExtra(AudioEffect.EXTRA_AUDIO_SESSION, player.audioSessionId)
      .putExtra(AudioEffect.EXTRA_PACKAGE_NAME, context.packageName)
      .putExtra(AudioEffect.EXTRA_CONTENT_TYPE, AudioEffect.CONTENT_TYPE_MUSIC)
    return intent.takeIf { it.resolveActivity(context.packageManager) != null }
  }

  companion object {
    private const val DEFAULT_CACHE_BYTES = 512L * 1024 * 1024
    private const val FADE_MS = 6_000L
    private const val MAX_ATTEMPTS = 6
    private const val MAX_SKIPPED = 4

    private val CONNECTION_ERRORS = setOf(
      PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
      PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,
      PlaybackException.ERROR_CODE_IO_UNSPECIFIED,
    )

    private val VISIBLE_EVENTS = intArrayOf(
      Player.EVENT_TIMELINE_CHANGED,
      Player.EVENT_MEDIA_ITEM_TRANSITION,
      Player.EVENT_PLAYBACK_STATE_CHANGED,
      Player.EVENT_PLAY_WHEN_READY_CHANGED,
      Player.EVENT_IS_PLAYING_CHANGED,
      Player.EVENT_POSITION_DISCONTINUITY,
      Player.EVENT_PLAYER_ERROR,
    )

    private val PLACE_EVENTS = intArrayOf(
      Player.EVENT_MEDIA_ITEM_TRANSITION,
      Player.EVENT_IS_PLAYING_CHANGED,
      Player.EVENT_REPEAT_MODE_CHANGED,
    )

    private val WIDGET_EVENTS = intArrayOf(
      Player.EVENT_MEDIA_ITEM_TRANSITION,
      Player.EVENT_MEDIA_METADATA_CHANGED,
      Player.EVENT_PLAYBACK_STATE_CHANGED,
      Player.EVENT_PLAY_WHEN_READY_CHANGED,
      Player.EVENT_POSITION_DISCONTINUITY,
      Player.EVENT_REPEAT_MODE_CHANGED,
    )

    /** Set by the JavaScript side when it loads, which may be before the first track is played. */
    var listener: Listener? = null

    /** Holds only the application context. */
    @SuppressLint("StaticFieldLeak")
    private var instance: Engine? = null

    fun get(context: Context): Engine {
      check(Looper.myLooper() == Looper.getMainLooper()) { "Engine belongs to the main thread" }
      return instance ?: Engine(context.applicationContext).also { instance = it }
    }

    private fun queueFile(context: Context) = File(context.filesDir, "queue.json")

    /** Whether there is something to go on with after the app was closed. */
    fun hasSavedQueue(context: Context): Boolean = queueFile(context).exists()

    /** Null while nothing has been played or downloaded: the player is not created in vain. */
    fun peek(): Engine? = instance
  }
}
