package io.github.liximiya.holyplayer

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/** Songs go from the phone to another device to the end, although the user has left the app. */
class SyncService : Service() {
  private var wifi: WifiManager.WifiLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    NotificationManagerCompat.from(this).createNotificationChannel(
      NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_LOW)
        .setName(getString(R.string.holy_channel_sync))
        .build(),
    )
    val note = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.holy_download)
      .setContentTitle(getString(R.string.holy_syncing))
      .setContentIntent(openAppIntent())
      .setProgress(0, 0, true)
      .setOngoing(true)
      .build()
    harmless("staying awake for the sync") {
      val kind = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
      ServiceCompat.startForeground(this, NOTE, note, kind)
    }
    if (wifi == null) {
      @Suppress("DEPRECATION")
      wifi = getSystemService(WifiManager::class.java)
        ?.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "holy:sync")
        ?.apply { harmless("keeping the network") { acquire() } }
    }
    return START_NOT_STICKY
  }

  /** Android gives such work a few hours a day. The rest goes on when the app is open. */
  override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

  override fun onDestroy() {
    harmless("letting the network go") { wifi?.release() }
    wifi = null
  }

  companion object {
    private const val NOTE = 7201
    private const val CHANNEL = "sync"

    fun start(context: Context) = harmless("starting the sync service") {
      ContextCompat.startForegroundService(context, Intent(context, SyncService::class.java))
    }

    /** Android does not forgive a service that is stopped before it has shown its notification. */
    fun stop(context: Context, isStillOver: () -> Boolean) {
      Handler(Looper.getMainLooper()).postDelayed({
        if (isStillOver()) context.stopService(Intent(context, SyncService::class.java))
      }, 1500)
    }
  }
}
