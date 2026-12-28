@file:OptIn(UnstableApi::class)

package io.github.liximiya.holyplayer

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.net.LinkProperties
import android.net.wifi.WifiManager
import android.os.Build
import android.provider.Settings
import android.util.Base64
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import java.io.IOException
import java.net.BindException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject

/**
 * Connects the devices of one user in one network. The phone listens, a television or a computer
 * looks for it, so those two never meet each other. What they say is decided in JavaScript
 * (`src/services/sync`); only the files of songs go past it.
 */
internal object Sync {
  /** The same number in `desktop/main/sync`. */
  private const val PORT = 47815

  /** How often a television looks for the phone: while the user waits for it, and otherwise. */
  private const val OFTEN = 1500L
  private const val SOMETIMES = 15_000L

  /** A connection that has said nothing for so long is gone. */
  private const val SILENCE = 70_000
  private const val PULSE = 25_000L

  /** A device that wants to be found says so every [OFTEN]. */
  private const val FRESH = 6000L

  /** The user is typing the code. */
  private const val PATIENCE = 120_000

  interface Listener {
    fun onState(state: String)
    fun onAsk(peer: String, id: Int, text: String)
    fun onTell(peer: String, text: String)
  }

  private class Link(val peer: Peer, val key: ByteArray, @Volatile var address: String?)
  /** [knowsUs]: it has not forgotten this phone, and will come by itself. */
  private class Found(val peer: Peer, val at: Long, val knowsUs: Boolean)

  @Volatile var listener: Listener? = null

  private lateinit var context: Context
  private lateinit var self: Peer
  private val isPhone get() = self.kind == "phone"
  private val links: MutableMap<String, Link> = ConcurrentHashMap()
  private val sessions: MutableMap<String, Session> = ConcurrentHashMap()
  private val connecting = ConcurrentHashMap.newKeySet<String>()
  private val found = ConcurrentHashMap<String, Found>()

  private var isInFront = false
  private var isOpen = false
  private var isBusy = false
  private var air: DatagramSocket? = null
  private var door: ServerSocket? = null
  private var multicast: WifiManager.MulticastLock? = null

  /** The device the user has chosen, and then the code they have typed. */
  @Volatile private var wanted: String? = null
  @Volatile private var meeting: Meeting? = null
  @Volatile private var code: String? = null

  private class Meeting(val socket: Socket) {
    val code = LinkedBlockingQueue<String>()
    val end = LinkedBlockingQueue<Boolean>()
  }

  private val notes get() = context.getSharedPreferences("holy_links", Context.MODE_PRIVATE)
  private val now get() = System.nanoTime() / 1_000_000

  // region Beginning and end

  @Synchronized
  fun start(app: Context): String {
    if (!::self.isInitialized) {
      context = app
      val id = notes.getString("id", null) ?: UUID.randomUUID().toString().also { notes.edit().putString("id", it).apply() }
      val isTv = app.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
      self = Peer(id, nameOf(app), if (isTv) "tv" else "phone")
      val saved = JSONArray(notes.getString("links", null) ?: "[]")
      for (index in 0 until saved.length()) {
        val json = saved.getJSONObject(index)
        val key = Base64.decode(json.getString("key"), Base64.DEFAULT)
        links[json.getString("id")] = Link(Peer.of(json), key, json.text("address"))
      }
    }
    isInFront = true
    refresh()
    return state()
  }

  /** The page of the sync: only while it is open can a new device be added. */
  @Synchronized
  fun setOpen(next: Boolean) {
    isOpen = next
    if (!next) {
      wanted = null
      meeting?.let { harmless("leaving") { it.socket.close() } }
      found.clear()
    }
    refresh()
  }

  @Synchronized
  fun setInFront(next: Boolean) {
    if (!::self.isInitialized) return
    isInFront = next
    refresh()
  }

  /** Songs are on their way: they come to the end even if the user leaves the app. */
  @Synchronized
  fun setBusy(next: Boolean) {
    if (isBusy == next || !::self.isInitialized) return
    isBusy = next
    if (next) SyncService.start(context) else SyncService.stop(context) { !isBusy }
    refresh()
  }

  private fun refresh() {
    val isNeeded = (isInFront || isBusy) && (isOpen || links.isNotEmpty())
    if (isNeeded && air == null) open()
    if (!isNeeded) shut()
  }

  private fun open() {
    try {
      val socket = if (isPhone) {
        DatagramSocket(null).apply {
          reuseAddress = true
          bind(InetSocketAddress(PORT))
        }
      } else {
        DatagramSocket()
      }
      socket.broadcast = true
      air = socket
      if (isPhone) {
        // Without it Android keeps such calls from the app to spare the battery.
        multicast = context.getSystemService(WifiManager::class.java)?.createMulticastLock("holy:sync")?.apply {
          setReferenceCounted(false)
          acquire()
        }
        door = listen().also { door -> thread(name = "holy-door") { receive(door) } }
      } else {
        thread(name = "holy-call") { callAgain(socket) }
      }
      thread(name = "holy-air") { hear(socket) }
    } catch (error: Exception) {
      android.util.Log.w("HolyPlayer", "No way into the network", error)
      shut()
    }
  }

  private fun listen(): ServerSocket = try {
    ServerSocket().apply {
      reuseAddress = true
      bind(InetSocketAddress(PORT))
    }
  } catch (_: BindException) {
    ServerSocket(0)
  }

  private fun shut() {
    air?.close()
    air = null
    harmless("closing the door") { door?.close() }
    door = null
    harmless("resting") { multicast?.release() }
    multicast = null
    sessions.values.forEach(Session::close)
  }

  private fun nameOf(app: Context): String =
    Settings.Global.getString(app.contentResolver, "device_name")?.ifBlank { null } ?: Build.MODEL ?: "Android"

  // endregion

  // region What the screens know

  private fun state(): String {
    val linked = JSONArray()
    links.values.sortedBy { it.peer.name }.forEach { linked.put(it.peer.json().put("isNear", it.peer.id in sessions)) }
    val near = JSONArray()
    if (isPhone && isOpen) {
      found.values.filter { now - it.at < FRESH && !(it.knowsUs && it.peer.id in links) }.sortedBy { it.peer.name }
        .forEach { near.put(it.peer.json()) }
    }
    return JSONObject().put("linked", linked).put("found", near).put("code", code ?: JSONObject.NULL).toString()
  }

  private var told = ""

  @Synchronized
  private fun news() {
    val next = state()
    if (next == told) return
    told = next
    listener?.onState(next)
  }

  private fun save() {
    val all = JSONArray()
    for (link in links.values) {
      all.put(link.peer.json().put("key", Base64.encodeToString(link.key, Base64.NO_WRAP)).put("address", link.address))
    }
    notes.edit().putString("links", all.toString()).apply()
  }

  // endregion

  // region Finding each other

  private fun hear(socket: DatagramSocket) {
    val packet = DatagramPacket(ByteArray(2048), 2048)
    if (isPhone) socket.soTimeout = OFTEN.toInt()
    while (!socket.isClosed) {
      try {
        packet.length = 2048
        socket.receive(packet)
        val json = JSONObject(String(packet.data, 0, packet.length))
        if (json.optInt("holy") != 1) continue
        if (isPhone) answer(socket, packet, json) else met(packet.address, json)
      } catch (_: SocketTimeoutException) {
        // Whoever has stopped calling is taken off the list.
        news()
      } catch (_: IOException) {
        if (!socket.isClosed) Thread.sleep(500)
      } catch (_: org.json.JSONException) {
        // Somebody else uses the same number.
      }
    }
  }

  private fun answer(socket: DatagramSocket, packet: DatagramPacket, json: JSONObject) {
    val peer = Peer.of(json)
    if (peer.kind != "tv" && peer.kind != "pc") return
    val isWanted = json.optBoolean("open") && isOpen
    if (isWanted) {
      val known = json.optJSONArray("known")
      val knowsUs = known != null && (0 until known.length()).any { known.optString(it) == self.id }
      found[peer.id] = Found(peer, now, knowsUs)
      news()
    }
    if (!isWanted && peer.id !in links) return
    val port = door?.localPort ?: return
    val words = self.json().put("holy", 1).put("port", port).put("link", isWanted && wanted == peer.id)
    val bytes = words.toString().toByteArray()
    socket.send(DatagramPacket(bytes, bytes.size, packet.socketAddress))
  }

  private fun callAgain(socket: DatagramSocket) {
    while (!socket.isClosed) {
      if (isOpen || links.keys.any { it !in sessions }) {
        val words = self.json().put("holy", 1).put("open", isOpen).put("known", JSONArray(links.keys)).toString().toByteArray()
        for (address in addresses()) {
          try {
            socket.send(DatagramPacket(words, words.size, address, PORT))
          } catch (_: IOException) {
            // No way there: the others may be better.
          }
        }
      }
      val began = now
      while (!socket.isClosed && now - began < (if (isOpen) OFTEN else SOMETIMES)) Thread.sleep(300)
    }
  }

  private fun addresses(): Set<InetAddress> {
    val all = linkedSetOf<InetAddress>()
    harmless("asking about the network") {
      for (place in NetworkInterface.getNetworkInterfaces()) {
        if (!place.isUp || place.isLoopback) continue
        place.interfaceAddresses.mapNotNullTo(all) { it.broadcast }
      }
      all += InetAddress.getByName("255.255.255.255")
      // A phone that gives its internet to the television is its gateway.
      val network = context.connectivity.activeNetwork
      val about: LinkProperties? = network?.let(context.connectivity::getLinkProperties)
      about?.routes?.mapNotNull { it.gateway }?.filterTo(all) { it is Inet4Address && !it.isAnyLocalAddress }
    }
    links.values.mapNotNull { it.address }.mapTo(all, InetAddress::getByName)
    return all
  }

  /** On a television: a phone has answered. */
  private fun met(address: InetAddress, json: JSONObject) {
    val phone = Peer.of(json)
    val port = json.getInt("port")
    val link = links[phone.id]
    if (json.optBoolean("link") && isOpen) introduce(address, port)
    else if (link != null && phone.id !in sessions && connecting.add(phone.id)) {
      thread(name = "holy-sync") {
        try {
          val socket = reach(address, port)
          talk(link, socket) { Channel.greet(Channel.Wire(socket), self.id, phone.id, link.key) }
        } catch (error: Exception) {
          android.util.Log.i("HolyPlayer", "The phone has not answered: $error")
        } finally {
          connecting.remove(phone.id)
        }
      }
    }
  }

  private fun reach(address: InetAddress, port: Int) = Socket().apply {
    tcpNoDelay = true
    connect(InetSocketAddress(address, port), 8000)
    soTimeout = 10_000
  }

  // endregion

  // region A new device

  @Synchronized
  private fun introduce(address: InetAddress, port: Int) {
    if (meeting != null) return
    val socket = Socket()
    val mine = Meeting(socket)
    meeting = mine
    thread(name = "holy-meeting") {
      try {
        socket.connect(InetSocketAddress(address, port), 8000)
        socket.soTimeout = PATIENCE
        val (phone, key) = Channel.introduce(Channel.Wire(socket), self) {
          code = it
          news()
        }
        remember(phone, key, address)
      } catch (error: Exception) {
        // The code was wrong, or the phone has gone. It will call again if it is still wanted.
        android.util.Log.i("HolyPlayer", "Not linked: $error")
      } finally {
        harmless("closing") { socket.close() }
        code = null
        meeting = null
        news()
      }
    }
  }

  private fun remember(peer: Peer, key: ByteArray, address: InetAddress?) {
    sessions[peer.id]?.close()
    links[peer.id] = Link(peer, key, address?.hostAddress)
    save()
    news()
  }

  /** On the phone: the user has chosen a device. Blocks until it shows its code. */
  fun link(id: String): Boolean {
    meeting?.let { harmless("leaving") { it.socket.close() } }
    val began = now
    while (meeting != null && now - began < 2000) Thread.sleep(50)
    wanted = id
    while (now - began < 12_000 && wanted == id) {
      if (meeting != null) return true
      Thread.sleep(100)
    }
    if (wanted == id) wanted = null
    // It may have come just now.
    return meeting != null
  }

  /** Blocks until the device has agreed or not. */
  fun confirm(typed: String): Boolean {
    val meeting = meeting ?: return false
    meeting.code.put(typed)
    return meeting.end.poll(15, TimeUnit.SECONDS) ?: false
  }

  fun forgetMeeting() {
    wanted = null
    meeting?.let { harmless("leaving") { it.socket.close() } }
  }

  private fun acquaint(socket: Socket, wire: Channel.Wire, hello: JSONObject) {
    val peer = Peer.of(hello)
    val mine = Meeting(socket)
    synchronized(this) {
      if (meeting != null || wanted != peer.id) return
      meeting = mine
      wanted = null
    }
    socket.soTimeout = PATIENCE
    var isAgreed = false
    try {
      val key = Channel.meet(wire, hello, self) {
        // Whoever closes the page closes the connection too.
        var typed: String? = null
        val began = now
        while (typed == null) {
          if (socket.isClosed || now - began > PATIENCE) throw IOException("Nobody has typed the code")
          typed = mine.code.poll(300, TimeUnit.MILLISECONDS)
        }
        socket.soTimeout = 10_000
        typed
      }
      isAgreed = true
      remember(peer, key, null)
    } finally {
      mine.end.put(isAgreed)
      meeting = null
    }
  }

  fun unlink(id: String) {
    links.remove(id)
    save()
    sessions[id]?.let {
      harmless("saying goodbye") { it.send(JSONObject().put("k", "bye")) }
      it.close()
    }
    news()
    synchronized(this) { refresh() }
  }

  // endregion

  // region Talking

  /** Files of this phone that linked devices may ask for, by the ids they have there. */
  @Volatile private var offered = emptyMap<String, JSONObject>()

  fun offer(songs: String) {
    val all = JSONArray(songs)
    offered = (0 until all.length()).map(all::getJSONObject).associateBy { it.getString("id") }
  }

  /** Names this phone in the ids of its files: they are the same after the app has been installed anew. */
  @SuppressLint("HardwareIds")
  fun nameOutside(app: Context): String {
    val id = Settings.Secure.getString(app.contentResolver, Settings.Secure.ANDROID_ID).orEmpty()
    return UUID.nameUUIDFromBytes("holy $id".toByteArray()).toString().take(8)
  }

  private fun pack(trackId: String): Offline.Packed? =
    offered[trackId]?.let { DeviceMusic.pack(context, it) } ?: offline().pack(trackId)

  private fun receive(door: ServerSocket) {
    while (!door.isClosed) {
      val socket = try {
        door.accept()
      } catch (_: IOException) {
        continue
      }
      thread(name = "holy-sync") {
        try {
          socket.tcpNoDelay = true
          socket.soTimeout = 10_000
          val wire = Channel.Wire(socket)
          val hello = wire.json()
          if (hello.optBoolean("link")) {
            acquaint(socket, wire, hello)
          } else {
            val link = links[hello.getString("id")] ?: throw IOException("Nobody we know")
            talk(link, socket) { Channel.recognize(wire, hello, self, link.key) }
          }
        } catch (error: Exception) {
          android.util.Log.i("HolyPlayer", "The talk is over: $error")
        } finally {
          harmless("closing") { socket.close() }
        }
      }
    }
  }

  /** The engine belongs to the main thread, but the disk must not be read there. */
  private fun offline(): Offline = runBlocking(Dispatchers.Main) { Engine.get(context).offline }

  /** One connection from its beginning to its end. */
  private fun talk(link: Link, socket: Socket, greet: () -> Channel) {
    val session = Session(link, socket, socket.greeted(greet))
    sessions.put(link.peer.id, session)?.close()
    if (!isPhone) {
      link.address = socket.inetAddress.hostAddress
      save()
    }
    news()
    try {
      session.listen()
    } finally {
      session.close()
      sessions.remove(link.peer.id, session)
      news()
    }
  }

  private fun Socket.greeted(greet: () -> Channel): Channel = try {
    greet().also { soTimeout = SILENCE }
  } catch (error: Exception) {
    harmless("closing") { close() }
    throw error
  }

  private class Session(val link: Link, private val socket: Socket, private val channel: Channel) {
    private class Waiting(val onEnd: (Result<Any>) -> Unit)

    private val waiting = ConcurrentHashMap<Int, Waiting>()
    private val last = AtomicInteger()

    fun send(value: JSONObject) = channel.send(value)

    fun ask(message: JSONObject, onEnd: (Result<Any>) -> Unit) {
      val id = last.incrementAndGet()
      waiting[id] = Waiting(onEnd)
      try {
        channel.send(message.put("id", id))
        // It has been closed in the meantime.
        if (socket.isClosed) end(id, Result.failure(IOException("gone")))
      } catch (error: IOException) {
        end(id, Result.failure(error))
      }
    }

    private fun end(id: Int, result: Result<Any>) = waiting.remove(id)?.onEnd?.invoke(result)

    fun close() = harmless("closing") { socket.close() }

    fun listen() {
      if (!isPhone) {
        thread(name = "holy-pulse") {
          harmless("the pulse") {
            while (!socket.isClosed) {
              channel.send(JSONObject().put("k", "ping"))
              Thread.sleep(PULSE)
            }
          }
        }
      }
      try {
        while (true) {
          val value = channel.next().value ?: throw IOException("Nobody has asked for this")
          val id = value.optInt("id")
          when (value.getString("k")) {
            "ping" -> if (isPhone) channel.send(JSONObject().put("k", "pong"))
            "ask" -> listener?.onAsk(link.peer.id, id, value.getString("text"))
              ?: channel.send(JSONObject().put("k", "answer").put("id", id).put("error", "asleep"))
            "tell" -> listener?.onTell(link.peer.id, value.getString("text"))
            "answer" -> {
              val error = value.text("error")
              end(id, if (error == null) Result.success(value.getString("text")) else Result.failure(IOException(error)))
            }
            "file" -> if (isPhone) give(id, value.getString("track")) else take(id, value.getJSONObject("info"))
            "none" -> end(id, Result.failure(IOException("none")))
            "bye" -> {
              links.remove(link.peer.id)
              save()
              return
            }
          }
        }
      } finally {
        waiting.keys.forEach { end(it, Result.failure(IOException("gone"))) }
      }
    }

    private fun give(id: Int, trackId: String) {
      // One song that cannot be read does not stop the others.
      val song = runCatching { pack(trackId) }.getOrNull()
        ?: return channel.send(JSONObject().put("k", "none").put("id", id))
      channel.send(JSONObject().put("k", "file").put("id", id).put("info", song.info))
      song.send(channel::send)
    }

    private fun take(id: Int, info: JSONObject) {
      val offline = offline()
      var left = info.getLong("size")
      val writer = runCatching { offline.unpack(info) }
      var problem = writer.exceptionOrNull()
      try {
        // A song that cannot be kept is still read to its end: the connection goes on after it.
        while (left > 0) {
          val message = channel.next()
          if (message.value != null) continue
          left -= message.bytes.size
          if (problem == null) problem = runCatching { writer.getOrThrow().write(message.bytes) }.exceptionOrNull()
        }
        end(id, if (problem == null) runCatching { writer.getOrThrow().finish() } else Result.failure(problem))
      } finally {
        writer.getOrNull()?.close()
      }
    }
  }

  fun ask(peer: String, text: String, onEnd: (Result<Any>) -> Unit) =
    sessionWith(peer).ask(JSONObject().put("k", "ask").put("text", text), onEnd)

  fun fetch(peer: String, trackId: String, onEnd: (Result<Any>) -> Unit) =
    sessionWith(peer).ask(JSONObject().put("k", "file").put("track", trackId), onEnd)

  fun answer(peer: String, id: Int, text: String?, error: String?) =
    sessions[peer]?.send(JSONObject().put("k", "answer").put("id", id).put("text", text).put("error", error))

  fun tell(peer: String, text: String) =
    sessions[peer]?.send(JSONObject().put("k", "tell").put("text", text))

  private fun sessionWith(peer: String) = sessions[peer] ?: throw IOException("gone")

  // endregion
}
