package io.github.liximiya.holyplayer

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactApplication
import java.io.IOException
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import org.json.JSONObject

/** Where the audio of a track is and how to read it. Found by the providers in JavaScript. */
internal class ResolvedStream(
  val url: String,
  val isHls: Boolean,
  val mimeType: String?,
  val headers: Map<String, String>,
  /** 0 when unknown. */
  val contentLength: Long,
  /** Names the bytes, not the address: addresses expire within hours, cached bytes do not. */
  val cacheKey: String,
  /** Volume levelling: 1 = as is. */
  val gain: Float,
) {
  fun pieceKey(path: String?): String =
    if (isHls) "$cacheKey/${UUID.nameUUIDFromBytes(path.orEmpty().toByteArray())}" else cacheKey

  fun toJson(): String = JSONObject()
    .put("url", url)
    .put("isHls", isHls)
    .put("mimeType", mimeType)
    .put("cacheKey", cacheKey)
    .put("gain", gain.toDouble())
    .toString()

  companion object {
    /** "track/service/format" is the name of a whole file. The pieces of a song have one more part. */
    fun isPiece(key: String): Boolean = key.count { it == '/' } > 2

    fun fromJson(text: String): ResolvedStream = JSONObject(text).let { json ->
      ResolvedStream(
        url = json.getString("url"),
        isHls = json.getBoolean("isHls"),
        mimeType = json.text("mimeType"),
        headers = emptyMap(),
        contentLength = 0,
        cacheKey = json.getString("cacheKey"),
        gain = json.optDouble("gain", 1.0).toFloat(),
      )
    }
  }
}

/** JavaScript could not find audio for [trackId]. [code] is `ProviderErrorCode` from `types.ts`. */
internal class ResolveException(val trackId: String, val code: String, message: String) : IOException(message)

/**
 * Asks JavaScript for the audio of a track. The providers live there, so that adding
 * a music service never requires touching native code.
 */
internal object StreamResolver {
  private class Request(
    val event: Map<String, Any?>,
    val trackId: String,
    val onResult: (Result<ResolvedStream>) -> Unit,
    /** Comes when nobody has answered for too long. */
    val giveUp: Runnable,
  ) {
    var isSent = false
  }

  /** Several services may be asked one after another, each with its own shorter timeout. */
  private const val TIMEOUT_MS = 45_000L

  private val main = Handler(Looper.getMainLooper())
  private val requests = LinkedHashMap<Int, Request>()
  private val failed = HashSet<String>()
  private var lastId = 0
  private var sink: ((Map<String, Any?>) -> Unit)? = null

  /** [track] is the JSON the track was queued with; it returns to JavaScript as is. */
  fun request(
    context: Context,
    trackId: String,
    track: String,
    purpose: String,
    onResult: (Result<ResolvedStream>) -> Unit,
  ): Int {
    val id: Int
    val giveUp: Runnable
    synchronized(this) {
      id = ++lastId
      giveUp = Runnable { reject(id, "network", "No answer from the app") }
      val event = mapOf(
        "requestId" to id,
        "track" to track,
        "purpose" to purpose,
        "retry" to failed.remove(trackId),
        "isMetered" to context.isMetered(),
      )
      requests[id] = Request(event, trackId, onResult, giveUp)
    }
    main.postDelayed(giveUp, TIMEOUT_MS)
    if (sink == null) wakeJavaScript(context) else flush()
    return id
  }

  /** Same as [request], but waits. Never call it on the main thread. */
  fun await(context: Context, trackId: String, track: String, purpose: String): ResolvedStream {
    val answer = CompletableFuture<ResolvedStream>()
    val id = request(context, trackId, track, purpose) { result ->
      result.fold(answer::complete, answer::completeExceptionally)
    }
    try {
      return answer.get()
    } catch (error: ExecutionException) {
      throw error.cause ?: error
    } finally {
      cancel(id)
    }
  }

  fun resolve(id: Int, stream: ResolvedStream) = finish(id) { Result.success(stream) }

  fun reject(id: Int, code: String, message: String) =
    finish(id) { Result.failure(ResolveException(it.trackId, code, message)) }

  fun cancel(id: Int) {
    val request = synchronized(this) { requests.remove(id) } ?: return
    main.removeCallbacks(request.giveUp)
  }

  /** The last stream of this track did not play: the next request must return another one. */
  fun markFailed(trackId: String) {
    synchronized(this) { failed += trackId }
  }

  fun hasFailed(trackId: String): Boolean = synchronized(this) { trackId in failed }

  fun attach(listener: (Map<String, Any?>) -> Unit) {
    synchronized(this) { sink = listener }
    flush()
  }

  fun detach() {
    synchronized(this) { sink = null }
  }

  private fun flush() {
    val listener: (Map<String, Any?>) -> Unit
    val events: List<Map<String, Any?>>
    synchronized(this) {
      listener = sink ?: return
      events = requests.values.filterNot { it.isSent }.onEach { it.isSent = true }.map { it.event }
    }
    events.forEach(listener)
  }

  private fun finish(id: Int, result: (Request) -> Result<ResolvedStream>) {
    val request = synchronized(this) { requests.remove(id) } ?: return
    main.removeCallbacks(request.giveUp)
    request.onResult(result(request))
  }

  /**
   * Playback can be started from headphones, and a download continued by the system,
   * while no screen is open. Load the JavaScript part without showing anything.
   */
  fun wakeJavaScript(context: Context) {
    main.post {
      val host = (context.applicationContext as? ReactApplication)?.reactHost
      if (host != null && host.currentReactContext == null) host.start()
    }
  }
}
