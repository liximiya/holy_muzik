@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.view.WindowManager
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.DownloadService
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

internal class StreamRecord : Record {
  @Field val url: String = ""
  @Field val kind: String = "progressive"
  @Field val mimeType: String? = null
  @Field val headers: Map<String, String> = emptyMap()
  @Field val contentLength: Double = 0.0
  @Field val cacheKey: String = ""
  @Field val gain: Double = 1.0

  fun toStream() = ResolvedStream(
    url = url,
    isHls = kind == "hls",
    mimeType = mimeType,
    headers = headers,
    contentLength = contentLength.toLong(),
    cacheKey = cacheKey,
    gain = gain.toFloat(),
  )
}

internal class PlayerOptions : Record {
  @Field val levelling: Boolean? = null
  @Field val cacheBytes: Double? = null
  @Field val wifiOnlyDownloads: Boolean? = null
}

/** The bridge between JavaScript and [Engine]. Documented in `modules/holy-player/index.ts`. */
@kotlin.OptIn(ExperimentalCoroutinesApi::class)
class HolyPlayerModule : Module(), Engine.Listener {
  private val context: Context
    get() = checkNotNull(appContext.reactContext).applicationContext

  private val main = Handler(Looper.getMainLooper())

  /** Player commands run strictly one after another, in the order they were called. */
  private val commands = CoroutineScope(SupervisorJob() + Dispatchers.Default.limitedParallelism(1))
  private val disk = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(2))
  private val smoothness = Smoothness { sendEvent("onHeavy") }

  private fun <T> onMain(block: Engine.() -> T): T =
    runBlocking(Dispatchers.Main) { Engine.get(context).block() }

  override fun definition() = ModuleDefinition {
    Name("HolyPlayer")

    Events(
      "onState", "onResolve", "onTrackFailed", "onLike", "onRepeat", "onVolume", "onDownloads", "onSharedText",
      "onUpdate", "onHeavy",
    )

    View(HaloView::class) {
      Name("HolyHalo")
      Prop("ringWidth") { view: HaloView, value: Float -> view.ringWidth = value }
      Prop("ringHeight") { view: HaloView, value: Float -> view.ringHeight = value }
      Prop("ringTop") { view: HaloView, value: Float -> view.ringTop = value }
      Prop("thickness") { view: HaloView, value: Float -> view.thickness = value }
      Prop("reach") { view: HaloView, value: Float -> view.reach = value }
      Prop("fall") { view: HaloView, value: Float -> view.fall = value }
      Prop("tint") { view: HaloView, value: Int -> view.tint = value }
      Prop("isLit") { view: HaloView, value: Boolean -> view.isLit = value }
      Prop("isActive") { view: HaloView, value: Boolean -> view.isActive = value }
      Prop("listens") { view: HaloView, value: Boolean -> view.listens = value }
      Prop("isStill") { view: HaloView, value: Boolean -> view.isStill = value }
      Prop("isSimple") { view: HaloView, value: Boolean -> view.isSimple = value }
      OnViewDidUpdateProps { view: HaloView -> view.update() }
    }

    View(OrbitView::class) {
      Name("HolyOrbit")
      Prop("covers") { view: OrbitView, value: List<String> -> view.covers = value }
      Prop("discRadius") { view: OrbitView, value: Float -> view.discRadius = value }
      Prop("ringWidth") { view: OrbitView, value: Float -> view.ringWidth = value }
      Prop("ringHeight") { view: OrbitView, value: Float -> view.ringHeight = value }
      Prop("ringTop") { view: OrbitView, value: Float -> view.ringTop = value }
      Prop("thickness") { view: OrbitView, value: Float -> view.thickness = value }
      Prop("reach") { view: OrbitView, value: Float -> view.reach = value }
      Prop("fall") { view: OrbitView, value: Float -> view.fall = value }
      Prop("tint") { view: OrbitView, value: Int -> view.tint = value }
      Prop("isLit") { view: OrbitView, value: Boolean -> view.isLit = value }
      Prop("isActive") { view: OrbitView, value: Boolean -> view.isActive = value }
      Prop("listens") { view: OrbitView, value: Boolean -> view.listens = value }
      Prop("isStill") { view: OrbitView, value: Boolean -> view.isStill = value }
      Prop("isSimple") { view: OrbitView, value: Boolean -> view.isSimple = value }
      OnViewDidUpdateProps { view: OrbitView -> view.update() }
    }

    View(AuraView::class) {
      Name("HolyAura")
      Prop("mesh") { view: AuraView, value: String -> view.mesh = value }
      Prop("veil") { view: AuraView, value: Float -> view.veil = value }
      Prop("light") { view: AuraView, value: Float -> view.light = value }
      Prop("isActive") { view: AuraView, value: Boolean -> view.isActive = value }
      Prop("isAwake") { view: AuraView, value: Boolean -> view.isAwake = value }
      Prop("listens") { view: AuraView, value: Boolean -> view.listens = value }
      Prop("isStill") { view: AuraView, value: Boolean -> view.isStill = value }
      Prop("originX") { view: AuraView, value: Float -> view.originX = value }
      Prop("originY") { view: AuraView, value: Float -> view.originY = value }
      OnViewDidUpdateProps { view: AuraView -> view.update() }
    }

    View(GlassTargetView::class) {
      Name("HolyGlassTarget")
      Prop("isShut") { view: GlassTargetView, value: Boolean -> view.isShut = value }
    }

    View(GlassView::class) {
      Name("HolyGlass")
      Prop("radius") { view: GlassView, value: Float -> view.radius = value }
      Prop("isStanding") { view: GlassView, value: Boolean -> view.isStanding = value }
      Prop("isReal") { view: GlassView, value: Boolean -> view.isReal = value }
      Prop("blur") { view: GlassView, value: Float -> view.blur = value }
      Prop("tint") { view: GlassView, value: Int -> view.tint = value }
      Prop("milk") { view: GlassView, value: Float -> view.milk = value }
      Prop("rim") { view: GlassView, value: Float -> view.rim = value }
      OnViewDidUpdateProps { view: GlassView -> view.update() }
    }

    View(BarsView::class) {
      Name("HolyBars")
      Prop("isMoving") { view: BarsView, value: Boolean -> view.isMoving = value }
      Prop("barHeight") { view: BarsView, value: Float -> view.barHeight = value }
      OnViewDidUpdateProps { view: BarsView -> view.update() }
    }

    View(CurtainView::class) {
      Name("HolyCurtain")
      Prop("whole") { view: CurtainView, value: Float -> view.whole = value }
      OnViewDidUpdateProps { view: CurtainView -> view.update() }
    }

    View(PartView::class) {
      Name("HolyPart")
      Prop("isPicture") { view: PartView, value: Boolean -> view.isPicture = value }
      OnViewDidUpdateProps { view: PartView -> view.update() }
    }

    View(MeltView::class) {
      Name("HolyMelt")
      Prop("fromTop") { view: MeltView, value: Float -> view.fromTop = value }
      Prop("fromBottom") { view: MeltView, value: Float -> view.fromBottom = value }
      OnViewDidUpdateProps { view: MeltView -> view.update() }
    }

    View(RevealView::class) {
      Name("HolyReveal")
      Prop("fromX") { view: RevealView, value: Float -> view.fromX = value }
      Prop("fromY") { view: RevealView, value: Float -> view.fromY = value }
      Prop("fromWidth") { view: RevealView, value: Float -> view.fromWidth = value }
      Prop("fromHeight") { view: RevealView, value: Float -> view.fromHeight = value }
      Prop("fromRadius") { view: RevealView, value: Float -> view.fromRadius = value }
      Prop("toRadius") { view: RevealView, value: Float -> view.toRadius = value }
      Prop("isShut") { view: RevealView, value: Boolean -> view.isShut = value }
      Prop("isAwake") { view: RevealView, value: Boolean -> view.keepScreenOn = value }
      OnViewDidUpdateProps { view: RevealView -> view.update() }
    }

    View(EdgeView::class) {
      Name("HolyEdge")
    }

    View(ZoneView::class) {
      Name("HolyZone")
      Prop("isShut") { view: ZoneView, value: Boolean -> view.isShut = value }
    }

    View(ArrowsView::class) {
      Name("HolyArrows")
      Events("onStep")
    }

    View(WebPageView::class) {
      Name("HolyWebPage")
      Events("onFailure", "onBlocked")
      Prop("url") { view: WebPageView, value: String -> view.url = value }
      Prop("userAgent") { view: WebPageView, value: String -> view.userAgent = value }
      Prop("hosts") { view: WebPageView, value: List<String> -> view.hosts = value }
      OnViewDidUpdateProps { view: WebPageView -> view.update() }
      OnViewDestroys { view: WebPageView -> view.close() }
      AsyncFunction("run") { view: WebPageView, script: String, promise: Promise -> view.run(script, promise) }
        .runOnQueue(Queues.MAIN)
    }

    OnActivityEntersForeground { appContext.currentActivity?.let(FocusLight::attach) }

    OnCreate {
      Engine.listener = this@HolyPlayerModule
      main.post { appContext.currentActivity?.let(FocusLight::attach) }
      // After the start: it is not needed to show the first screen.
      disk.launch {
        delay(4000)
        harmless("offering shortcuts") { Shortcuts.offer(context) }
      }
    }

    /** Tells with `onHeavy` when the phone does not keep up with what is drawn. */
    Function("watchSmoothness") { isWanted: Boolean ->
      main.post { if (isWanted) smoothness.watch(appContext.currentActivity) else smoothness.stop() }
      Unit
    }

    OnDestroy {
      main.post(smoothness::stop)
      StreamResolver.detach()
      if (Engine.listener === this@HolyPlayerModule) Engine.listener = null
      main.post { Engine.peek()?.offline?.manager?.removeListener(downloadListener) }
      main.removeCallbacks(downloadTick)
      commands.cancel()
      disk.cancel()
    }

    OnStartObserving("onResolve") { StreamResolver.attach { sendEvent("onResolve", it) } }
    OnStopObserving("onResolve") { StreamResolver.detach() }

    // region Links shared from other apps

    Function("takeSharedText") { appContext.currentActivity?.intent?.let(::takeSharedText) }
    OnNewIntent { intent ->
      takeSharedText(intent)?.let { sendEvent("onSharedText", mapOf("text" to it)) }
    }

    // endregion

    // region New versions

    Function("mayInstallUpdates") { Updates.mayInstall(context) }
    Function("askToInstallUpdates") { Updates.askPermission(context) }

    AsyncFunction("downloadUpdate") { url: String, sha256: String? ->
      Updates.download(context, url, sha256) { sendEvent("onUpdate", mapOf("part" to it)) }
    }.runOnQueue(disk)

    Function("cancelUpdate") { Updates.cancel() }
    AsyncFunction("installUpdate") { path: String -> Updates.install(context, path) }.runOnQueue(disk)

    // endregion

    // region Covers of the user's own

    AsyncFunction("pickPicture") { promise: Promise ->
      val activity = appContext.currentActivity
        ?: return@AsyncFunction promise.reject("no-screen", "The app is not on the screen", null)
      Pictures.pick(activity, promise)
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, result ->
      val later = { work: () -> Unit -> disk.launch { work() }; Unit }
      when (result.requestCode) {
        Pictures.REQUEST -> Pictures.picked(context, result.resultCode, result.data, later)
        Documents.REQUEST -> Documents.picked(context, result.resultCode, result.data, later)
      }
    }

    AsyncFunction("cropPicture") { uri: String, left: Int, top: Int, side: Int ->
      Pictures.crop(context, uri, left, top, side)
    }.runOnQueue(disk)

    AsyncFunction("forgetPicture") { uri: String -> Pictures.forget(context, uri) }.runOnQueue(disk)

    AsyncFunction("pickTexts") { names: String, promise: Promise ->
      val activity = appContext.currentActivity
        ?: return@AsyncFunction promise.reject("no-screen", "The app is not on the screen", null)
      Documents.pick(activity, names, promise)
    }.runOnQueue(Queues.MAIN)

    // endregion

    // region Playback

    AsyncFunction("setQueue") { tracks: String, index: Int, positionMs: Double, play: Boolean ->
      val items = parseTracks(tracks)
      onMain { setQueue(items, index, positionMs.toLong(), play) }
    }.runOnQueue(commands)

    AsyncFunction("reorder") { tracks: String, index: Int ->
      val items = parseTracks(tracks)
      onMain { reorder(items, index) }
    }.runOnQueue(commands)

    AsyncFunction("insert") { tracks: String, index: Int ->
      val items = parseTracks(tracks)
      onMain { player.addMediaItems(index, items) }
    }.runOnQueue(commands)

    AsyncFunction("remove") { index: Int -> onMain { player.removeMediaItem(index) } }.runOnQueue(commands)
    AsyncFunction("move") { from: Int, to: Int -> onMain { player.moveMediaItem(from, to) } }.runOnQueue(commands)
    AsyncFunction("play") { onMain { play() } }.runOnQueue(commands)
    AsyncFunction("pause") { onMain { player.pause() } }.runOnQueue(commands)
    AsyncFunction("next") { onMain { next() } }.runOnQueue(commands)
    AsyncFunction("previous") { onMain { previous() } }.runOnQueue(commands)
    AsyncFunction("skipTo") { index: Int -> onMain { skipTo(index) } }.runOnQueue(commands)
    AsyncFunction("seekTo") { positionMs: Double -> onMain { player.seekTo(positionMs.toLong()) } }.runOnQueue(commands)

    AsyncFunction("setRepeat") { mode: String -> onMain { repeat = mode } }.runOnQueue(commands)

    AsyncFunction("setSleepTimer") { delayMs: Double, atEndOfTrack: Boolean ->
      onMain { setSleepTimer(delayMs.toLong(), atEndOfTrack) }
    }.runOnQueue(commands)

    AsyncFunction("setLiked") { liked: Boolean -> onMain { setLiked(liked) } }.runOnQueue(commands)
    AsyncFunction("setCover") { trackId: String, url: String -> onMain { setCover(trackId, url) } }.runOnQueue(commands)

    AsyncFunction("setLyrics") { trackId: String, lines: String ->
      onMain { setLyrics(trackId, lines) }
    }.runOnQueue(commands)

    AsyncFunction("configure") { options: PlayerOptions ->
      onMain { configure(options.levelling, options.cacheBytes?.toLong(), options.wifiOnlyDownloads) }
    }.runOnQueue(commands)

    AsyncFunction("getState") {
      runBlocking(Dispatchers.Main) { Engine.peek()?.takeIf { it.player.mediaItemCount > 0 }?.state() }
    }.runOnQueue(commands)

    AsyncFunction("getVolume") { onMain { volume() } }.runOnQueue(commands)
    AsyncFunction("setVolume") { value: Double -> onMain { setVolume(value) } }.runOnQueue(commands)

    AsyncFunction("openEqualizer") {
      val intent = onMain { equalizerIntent() }
      val activity = appContext.currentActivity
      if (intent != null && activity != null) activity.startActivityForResult(intent, 0)
      intent != null
    }.runOnQueue(commands)

    AsyncFunction("resolve") { requestId: Int, stream: StreamRecord ->
      StreamResolver.resolve(requestId, stream.toStream())
    }

    AsyncFunction("reject") { requestId: Int, code: String, message: String ->
      StreamResolver.reject(requestId, code, message)
    }

    // endregion

    // region Downloads and cache

    AsyncFunction("download") { tracks: String ->
      val requests = parseTracks(tracks).map { item ->
        DownloadRequest.Builder(item.mediaId, checkNotNull(item.localConfiguration).uri)
          .setData(item.trackJson.toByteArray())
          .build()
      }
      onMain {
        watchDownloads()
        requests.forEach(offline.manager::addDownload)
        DownloadService.start(context, OfflineService::class.java)
      }
    }.runOnQueue(commands)

    AsyncFunction("removeDownloads") { ids: List<String> ->
      onMain {
        watchDownloads()
        ids.forEach(offline.manager::removeDownload)
      }
    }.runOnQueue(commands)

    AsyncFunction("getDownloads") {
      val (offline, active) = onMain {
        watchDownloads()
        offline to offline.manager.currentDownloads.toList()
      }
      if (active.isNotEmpty()) main.post { resumeDownloads() }
      offline.list(active)
    }.runOnQueue(disk)

    AsyncFunction("getStorage") {
      onMain { mapOf("cache" to cacheBytes().toDouble(), "downloads" to offlineBytes().toDouble()) }
    }.runOnQueue(disk)

    AsyncFunction("clearCache") { onMain { clearCache() } }.runOnQueue(commands)

    // endregion

    AsyncFunction("analyseArtwork") { url: String -> Artwork.analyse(context, url) }.runOnQueue(disk)

    AsyncFunction("getDeviceMusic") { DeviceMusic.list(context) }.runOnQueue(disk)

    Function("pinWidget") { kind: String -> Widgets.pin(context, kind) }

    AsyncFunction("httpRequest") { id: Int, url: String, init: HttpInit, promise: Promise ->
      NativeHttp.request(id, url, init, promise)
    }

    Function("httpCancel") { id: Int -> NativeHttp.cancel(id) }

    Function("getDevice") {
      val memory = ActivityManager.MemoryInfo()
      val activities = context.getSystemService(ActivityManager::class.java)
      activities.getMemoryInfo(memory)
      val windows = context.getSystemService(WindowManager::class.java)
      mapOf(
        "sdk" to Build.VERSION.SDK_INT,
        "ramMb" to (memory.totalMem / (1024 * 1024)).toInt(),
        "isLowRam" to activities.isLowRamDevice,
        "cores" to Runtime.getRuntime().availableProcessors(),
        "isPowerSaving" to context.getSystemService(PowerManager::class.java).isPowerSaveMode,
        "allowsBlur" to (Build.VERSION.SDK_INT >= 31 && windows.isCrossWindowBlurEnabled),
        "isTv" to context.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK),
        "processors" to Build.SUPPORTED_ABIS.toList(),
      )
    }
  }

  // region Events

  override fun onState(state: Map<String, Any?>) = sendEvent("onState", state)

  override fun onTrackFailed(trackId: String, code: String, message: String) =
    sendEvent("onTrackFailed", mapOf("trackId" to trackId, "code" to code, "message" to message))

  override fun onLike() = sendEvent("onLike", emptyMap())

  override fun onRepeat(mode: String) = sendEvent("onRepeat", mapOf("mode" to mode))

  override fun onVolume(volume: Double) = sendEvent("onVolume", mapOf("volume" to volume))

  private val downloadListener = object : DownloadManager.Listener {
    override fun onDownloadChanged(manager: DownloadManager, download: Download, finalException: Exception?) {
      sendDownloads(listOf(download))
      main.removeCallbacks(downloadTick)
      main.post(downloadTick)
    }

    override fun onDownloadRemoved(manager: DownloadManager, download: Download) {
      sendEvent("onDownloads", mapOf("items" to listOf(mapOf("id" to download.request.id, "status" to "removed"))))
    }
  }

  /** Progress has no event of its own; it is read once a second, only while something is loading. */
  private val downloadTick: Runnable = object : Runnable {
    override fun run() {
      val manager = Engine.peek()?.offline?.manager ?: return
      val active = manager.currentDownloads.filter { it.state == Download.STATE_DOWNLOADING }
      if (active.isEmpty()) return
      sendDownloads(active)
      main.removeCallbacks(this)
      main.postDelayed(this, 1000)
    }
  }

  private var isWatchingDownloads = false

  private fun Engine.watchDownloads() {
    if (isWatchingDownloads) return
    isWatchingDownloads = true
    offline.manager.addListener(downloadListener)
  }

  private fun sendDownloads(downloads: List<Download>) {
    val offline = Engine.peek()?.offline ?: return
    sendEvent("onDownloads", mapOf("items" to downloads.map(offline::describe)))
  }

  /** Each text is taken once: turning the screen must not open the same link again. */
  private fun takeSharedText(intent: Intent): String? {
    if (intent.action != Intent.ACTION_SEND) return null
    return intent.getStringExtra(Intent.EXTRA_TEXT)?.also { intent.removeExtra(Intent.EXTRA_TEXT) }
  }

  /** Continues what was interrupted when the app was closed. */
  private fun resumeDownloads() {
    try {
      DownloadService.start(context, OfflineService::class.java)
    } catch (_: IllegalStateException) {
      // Not allowed from the background; will continue when the app is opened.
    }
  }

  // endregion
}
