package io.github.liximiya.holyplayer

import android.util.Base64
import java.io.BufferedInputStream
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.IOException
import java.math.BigInteger
import java.net.Socket
import java.nio.ByteBuffer
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONObject

/** What a device tells about itself. */
internal class Peer(val id: String, val name: String, val kind: String) {
  fun json(): JSONObject = JSONObject().put("id", id).put("name", name).put("kind", kind)

  companion object {
    fun of(json: JSONObject) =
      Peer(json.getString("id").take(64), json.optString("name").take(60), json.optString("kind", "phone").take(8))
  }
}

/**
 * How two devices talk in one network. The computer has the same in `channel.js`.
 *
 * Every message is its length in four bytes and the message. The first few are plain JSON: there the
 * two find out that they know the same key, or make one. All others are sealed with it, and each side
 * counts its own, so nothing can be read, changed, repeated or left out on the way.
 */
internal class Channel private constructor(private val wire: Wire, private val mine: ByteArray, private val theirs: ByteArray) {
  private var sent = 0L
  private var heard = 0L

  /** Either a value or a part of a file. */
  class Message(val value: JSONObject?, val bytes: ByteArray)

  fun send(value: JSONObject) {
    val packed = ByteArrayOutputStream()
    GZIPOutputStream(packed).use { it.write(value.toString().toByteArray()) }
    write(TEXT, packed.toByteArray())
  }

  fun send(bytes: ByteArray, length: Int = bytes.size) = write(BYTES, bytes, length)

  @Synchronized
  private fun write(kind: Int, body: ByteArray, length: Int = body.size) {
    val cipher = cipher(Cipher.ENCRYPT_MODE, mine, sent++)
    val message = ByteArray(cipher.getOutputSize(length + 1))
    var size = cipher.update(byteArrayOf(kind.toByte()), 0, 1, message, 0)
    size += cipher.doFinal(body, 0, length, message, size)
    wire.write(message, size)
  }

  fun next(): Message {
    val message = wire.read(SEALED)
    val open = cipher(Cipher.DECRYPT_MODE, theirs, heard++).doFinal(message)
    val body = open.copyOfRange(1, open.size)
    if (open[0].toInt() == BYTES) return Message(null, body)
    val text = GZIPInputStream(ByteArrayInputStream(body)).use { it.readBytes() }.decodeToString()
    return Message(JSONObject(text), body)
  }

  private fun cipher(mode: Int, key: ByteArray, count: Long): Cipher =
    Cipher.getInstance("AES/GCM/NoPadding").apply {
      val nonce = ByteBuffer.allocate(12).putInt(0).putLong(count).array()
      init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
    }

  /** The bare connection. */
  class Wire(socket: Socket) {
    private val input = DataInputStream(BufferedInputStream(socket.getInputStream(), 64 * 1024))
    private val output = socket.getOutputStream()

    fun read(most: Int): ByteArray {
      val length = input.readInt()
      if (length !in 0..most) throw IOException("Too long")
      return ByteArray(length).also(input::readFully)
    }

    fun write(message: ByteArray, size: Int = message.size) {
      output.write(ByteBuffer.allocate(4 + size).putInt(size).put(message, 0, size).array())
    }

    fun json() = JSONObject(read(PLAIN).decodeToString())

    fun say(vararg values: Pair<String, Any>) =
      write(JSONObject().apply { values.forEach { (name, value) -> put(name, value) } }.toString().toByteArray())
  }

  companion object {
    private const val VERSION = 1
    private const val TEXT = 1
    private const val BYTES = 2
    private const val DIGITS = 4

    /** Nobody who has not been recognized may send more. */
    private const val PLAIN = 16 * 1024
    private const val SEALED = 32 * 1024 * 1024

    private val random = SecureRandom()
    private fun nonce() = ByteArray(16).also(random::nextBytes)

    private fun hmac(key: ByteArray, vararg parts: ByteArray): ByteArray = Mac.getInstance("HmacSHA256").run {
      init(SecretKeySpec(key, "HmacSHA256"))
      parts.forEach(::update)
      doFinal()
    }

    private fun text(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)
    private fun JSONObject.bytes(name: String): ByteArray = Base64.decode(getString(name), Base64.DEFAULT)
    private fun check(isTrue: Boolean, problem: String) {
      if (!isTrue) throw IOException(problem)
    }

    private fun proofs(client: String, phone: String, ours: ByteArray, their: ByteArray) =
      arrayOf("$client|$phone|".toByteArray(), ours, their)

    private fun open(wire: Wire, key: ByteArray, client: ByteArray, phone: ByteArray, isPhone: Boolean): Channel {
      val clients = hmac(key, "client key".toByteArray(), client, phone)
      val phones = hmac(key, "phone key".toByteArray(), client, phone)
      return if (isPhone) Channel(wire, phones, clients) else Channel(wire, clients, phones)
    }

    // region On the phone

    /** Recognizes whoever has begun with [hello]. Both prove that they have the key and do not say it. */
    fun recognize(wire: Wire, hello: JSONObject, phone: Peer, key: ByteArray): Channel {
      check(hello.getInt("v") == VERSION && hello.getString("to") == phone.id, "Not for this phone")
      val their = hello.bytes("nonce")
      check(their.size == 16, "A wrong greeting")
      val ours = nonce()
      val about = proofs(hello.getString("id"), phone.id, their, ours)
      wire.say("nonce" to text(ours), "proof" to text(hmac(key, "phone".toByteArray(), *about)))
      val proof = wire.json().bytes("proof")
      check(MessageDigest.isEqual(proof, hmac(key, "client".toByteArray(), *about)), "Not the device we know")
      return open(wire, key, their, ours, isPhone = true)
    }

    /**
     * Meets a new device. It shows a code, and the user types it here. The two compare it digit by
     * digit, each side promising its digit before it sees the other: whoever stands between them has
     * one chance in ten thousand, and learns nothing to try again with.
     */
    fun meet(wire: Wire, hello: JSONObject, phone: Peer, askCode: () -> String): ByteArray {
      check(hello.getInt("v") == VERSION, "Another version")
      val their = hello.bytes("key")
      val pair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec(CURVE)) }.generateKeyPair()
      val ours = point(pair.public as ECPublicKey)
      wire.say("id" to phone.id, "name" to phone.name, "key" to text(ours))
      val talk = talk(hello.getString("id"), phone.id, their, ours)
      val key = hmac(agree(pair.private, their), "holy".toByteArray(), talk)
      val code = askCode()
      check(code.length == DIGITS, "Not a code")
      code.forEachIndexed { place, digit ->
        val promised = wire.json().bytes("promise")
        val own = nonce()
        wire.say("promise" to text(promise("phone", own, talk, place, digit)))
        val told = wire.json().bytes("nonce")
        val isRight = told.size == 16 && MessageDigest.isEqual(promised, promise("client", told, talk, place, digit))
        check(isRight, "Another code")
        wire.say("nonce" to text(own))
      }
      val proof = wire.json().bytes("proof")
      check(MessageDigest.isEqual(proof, hmac(key, "client".toByteArray())), "Another key")
      wire.say("proof" to text(hmac(key, "phone".toByteArray())))
      return key
    }

    // endregion

    // region On the television

    fun greet(wire: Wire, id: String, phone: String, key: ByteArray): Channel {
      val ours = nonce()
      wire.say("v" to VERSION, "id" to id, "to" to phone, "nonce" to text(ours))
      val answer = wire.json()
      val their = answer.bytes("nonce")
      val about = proofs(id, phone, ours, their)
      val isKnown = MessageDigest.isEqual(answer.bytes("proof"), hmac(key, "phone".toByteArray(), *about))
      check(isKnown, "Not the phone we know")
      wire.say("proof" to text(hmac(key, "client".toByteArray(), *about)))
      return open(wire, key, ours, their, isPhone = false)
    }

    fun introduce(wire: Wire, self: Peer, onCode: (String) -> Unit): Pair<Peer, ByteArray> {
      val pair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec(CURVE)) }.generateKeyPair()
      val ours = point(pair.public as ECPublicKey)
      wire.say(
        "v" to VERSION, "link" to true, "id" to self.id, "name" to self.name, "kind" to self.kind, "key" to text(ours),
      )
      val answer = wire.json()
      val their = answer.bytes("key")
      val phone = Peer(answer.getString("id"), answer.optString("name"), "phone")
      val talk = talk(self.id, phone.id, ours, their)
      val key = hmac(agree(pair.private, their), "holy".toByteArray(), talk)
      val code = List(DIGITS) { random.nextInt(10) }.joinToString("")
      onCode(code)
      code.forEachIndexed { place, digit ->
        val own = nonce()
        wire.say("promise" to text(promise("client", own, talk, place, digit)))
        val promised = wire.json().bytes("promise")
        wire.say("nonce" to text(own))
        val told = wire.json().bytes("nonce")
        val isRight = told.size == 16 && MessageDigest.isEqual(promised, promise("phone", told, talk, place, digit))
        check(isRight, "Another code")
      }
      // Now both know that nobody stands between them.
      wire.say("proof" to text(hmac(key, "client".toByteArray())))
      check(MessageDigest.isEqual(wire.json().bytes("proof"), hmac(key, "phone".toByteArray())), "Another key")
      return phone to key
    }

    // endregion

    private fun promise(side: String, nonce: ByteArray, talk: ByteArray, place: Int, digit: Char) =
      hmac(nonce, side.toByteArray(), talk, "$place$digit".toByteArray())

    private fun talk(client: String, phone: String, clients: ByteArray, phones: ByteArray): ByteArray =
      MessageDigest.getInstance("SHA-256").run {
        update("$client|$phone|".toByteArray())
        update(clients)
        digest(phones)
      }

    private const val CURVE = "secp256r1"

    /** 4, x and y: the way every other language writes such a key. */
    private fun point(key: ECPublicKey): ByteArray =
      byteArrayOf(4) + side(key.w.affineX) + side(key.w.affineY)

    private fun side(number: BigInteger): ByteArray {
      val bytes = number.toByteArray()
      return if (bytes.size > 32) bytes.copyOfRange(bytes.size - 32, bytes.size) else ByteArray(32 - bytes.size) + bytes
    }

    private fun agree(own: java.security.PrivateKey, their: ByteArray): ByteArray {
      check(their.size == 65 && their[0].toInt() == 4, "Not a key")
      val curve = AlgorithmParameters.getInstance("EC")
        .apply { init(ECGenParameterSpec(CURVE)) }
        .getParameterSpec(ECParameterSpec::class.java)
      val x = BigInteger(1, their.copyOfRange(1, 33))
      val y = BigInteger(1, their.copyOfRange(33, 65))
      // A point outside the curve would give the secret away.
      val prime = (curve.curve.field as java.security.spec.ECFieldFp).p
      val isOnCurve = y.modPow(BigInteger.valueOf(2), prime) ==
        (x.pow(3) + curve.curve.a * x + curve.curve.b).mod(prime)
      check(isOnCurve && x < prime && y < prime, "Not a key")
      val public = KeyFactory.getInstance("EC").generatePublic(ECPublicKeySpec(ECPoint(x, y), curve))
      return KeyAgreement.getInstance("ECDH").run {
        init(own)
        doPhase(public, true)
        generateSecret()
      }
    }
  }
}
