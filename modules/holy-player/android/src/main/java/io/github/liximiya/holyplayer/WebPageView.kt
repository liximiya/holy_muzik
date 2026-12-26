package io.github.liximiya.holyplayer

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/**
 * A page of the web inside the app, for what a service shows only to the user themselves. The app
 * reads with [run] what the page shows. The page knows nothing about the app and cannot call it.
 */
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor")
internal class WebPageView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onFailure by EventDispatcher<Map<String, Any?>>()

  /** The page has asked for a site that is not among [hosts]. */
  private val onBlocked by EventDispatcher<Map<String, Any?>>()

  var url = ""

  /** What the page is told about the browser. If empty, the truth. */
  var userAgent = ""

  /** Nothing but these sites is opened, however the page asks for it. */
  var hosts: List<String> = emptyList()

  private var web: WebView? = null
  private var opened = ""

  override val shouldUseAndroidLayout = true

  /** Called after JavaScript has changed something. */
  fun update() {
    if (url.isEmpty() || url == opened) return
    val page = web ?: create() ?: return
    opened = url
    page.settings.userAgentString = userAgent.ifEmpty { null }
    page.loadUrl(url)
  }

  private fun create(): WebView? {
    // Televisions and phones without Google may have nothing to show pages with.
    val page = try {
      WebView(context)
    } catch (error: Exception) {
      onFailure(mapOf("message" to error.message))
      return null
    }
    page.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      allowFileAccess = false
      allowContentAccess = false
      setGeolocationEnabled(false)
      useWideViewPort = true
      loadWithOverviewMode = true
    }
    // As in any browser: without them a sign-in page takes the user for a robot.
    CookieManager.getInstance().setAcceptThirdPartyCookies(page, true)
    page.webViewClient = Guard()
    // Long lists are read for a minute or two, and with the screen off the page would stop.
    page.keepScreenOn = true
    addView(page, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    web = page
    return page
  }

  /** Answers with what the script returns, as JSON. */
  fun run(script: String, promise: Promise) {
    val page = web ?: return promise.resolve(null)
    page.evaluateJavascript(script) { promise.resolve(it) }
  }

  /** The account is left as well: nothing the pages have kept stays on the phone. */
  fun close() {
    val page = web ?: return
    web = null
    opened = ""
    removeView(page)
    page.stopLoading()
    page.clearCache(true)
    page.destroy()
    WebStorage.getInstance().deleteAllData()
    CookieManager.getInstance().apply {
      removeAllCookies(null)
      flush()
    }
  }

  private fun isAllowed(address: Uri): Boolean {
    val host = address.host ?: return false
    return address.scheme == "https" && hosts.any { host == it || host.endsWith(".$it") }
  }

  private inner class Guard : WebViewClient() {
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
      if (!request.isForMainFrame || isAllowed(request.url)) return false
      onBlocked(mapOf("host" to request.url.host.orEmpty()))
      return true
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
      if (request.isForMainFrame) onFailure(mapOf("message" to error.description?.toString()))
    }

    // Without this the whole app would end together with the page.
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      close()
      onFailure(mapOf("message" to "The page has crashed"))
      return true
    }
  }
}
