package io.github.liximiya.holyplayer

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.MessageDigest
import okhttp3.Request

/**
 * A new version of the app from the page of its releases. The file is taken only if it is exactly
 * what has been published and is signed with the same key as the app that is running; the last word
 * belongs to the user in the window of Android itself.
 */
internal object Updates {
  /** So many times in a row without a single new byte. */
  private const val TRIES = 3

  @Volatile private var isCancelled = false

  /** Waits for the last word of Android, a `PackageInstaller.STATUS_…`. */
  @Volatile private var onEnd: ((Int) -> Unit)? = null

  /** 0…1 while a file is on its way. */
  fun interface Progress {
    fun report(part: Double)
  }

  fun mayInstall(context: Context): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

  /**
   * Whether Android lets the app be replaced without a question: from version 12, and only if it was
   * this very app that has installed the present one.
   */
  fun isQuiet(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !mayInstall(context)) return false
    val packages = context.packageManager
    val source = packages.getInstallSourceInfo(context.packageName)
    return source.installingPackageName == context.packageName
  }

  /** It has been replaced while nobody was looking: nobody has to be called back to it. */
  fun setQuiet(context: Context, isQuiet: Boolean) {
    val note = File(File(context.cacheDir, "update").apply { mkdirs() }, QUIET)
    if (isQuiet) note.createNewFile() else note.delete()
  }

  fun wasQuiet(context: Context) = File(File(context.cacheDir, "update"), QUIET).exists()

  private const val QUIET = "quiet"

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
    load(url, part, progress)
    if (sha256 != null && hash(part) != sha256) {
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

  /** After a break in the connection it goes on from the same place. */
  private fun load(url: String, part: File, progress: Progress) {
    var tries = 0
    while (true) {
      val before = part.length()
      try {
        return loadRest(url, part, progress)
      } catch (error: IOException) {
        tries = if (part.length() > before) 1 else tries + 1
        if (isCancelled || part.length() == 0L || tries > TRIES) throw error
        Thread.sleep(tries * 2000L)
      }
    }
  }

  private fun loadRest(url: String, part: File, progress: Progress) {
    val request = Request.Builder().url(url).header("Range", "bytes=${part.length()}-").build()
    NativeHttp.client.newCall(request).execute().use { response ->
      if (!response.isSuccessful) throw IOException("HTTP ${response.code}")
      val body = response.body ?: throw IOException("Empty response")
      // Not every server knows how to go on: then all of it comes again.
      val isRest = response.code == 206
      var done = if (isRest) part.length() else 0L
      val total = body.contentLength().let { if (it > 0) done + it else 0 }
      var shown = -1L
      FileOutputStream(part, isRest).use { output ->
        val buffer = ByteArray(64 * 1024)
        val input = body.byteStream()
        while (true) {
          if (isCancelled) throw IOException("Cancelled")
          val count = input.read(buffer)
          if (count < 0) break
          output.write(buffer, 0, count)
          done += count
          val percent = if (total > 0) done * 100 / total else 0
          if (percent != shown) {
            shown = percent
            progress.report(percent / 100.0)
          }
        }
      }
    }
  }

  /** Android checks the signature too, but only after the user has agreed. */
  private fun isOurs(context: Context, file: File): Boolean {
    val packages = context.packageManager
    val candidate = packages.getPackageArchiveInfo(file.path, SIGNATURES) ?: return false
    if (candidate.packageName != context.packageName) return false
    val ours = signers(packages.getPackageInfo(context.packageName, SIGNATURES))
    return ours.isNotEmpty() && ours == signers(candidate)
  }

  /** Android 9 and 10 read the signature of a file only if they are asked in the old way as well. */
  @Suppress("DEPRECATION")
  private val SIGNATURES =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      PackageManager.GET_SIGNING_CERTIFICATES or PackageManager.GET_SIGNATURES
    } else {
      PackageManager.GET_SIGNATURES
    }

  @Suppress("DEPRECATION")
  private fun signers(info: PackageInfo): Set<String> {
    val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.signingInfo?.apkContentsSigners
    } else {
      info.signatures
    }
    return signatures.orEmpty().map { MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).hex() }.toSet()
  }

  /** Hands the file over to Android, which asks the user once more and tells how it has ended. Blocks. */
  fun install(context: Context, path: String, onEnd: (Int) -> Unit) {
    this.onEnd = onEnd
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

  fun end(status: Int) {
    onEnd?.invoke(status)
    onEnd = null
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
    if (status != PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Updates.end(status)
      return
    }
    @Suppress("DEPRECATION")
    val window = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
    harmless("asking to install") { context.startActivity(window.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
  }

  /** An app is closed while it is being replaced: this brings back whoever has asked it for the new version. */
  private fun tell(context: Context) {
    val update = File(context.cacheDir, "update")
    if (!update.exists()) return
    val wasQuiet = Updates.wasQuiet(context)
    update.deleteRecursively()
    if (wasQuiet) return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.let(context::startActivity)
      return
    }
    // Later versions of Android do not let an app open itself.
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

  companion object {
    private const val CHANNEL = "updates"
    private const val NOTE = 7101

    /** The app is open: nobody has to be called back to it. */
    fun takeBack(context: Context) = NotificationManagerCompat.from(context).cancel(NOTE)
  }
}
