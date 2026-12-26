package io.github.liximiya.holyplayer

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import okhttp3.Request

/**
 * A new version of the app from the page of its releases. The file is taken only if it is exactly
 * what has been published and is signed with the same key as the app that is running; the last word
 * belongs to the user in the window of Android itself.
 */
internal object Updates {
  @Volatile private var isCancelled = false

  /** 0…1 while a file is on its way. */
  fun interface Progress {
    fun report(part: Double)
  }

  fun mayInstall(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

  /** The switch "Install unknown apps" for this app. */
  fun askPermission(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val page = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
    context.startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  fun cancel() {
    isCancelled = true
  }

  /** Downloads and checks. Blocks. */
  fun download(context: Context, url: String, sha256: String?, progress: Progress): String {
    isCancelled = false
    val folder = File(context.cacheDir, "update").apply { mkdirs() }
    val file = File(folder, "holy.apk")
    if (sha256 != null && file.exists() && hash(file) == sha256) return file.path
    folder.listFiles()?.forEach(File::delete)
    val part = File(folder, "holy.part")
    val digest = MessageDigest.getInstance("SHA-256")
    NativeHttp.client.newCall(Request.Builder().url(url).build()).execute().use { response ->
      if (!response.isSuccessful) throw IOException("HTTP ${response.code}")
      val body = response.body ?: throw IOException("Empty response")
      val total = body.contentLength()
      var done = 0L
      var shown = -1L
      part.outputStream().use { output ->
        val buffer = ByteArray(64 * 1024)
        val input = body.byteStream()
        while (true) {
          if (isCancelled) throw IOException("Cancelled")
          val count = input.read(buffer)
          if (count < 0) break
          output.write(buffer, 0, count)
          digest.update(buffer, 0, count)
          done += count
          val percent = if (total > 0) done * 100 / total else 0
          if (percent != shown) {
            shown = percent
            progress.report(percent / 100.0)
          }
        }
      }
      if (total > 0 && done != total) throw IOException("The file is not whole")
    }
    if (sha256 != null && digest.digest().hex() != sha256) {
      part.delete()
      throw IOException("The file is not the one that was published")
    }
    if (!isOurs(context, part)) {
      part.delete()
      throw IOException("The file is signed by somebody else")
    }
    if (!part.renameTo(file)) throw IOException("No room for the file")
    return file.path
  }

  /** Android checks the signature too, but only after the user has agreed. */
  private fun isOurs(context: Context, file: File): Boolean {
    val packages = context.packageManager
    val candidate = packages.getPackageArchiveInfo(file.path, SIGNATURES) ?: return false
    if (candidate.packageName != context.packageName) return false
    val ours = signers(packages.getPackageInfo(context.packageName, SIGNATURES))
    return ours.isNotEmpty() && ours == signers(candidate)
  }

  @Suppress("DEPRECATION")
  private val SIGNATURES =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) PackageManager.GET_SIGNING_CERTIFICATES
    else PackageManager.GET_SIGNATURES

  @Suppress("DEPRECATION")
  private fun signers(info: PackageInfo): Set<String> {
    val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.signingInfo?.apkContentsSigners
    } else {
      info.signatures
    }
    return signatures.orEmpty().map { MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).hex() }.toSet()
  }

  /** Hands the file over to Android, which asks the user once more. Blocks. */
  fun install(context: Context, path: String) {
    val file = File(path)
    val installer = context.packageManager.packageInstaller
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(context.packageName)
      setSize(file.length())
      // The user has just agreed in the app itself. If Android wants to ask once more, it will.
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
      }
    }
    val id = installer.createSession(params)
    installer.openSession(id).use { session ->
      session.openWrite("holy", 0, file.length()).use { output ->
        file.inputStream().use { it.copyTo(output) }
        session.fsync(output)
      }
      val answer = PendingIntent.getBroadcast(
        context, id, Intent(context, UpdateAnswer::class.java).setPackage(context.packageName),
        PendingIntent.FLAG_UPDATE_CURRENT or
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0,
      )
      session.commit(answer.intentSender)
    }
  }

  private fun hash(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        val count = input.read(buffer)
        if (count < 0) break
        digest.update(buffer, 0, count)
      }
    }
    return digest.digest().hex()
  }

  private fun ByteArray.hex() = joinToString("") { "%02x".format(it) }
}

/** Android answers here that it wants to ask the user, and later that the new version is in its place. */
class UpdateAnswer : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
      harmless("telling about the update") { tell(context) }
      return
    }
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    if (status != PackageInstaller.STATUS_PENDING_USER_ACTION) return
    @Suppress("DEPRECATION")
    val window = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
    harmless("asking to install") { context.startActivity(window.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
  }

  /** An app is closed while it is being replaced and may not open itself again: this brings the user back. */
  private fun tell(context: Context) {
    File(context.cacheDir, "update").deleteRecursively()
    val version = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: return
    val manager = NotificationManagerCompat.from(context)
    manager.createNotificationChannel(
      NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_DEFAULT)
        .setName(context.getString(R.string.holy_channel_updates))
        .build(),
    )
    val note = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.holy_note)
      .setContentTitle(context.getString(R.string.holy_updated, version))
      .setContentText(context.getString(R.string.holy_updated_open))
      .setContentIntent(context.openAppIntent())
      .setAutoCancel(true)
      .build()
    @Suppress("MissingPermission")
    if (manager.areNotificationsEnabled()) manager.notify(NOTE, note)
  }

  private companion object {
    const val CHANNEL = "updates"
    const val NOTE = 7101
  }
}
