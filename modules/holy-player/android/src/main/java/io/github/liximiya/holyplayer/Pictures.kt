package io.github.liximiya.holyplayer

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Rect
import android.media.ExifInterface
import android.graphics.Matrix
import android.net.Uri
import android.util.Base64
import android.os.Build
import android.provider.MediaStore
import androidx.core.graphics.scale
import expo.modules.kotlin.Promise
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.UUID

/** Pictures of the user as covers of their playlists. No permission is needed: Android itself asks which one. */
internal object Pictures {
  const val REQUEST = 7201
  private const val LARGEST = 1800
  private const val COVER = 1000

  private var waiting: Promise? = null

  fun pick(activity: Activity, promise: Promise) {
    waiting?.resolve(null)
    waiting = promise
    val gallery = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
    } else {
      Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE)
    }
    try {
      activity.startActivityForResult(gallery, REQUEST)
    } catch (_: android.content.ActivityNotFoundException) {
      waiting = null
      promise.reject("no-gallery", "Nothing on this device can show pictures", null)
    }
  }

  /** Answers with the address of a copy that stands upright and is not too large, or with null. */
  fun picked(context: Context, resultCode: Int, data: Intent?, work: (() -> Unit) -> Unit) {
    val promise = waiting ?: return
    waiting = null
    val address = data?.data
    if (resultCode != Activity.RESULT_OK || address == null) return promise.resolve(null)
    work {
      try {
        val picture = read(context, address)
        val copy = File(context.cacheDir, "picked.jpg")
        copy.outputStream().use { picture.compress(Bitmap.CompressFormat.JPEG, 94, it) }
        promise.resolve(
          mapOf(
            // A new name each time, or the last picture would be shown from memory.
            "uri" to "${Uri.fromFile(copy)}?${System.currentTimeMillis()}",
            "width" to picture.width,
            "height" to picture.height,
          ),
        )
      } catch (error: Exception) {
        promise.reject("bad-picture", error.message, error)
      } catch (error: OutOfMemoryError) {
        promise.reject("bad-picture", error.message, error)
      }
    }
  }

  private fun read(context: Context, address: Uri): Bitmap {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      return ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, address)) { decoder, info, _ ->
        val large = maxOf(info.size.width, info.size.height)
        if (large > LARGEST) {
          val part = LARGEST / large.toFloat()
          decoder.setTargetSize(
            maxOf(1, (info.size.width * part).toInt()), maxOf(1, (info.size.height * part).toInt()),
          )
        }
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      }
    }
    val bytes = context.contentResolver.openInputStream(address)?.use { it.readBytes() }
      ?: throw IOException("No such picture")
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    options.inJustDecodeBounds = false
    options.inSampleSize = Integer.highestOneBit(maxOf(1, maxOf(options.outWidth, options.outHeight) / LARGEST))
    val picture = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: throw IOException("Not a picture")
    val degrees = when (ExifInterface(bytes.inputStream()).getAttributeInt(ExifInterface.TAG_ORIENTATION, 0)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90f
      ExifInterface.ORIENTATION_ROTATE_180 -> 180f
      ExifInterface.ORIENTATION_ROTATE_270 -> 270f
      else -> return picture
    }
    return Bitmap.createBitmap(
      picture, 0, 0, picture.width, picture.height, Matrix().apply { setRotate(degrees) }, true,
    )
  }

  /** Cuts a square out of a picked picture and keeps it. Lengths are in points of that picture. */
  fun crop(context: Context, uri: String, left: Int, top: Int, side: Int): String {
    val path = Uri.parse(uri).path ?: throw IOException("No such picture")
    val picture = BitmapFactory.decodeFile(path) ?: throw IOException("Not a picture")
    val place = Rect(left, top, left + side, top + side)
    if (!place.intersect(0, 0, picture.width, picture.height)) throw IOException("Outside of the picture")
    val square = minOf(place.width(), place.height())
    var cover = Bitmap.createBitmap(picture, place.left, place.top, square, square)
    if (square > COVER) cover = cover.scale(COVER, COVER)
    val folder = folders(context).first().apply { mkdirs() }
    val file = File(folder, "${UUID.randomUUID()}.jpg")
    file.outputStream().use { cover.compress(Bitmap.CompressFormat.JPEG, 90, it) }
    return Uri.fromFile(file).toString()
  }

  /** Pictures of playlists and of files go from one device to another as text. */
  fun read(context: Context, uri: String): String? {
    if (uri.startsWith("content://")) return harmlessCover(context, Uri.parse(uri))
    val file = File(Uri.parse(uri).path ?: return null)
    val isOurs = folders(context).any { it.canonicalFile == file.parentFile?.canonicalFile }
    return if (isOurs && file.exists()) Base64.encodeToString(file.readBytes(), Base64.NO_WRAP) else null
  }

  /** The cover inside a song. Many have none. */
  private fun harmlessCover(context: Context, uri: Uri): String? = try {
    val picture = read(context, uri)
    val large = maxOf(picture.width, picture.height)
    val cover = if (large <= COVER) picture else picture.scale(picture.width * COVER / large, picture.height * COVER / large)
    val bytes = ByteArrayOutputStream().also { cover.compress(Bitmap.CompressFormat.JPEG, 90, it) }.toByteArray()
    Base64.encodeToString(bytes, Base64.NO_WRAP)
  } catch (_: Exception) {
    null
  }

  fun keep(context: Context, picture: String): String {
    val folder = folders(context).first().apply { mkdirs() }
    val file = File(folder, "${UUID.randomUUID()}.jpg")
    file.writeBytes(Base64.decode(picture, Base64.DEFAULT))
    return Uri.fromFile(file).toString()
  }

  /** Only what has been made here is ever deleted. */
  fun forget(context: Context, uri: String) {
    val file = File(Uri.parse(uri).path ?: return)
    if (folders(context).any { it.canonicalFile == file.parentFile?.canonicalFile }) file.delete()
  }

  /** Earlier versions kept them in the second one, together with the covers of downloaded songs. */
  private fun folders(context: Context) = listOf("pictures", "covers").map { File(context.filesDir, it) }
}
