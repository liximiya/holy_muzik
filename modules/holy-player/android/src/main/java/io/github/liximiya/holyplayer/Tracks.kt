@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import org.json.JSONArray
import org.json.JSONObject

/** Unlike `optString`, understands `null` and treats an empty string as missing. */
internal fun JSONObject.text(name: String): String? =
  if (isNull(name)) null else getString(name).ifEmpty { null }

internal fun parseTracks(json: String): List<MediaItem> {
  val array = JSONArray(json)
  return List(array.length()) { array.getJSONObject(it).toMediaItem() }
}

private fun JSONObject.toMediaItem(): MediaItem {
  val id = getString("id")
  return MediaItem.Builder()
    .setMediaId(id)
    // Not a real address: that one is found when the track is about to play.
    .setUri(Uri.fromParts("holy", id, null))
    .setTag(toString())
    .setMediaMetadata(
      MediaMetadata.Builder()
        .setTitle(text("title"))
        .setArtist(text("artist"))
        .setAlbumTitle(text("album"))
        .setArtworkUri(text("cover")?.let(Uri::parse))
        .setDurationMs(optLong("durationMs").takeIf { it > 0 })
        .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
        .setIsPlayable(true)
        .setIsBrowsable(false)
        .build(),
    )
    .build()
}

internal fun MediaItem.withCover(url: String): MediaItem = JSONObject(trackJson).put("cover", url).toMediaItem()

/** The JSON this item was made from. */
internal val MediaItem.trackJson: String
  get() = localConfiguration?.tag as? String ?: "{}"

internal val Context.connectivity: ConnectivityManager
  get() = getSystemService(ConnectivityManager::class.java)

internal fun Context.isMetered(): Boolean = connectivity.isActiveNetworkMetered

internal fun Context.isOnline(): Boolean = connectivity.activeNetwork != null

/** Android itself has reached the internet through the network it is connected to. */
internal fun Context.hasInternet(): Boolean =
  connectivity.getNetworkCapabilities(connectivity.activeNetwork)
    ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
