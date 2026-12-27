package io.github.liximiya.holyplayer

import android.content.Context

/**
 * Hearts pressed outside of the app: in the notification and in the widgets. The list of likes lives in
 * JavaScript, which may be asleep. Then it is woken, and the likes wait for it on the disk: the system
 * may stop the app before it has got up.
 */
internal object Likes {
  private var sink: ((trackId: String, isLiked: Boolean) -> Unit)? = null

  private val Context.waiting get() = getSharedPreferences("holy_likes", Context.MODE_PRIVATE)

  fun send(context: Context, trackId: String, isLiked: Boolean) {
    context.waiting.edit().putBoolean(trackId, isLiked).apply()
    if (sink == null) StreamResolver.wakeJavaScript(context) else flush(context)
  }

  fun attach(context: Context, listener: (trackId: String, isLiked: Boolean) -> Unit) {
    sink = listener
    flush(context)
  }

  fun detach() {
    sink = null
  }

  @Synchronized
  private fun flush(context: Context) {
    val listener = sink ?: return
    val likes = context.waiting.all
    if (likes.isEmpty()) return
    context.waiting.edit().clear().apply()
    for ((trackId, isLiked) in likes) listener(trackId, isLiked == true)
  }
}
