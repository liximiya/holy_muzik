package io.github.liximiya.holyplayer

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import expo.modules.kotlin.Promise
import java.io.BufferedInputStream
import java.io.IOException
import java.io.InputStream
import java.util.zip.ZipInputStream

/** Files with lists of songs, among them the archives services give to whoever asks for their own data. */
internal object Documents {
  const val REQUEST = 7202

  /** Longer texts are not lists of songs, and a phone has no room for them. */
  private const val LONGEST = 48 * 1024 * 1024

  private var waiting: Promise? = null
  private var wanted = Regex("")

  /** `names` says which files inside an archive are needed. */
  fun pick(activity: Activity, names: String, promise: Promise) {
    waiting?.resolve(null)
    waiting = promise
    wanted = Regex(names, RegexOption.IGNORE_CASE)
    val files = Intent(Intent.ACTION_OPEN_DOCUMENT)
      .setType("*/*")
      .addCategory(Intent.CATEGORY_OPENABLE)
      .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
    try {
      activity.startActivityForResult(files, REQUEST)
    } catch (_: ActivityNotFoundException) {
      waiting = null
      promise.reject("no-files", "Nothing on this device can show files", null)
    }
  }

  /** Answers with names and texts, or with null if nothing has been chosen. */
  fun picked(context: Context, resultCode: Int, data: Intent?, work: (() -> Unit) -> Unit) {
    val promise = waiting ?: return
    waiting = null
    val many = data?.clipData
    val addresses = if (many != null) List(many.itemCount) { many.getItemAt(it).uri } else listOfNotNull(data?.data)
    if (resultCode != Activity.RESULT_OK || addresses.isEmpty()) return promise.resolve(null)
    work {
      try {
        promise.resolve(addresses.flatMap { read(context, it) })
      } catch (error: Exception) {
        promise.reject("bad-file", error.message, error)
      } catch (error: OutOfMemoryError) {
        promise.reject("bad-file", error.message, error)
      }
    }
  }

  private fun read(context: Context, address: Uri): List<Map<String, String>> {
    val name = context.contentResolver.query(address, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
      ?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "list"
    val stream = context.contentResolver.openInputStream(address) ?: throw IOException("No such file")
    BufferedInputStream(stream).use { file ->
      file.mark(4)
      val isArchive = file.read() == 'P'.code && file.read() == 'K'.code
      file.reset()
      if (!isArchive) return listOf(mapOf("name" to name, "text" to text(file)))
      val archive = ZipInputStream(file)
      return generateSequence { archive.nextEntry }
        .filter { !it.isDirectory && wanted.containsMatchIn(it.name.substringAfterLast('/')) }
        .map { mapOf("name" to it.name.substringAfterLast('/'), "text" to text(archive)) }
        .toList()
    }
  }

  private fun text(stream: InputStream): String {
    val bytes = java.io.ByteArrayOutputStream()
    val part = ByteArray(64 * 1024)
    while (true) {
      val count = stream.read(part)
      if (count < 0) break
      bytes.write(part, 0, count)
      if (bytes.size() > LONGEST) throw IOException("The file is too large")
    }
    return bytes.toString("UTF-8")
  }
}
