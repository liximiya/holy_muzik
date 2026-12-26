package io.github.liximiya.holyplayer

import android.content.ContentUris
import android.content.Context
import android.net.Uri
import android.provider.MediaStore.Audio.Media
import org.json.JSONArray
import org.json.JSONObject

/** Songs that are already on the phone, as the system knows them. */
internal object DeviceMusic {
  private const val PREFIX = "local:"
  private const val SHORTEST_MS = 30_000

  private val covers = Uri.parse("content://media/external/audio/albumart")

  /** The address of a file by the id of its track, or null if the track is not from the phone. */
  fun uriOf(trackId: String): Uri? {
    val number = trackId.takeIf { it.startsWith(PREFIX) }?.removePrefix(PREFIX)?.toLongOrNull() ?: return null
    return ContentUris.withAppendedId(Media.EXTERNAL_CONTENT_URI, number)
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
}
