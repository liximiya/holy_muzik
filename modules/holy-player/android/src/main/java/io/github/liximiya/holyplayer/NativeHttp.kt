package io.github.liximiya.holyplayer

import expo.modules.kotlin.Promise
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.IOException
import java.net.Inet4Address
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.Callback
import okhttp3.ConnectionPool
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response

internal class HttpInit : Record {
  @Field val method: String = "GET"
  @Field val headers: Map<String, String> = emptyMap()
  @Field val body: String? = null
  @Field val timeoutMs: Int = 12_000
}

/**
 * HTTP for the providers and the player. Compared with `fetch`:
 *  - timeouts work with the screen off, when React Native pauses JavaScript timers;
 *  - API and audio share connections, so a track starts without a new TLS handshake;
 *  - IPv4 goes first. A half-broken IPv6 (common on home routers and mobile networks)
 *    costs seconds per connection, and YouTube binds audio links to the address that
 *    asked for them, so both requests must leave from the same one.
 */
internal object NativeHttp {
  private val ipv4First = object : Dns {
    override fun lookup(hostname: String) = Dns.SYSTEM.lookup(hostname).sortedBy { it !is Inet4Address }
  }

  val client: OkHttpClient by lazy {
    OkHttpClient.Builder()
      .dns(ipv4First)
      .connectTimeout(8, TimeUnit.SECONDS)
      .readTimeout(15, TimeUnit.SECONDS)
      .connectionPool(ConnectionPool(6, 2, TimeUnit.MINUTES))
      .build()
  }

  private val calls = ConcurrentHashMap<Int, Call>()

  fun request(id: Int, url: String, init: HttpInit, promise: Promise) {
    val request = try {
      Request.Builder()
        .url(url)
        .apply { init.headers.forEach { (name, value) -> header(name, value) } }
        // Bytes, not a string: OkHttp would append "; charset=utf-8" to the content type.
        .method(init.method, init.body?.toByteArray()?.toRequestBody())
        .build()
    } catch (error: IllegalArgumentException) {
      return promise.reject("ERR_HTTP", error.message, error)
    }
    val call = client.newCall(request)
    call.timeout().timeout(init.timeoutMs.toLong(), TimeUnit.MILLISECONDS)
    calls[id] = call
    call.enqueue(object : Callback {
      override fun onFailure(call: Call, e: IOException) {
        calls.remove(id)
        promise.reject("ERR_HTTP", e.message ?: "Connection failed", e)
      }

      override fun onResponse(call: Call, response: Response) {
        try {
          val body = response.use { it.body?.string().orEmpty() }
          promise.resolve(
            mapOf("status" to response.code, "url" to response.request.url.toString(), "body" to body),
          )
        } catch (error: IOException) {
          promise.reject("ERR_HTTP", error.message ?: "Connection lost", error)
        } finally {
          calls.remove(id)
        }
      }
    })
  }

  fun cancel(id: Int) {
    calls.remove(id)?.cancel()
  }

  /** Small files such as covers. Blocks. */
  fun bytes(url: String): ByteArray {
    client.newCall(Request.Builder().url(url).build()).execute().use { response ->
      if (!response.isSuccessful) throw IOException("HTTP ${response.code}")
      return response.body?.bytes() ?: throw IOException("Empty response")
    }
  }
}
