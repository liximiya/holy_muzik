package io.github.liximiya.holyplayer

import android.app.Activity
import android.content.ContentUris
import android.content.Context
import android.content.IntentSender
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.MediaStore.Audio.Media
import androidx.annotation.RequiresApi
import expo.modules.kotlin.Promise
import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject

/** Songs that are already on the phone, as the system knows them. */
internal object DeviceMusic {
  const val REQUEST = 7203
  private const val PREFIX = "local:"
  private const val SHORTEST_MS = 30_000
  private const val MOST = 2000

  private val covers = Uri.parse("content://media/external/audio/albumart")

  /** The address of a file by the id of its track, or null if the track is not from the phone. */
  fun uriOf(trackId: String): Uri? {
    val number = trackId.takeIf { it.startsWith(PREFIX) }?.removePrefix(PREFIX)?.toLongOrNull() ?: return null
    return ContentUris.withAppendedId(Media.EXTERNAL_CONTENT_URI, number)
  }

  /** The name of the only file of a song that has come from the phone to another device. */
  private const val FILE = "file"

  fun isReceived(cacheKey: String) = cacheKey.startsWith("$PREFIX@") && cacheKey.endsWith("/$FILE")

  /** A file of the phone as if it had been downloaded: so another device keeps it. */
  fun pack(context: Context, song: JSONObject): Offline.Packed? {
    val uri = uriOf(song.getString("own")) ?: return null
    val files = context.contentResolver
    val size = files.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: return null
    if (size <= 0) return null
    val trackId = song.getString("id")
    val key = "$trackId/$FILE"
    val stream = ResolvedStream("holy://received", false, files.getType(uri), emptyMap(), 0, key, 1f)
    val part = JSONObject().put("key", key).put("length", size).put("at", JSONArray().put(JSONArray(listOf(0L, size))))
    val info = JSONObject()
      .put("track", trackId)
      .put("about", song.toString())
      .put("stream", JSONObject(stream.toJson()))
      .put("parts", JSONArray().put(part))
      .put("cover", 0L)
      .put("size", size)
    return Offline.Packed(info, listOf({ files.openInputStream(uri) ?: throw IOException("The file is gone") }))
  }

  /** JSON of an array of songs, newest first. Needs the permission to read audio files. */
  fun list(context: Context): String {
    val songs = JSONArray()
    val fields = arrayOf(
      Media._ID, Media.TITLE, Media.ARTIST, Media.ALBUM, Media.ALBUM_ID, Media.DURATION, Media.DATE_ADDED,
      Media.DISPLAY_NAME,
    )
    context.contentResolver.query(
      Media.EXTERNAL_CONTENT_URI,
      fields,
      "${Media.IS_MUSIC} != 0 AND ${Media.DURATION} >= $SHORTEST_MS",
      null,
      "${Media.DATE_ADDED} DESC",
    )?.use { row ->
      while (row.moveToNext()) {
        songs.put(
          JSONObject()
            .put("id", row.getLong(0).toString())
            .put("title", row.getString(1))
            .put("artist", row.getString(2).known())
            .put("album", row.getString(3).known())
            .put("cover", ContentUris.withAppendedId(covers, row.getLong(4)).toString())
            .put("durationMs", row.getLong(5))
            .put("addedAt", row.getLong(6) * 1000)
            .put("file", row.getString(7)),
        )
      }
    }
    return songs.toString()
  }

  /** The system writes "<unknown>" where the file says nothing. */
  private fun String?.known(): String? = takeUnless { it.isNullOrBlank() || it == "<unknown>" }

  // region Deleting

  private class Deletion(val songs: List<Uri>, val promise: Promise) {
    /** The first of those the user has not been asked about yet. */
    var next = 0
  }

  @Volatile
  private var deletion: Deletion? = null

  /**
   * Deletes the files themselves and answers with the ids of those that are gone. Since Android 11 the
   * system asks the user before that; on older versions the app has already done so.
   */
  fun delete(activity: Activity, ids: List<Long>, promise: Promise) {
    val songs = ids.map { ContentUris.withAppendedId(Media.EXTERNAL_CONTENT_URI, it) }
    val task = Deletion(songs, promise)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) return askAboutMany(activity, task)
    songs.forEach { deleteFile(activity, it) }
    finish(activity, task)
  }

  /** The user has answered the question of the system. */
  fun answered(activity: Activity, resultCode: Int) {
    val task = deletion ?: return
    deletion = null
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    try {
      task.next += MOST
      val isMore = resultCode == Activity.RESULT_OK && task.next < task.songs.size
      if (isMore) askAboutMany(activity, task) else finish(activity, task)
    } catch (error: Exception) {
      task.promise.reject("not-deleted", error.message, error)
    }
  }

  /** The system lets an app ask about no more than [MOST] files at once. */
  @RequiresApi(Build.VERSION_CODES.R)
  private fun askAboutMany(activity: Activity, task: Deletion) {
    val songs = task.songs.drop(task.next).take(MOST)
    deletion = task
    activity.ask(MediaStore.createDeleteRequest(activity.contentResolver, songs).intentSender)
  }

  /** The system would only forget the song. Android 10 can delete the file too, even from a memory card. */
  private fun deleteFile(context: Context, song: Uri) {
    val path = context.contentResolver.query(song, arrayOf(Media.DATA), null, null, null)
      ?.use { if (it.moveToFirst()) it.getString(0) else null } ?: return
    val file = File(path)
    val isGone = file.delete() || !file.exists()
    if (isGone || Build.VERSION.SDK_INT == Build.VERSION_CODES.Q) context.contentResolver.delete(song, null, null)
  }

  private fun finish(context: Context, task: Deletion) {
    val left = HashSet<String>()
    context.contentResolver.query(Media.EXTERNAL_CONTENT_URI, arrayOf(Media._ID), null, null, null)?.use {
      while (it.moveToNext()) left += it.getString(0)
    }
    task.promise.resolve(task.songs.mapNotNull(Uri::getLastPathSegment).filterNot(left::contains))
  }

  private fun Activity.ask(question: IntentSender) = runOnUiThread {
    harmless("asking about a file") { startIntentSenderForResult(question, REQUEST, null, 0, 0, 0) }
  }

  // endregion
}
