@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.media3.common.Player
import androidx.media3.common.util.NotificationUtil
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSourceBitmapLoader
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.session.CacheBitmapLoader
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaButtonReceiver
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSession.ConnectionResult
import androidx.media3.session.MediaSession.ControllerInfo
import androidx.media3.session.MediaSession.MediaItemsWithStartPosition
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture

internal fun Context.openAppIntent(): PendingIntent? {
  val intent = packageManager.getLaunchIntentForPackage(packageName)?.putExtra(Intro.DIRECT, true) ?: return null
  return PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
}

/** Side of the cover in the notification and on the lock screen. */
private const val COVER_PX = 512

/**
 * "Play" on headphones works even when the app is closed. The service must not be woken up in
 * vain: Android closes an app whose service has promised to play and has nothing to play.
 */
class HeadphonesReceiver : MediaButtonReceiver() {
  override fun shouldStartForegroundService(context: Context, intent: Intent) = Engine.hasSavedQueue(context)
}

/**
 * Keeps the music playing with the screen off and connects it to everything outside
 * the app: the notification, the lock screen, headphones, a watch, a car.
 */
class PlaybackService : MediaSessionService() {
  private var session: MediaSession? = null
  private val engine get() = Engine.get(this)

  override fun onCreate() {
    super.onCreate()
    setMediaNotificationProvider(
      DefaultMediaNotificationProvider.Builder(this)
        .setChannelId(CHANNEL)
        .setChannelName(R.string.holy_channel_playback)
        .build()
        .apply { setSmallIcon(R.drawable.holy_note) },
    )
    val covers = DataSourceBitmapLoader.Builder(this)
      .setDataSourceFactory(DefaultDataSource.Factory(this, OkHttpDataSource.Factory(NativeHttp.client)))
      .setMaximumOutputDimension(COVER_PX)
      .build()
    val created = MediaSession.Builder(this, engine.player)
      .setCallback(Callback())
      .setBitmapLoader(CacheBitmapLoader(covers))
      .setMediaButtonPreferences(buttons(this, engine.isLiked, engine.player.repeatMode))
      .apply { openAppIntent()?.let(::setSessionActivity) }
      .build()
    session = created
    engine.session = created
    addSession(created)
    // The system has brought the service back after a failure, and the widgets still say that music plays.
    if (engine.player.mediaItemCount == 0) Widgets.showSaved(this)
  }

  /**
   * Old versions of Android wake the service up by themselves when "play" is pressed on headphones.
   * If there is nothing to play, a notification is still required, so it is shown for a moment.
   */
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val isWokenInVain = intent?.action == Intent.ACTION_MEDIA_BUTTON &&
      engine.player.mediaItemCount == 0 && !Engine.hasSavedQueue(this)
    if (!isWokenInVain) return super.onStartCommand(intent, flags, startId)
    NotificationUtil.createNotificationChannel(
      this, CHANNEL, R.string.holy_channel_playback, 0, NotificationUtil.IMPORTANCE_LOW,
    )
    val notification = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.holy_note)
      .setContentTitle(getString(R.string.holy_nothing))
      .build()
    val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0
    harmless("answering headphones") {
      ServiceCompat.startForeground(this, DefaultMediaNotificationProvider.DEFAULT_NOTIFICATION_ID, notification, type)
      ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    }
    stopSelf(startId)
    return START_NOT_STICKY
  }

  override fun onGetSession(controllerInfo: ControllerInfo): MediaSession? = session

  override fun onDestroy() {
    engine.rest()
    session?.release()
    session = null
    super.onDestroy()
  }

  private inner class Callback : MediaSession.Callback {
    override fun onConnect(session: MediaSession, controller: ControllerInfo): ConnectionResult {
      val result = ConnectionResult.AcceptedResultBuilder(session, controller)
      // The system, headphones and watches are trusted; any other app may only see what is playing.
      if (controller.isTrusted) {
        result.setAvailableSessionCommands(
          ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon().add(LIKE).add(REPEAT).build(),
        )
      }
      return result.build()
    }

    override fun onCustomCommand(
      session: MediaSession,
      controller: ControllerInfo,
      customCommand: SessionCommand,
      args: Bundle,
    ): ListenableFuture<SessionResult> {
      when (customCommand) {
        LIKE -> engine.toggleLike()
        REPEAT -> engine.cycleRepeat()
      }
      return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
    }

    /** "Play" was pressed on headphones or on the system player while the app was closed. */
    override fun onPlaybackResumption(
      mediaSession: MediaSession,
      controller: ControllerInfo,
      isForPlayback: Boolean,
    ): ListenableFuture<MediaItemsWithStartPosition> {
      val saved = engine.savedQueue()
        ?: return Futures.immediateFailedFuture(UnsupportedOperationException("Nothing was played yet"))
      return Futures.immediateFuture(saved)
    }
  }

  companion object {
    private const val CHANNEL = "playback"
    private val LIKE = SessionCommand("holy.like", Bundle.EMPTY)
    private val REPEAT = SessionCommand("holy.repeat", Bundle.EMPTY)

    internal fun start(context: Context) {
      try {
        context.startService(Intent(context, PlaybackService::class.java))
      } catch (_: IllegalStateException) {
        // The app went to the background at this very moment; the next "play" will do it.
      }
    }

    /** The heart goes before "previous" and the repeat button right after "next". */
    internal fun buttons(context: Context, isLiked: Boolean, repeatMode: Int): List<CommandButton> {
      val heart = if (isLiked) CommandButton.ICON_HEART_FILLED else CommandButton.ICON_HEART_UNFILLED
      val (loop, loopName) = when (repeatMode) {
        Player.REPEAT_MODE_ALL -> CommandButton.ICON_REPEAT_ALL to R.string.holy_repeat_all
        Player.REPEAT_MODE_ONE -> CommandButton.ICON_REPEAT_ONE to R.string.holy_repeat_one
        else -> CommandButton.ICON_REPEAT_OFF to R.string.holy_repeat_off
      }
      return listOf(
        CommandButton.Builder(heart)
          .setDisplayName(context.getString(if (isLiked) R.string.holy_unlike else R.string.holy_like))
          .setSessionCommand(LIKE)
          .setSlots(CommandButton.SLOT_BACK_SECONDARY, CommandButton.SLOT_OVERFLOW)
          .build(),
        CommandButton.Builder(loop)
          .setDisplayName(context.getString(loopName))
          .setSessionCommand(REPEAT)
          .setSlots(CommandButton.SLOT_FORWARD_SECONDARY, CommandButton.SLOT_OVERFLOW)
          .build(),
      )
    }
  }
}
