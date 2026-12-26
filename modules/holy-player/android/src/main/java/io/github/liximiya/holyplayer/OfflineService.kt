@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.app.Notification
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadNotificationHelper
import androidx.media3.exoplayer.offline.DownloadService
import androidx.media3.exoplayer.scheduler.Scheduler

/** Keeps downloads going while the app is in the background. */
class OfflineService :
  DownloadService(NOTIFICATION_ID, UPDATE_INTERVAL_MS, CHANNEL_ID, R.string.holy_channel_downloads, 0) {

  private val notifications by lazy { DownloadNotificationHelper(this, CHANNEL_ID) }

  override fun getDownloadManager(): DownloadManager = Engine.get(this).offline.manager

  /** Unfinished downloads continue at the next start of the app. */
  override fun getScheduler(): Scheduler? = null

  override fun getForegroundNotification(
    downloads: List<Download>,
    notMetRequirements: Int,
  ): Notification = notifications.buildProgressNotification(
    this,
    R.drawable.holy_download,
    openAppIntent(),
    null,
    downloads,
    notMetRequirements,
  )

  private companion object {
    const val NOTIFICATION_ID = 7001
    const val UPDATE_INTERVAL_MS = 1500L
    const val CHANNEL_ID = "downloads"
  }
}
