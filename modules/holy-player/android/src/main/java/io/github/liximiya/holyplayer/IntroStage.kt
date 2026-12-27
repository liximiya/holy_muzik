package io.github.liximiya.holyplayer

import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Where everything in the intro is at a moment. The metal is a film made in advance; the light is
 * calculated here and follows the same clock. Lengths are parts of the side of the film,
 * the middle of the screen is zero.
 */
internal class IntroStage {
  /** The place of the film: the shift, the size and the brightness. */
  val body = floatArrayOf(0f, 0f, 1f, 1f)
  /** The halo: its middle and both radii. */
  val ring = FloatArray(4)
  /** Half the thickness of the halo and its strength. */
  val tube = FloatArray(2)
  /** The halo as a gate to the app: how open it is, the mist in it and the strength of the glow. */
  val gate = FloatArray(3)
  /** The light inside the wings, and the rays that come from it: their strength and length. */
  val source = FloatArray(2)
  val rays = FloatArray(2)
  /** Sparks fly from here; then how long ago and how bright. */
  val burst = FloatArray(4)
  /** The point we fly to, and how much closer it is already. */
  val fly = FloatArray(3)

  /** [gone] runs from zero to one while we fly through the halo; [width] and [height] are half the screen. */
  fun at(time: Float, gone: Float, width: Float, height: Float) {
    // The camera slowly comes closer, also while the sign waits for the app.
    val near = .94f + .06f * smooth(time, 0f, .8f) + .03f * (1 - exp(-max(0f, time - .8f) * .35f))
    val grow = .68f + .32f * spring(time - OPEN + .03f, 9.5f, .62f)
    val size = max(spring(time - OPEN - .27f, 12.5f, .58f), .02f)
    val born = smooth(time, OPEN + .27f, OPEN + .33f)
    val unit = scaleAt(HALO * grow) * grow * near
    var x = 0f
    var y = heightOf(HALO * grow) * near + LOWER
    var long = .36f * unit * size
    var short = long * (.2917f + .7083f * (1 - smooth(time, OPEN + .27f, OPEN + .47f)))
    var thick = .034f * unit * (.35f + .65f * size.coerceAtMost(1f)) * born
    val flare = if (time > OPEN + .45f) .9f * exp(-(time - OPEN - .45f) * 7) else 0f
    var power = 14 * born * (1 + flare) * (1 + .05f * sin(time * 5.1f))
    var closer = 1f
    set(body, 0f, LOWER, near, 1f)
    set(gate, 0f, 0f, GLOW)

    if (gone > 0) {
      val far = hypot(width, height) * 1.3f
      closer = exp(ln(far / long) * gone.pow(1.7f))
      val flat = smooth(gone, 0f, .5f)
      short = long * closer * (short / long * (1 - flat) + flat)
      long *= closer
      val middle = smooth(gone, 0f, .72f)
      x *= 1 - middle
      y *= 1 - middle
      thick *= closer.pow(.3f)
      power *= 1 - .55f * smooth(gone, .45f, 1f)
      set(body, 0f, LOWER - .55f * gone * gone, near * (1 + 1.1f * gone * gone), 1 - smooth(gone, .25f, .85f))
      set(gate, smooth(gone, .04f, .2f), 3.2f * (1 - smooth(gone, .1f, .66f)).pow(1.5f), GLOW)
    }

    set(ring, x, y, long, short)
    set(tube, max(thick, 1e-4f), power)
    val flash = exp(-max(0f, time - OPEN - .05f) * 5.5f) * smooth(time, OPEN - .06f, OPEN + .05f)
    set(source, 0f, heightOf((.80f + .185f * smooth(time, OPEN + .09f, OPEN + .33f)) * grow) * near + LOWER)
    set(rays, .42f * flash, .8f + .15f * smooth(time, OPEN, OPEN + .4f))
    set(burst, 0f, heightOf(.55f * grow) * near + LOWER, time - OPEN - .02f, 1 - smooth(gone, .3f, .9f))
    set(fly, x, y, closer.pow(.8f))
  }

  private fun set(target: FloatArray, vararg values: Float) = values.copyInto(target)

  companion object {
    /** The moment when the wings open. */
    const val OPEN = .5f
    /** From here on the sign is ready and may wait for the app. */
    const val WHOLE = 1.8f
    /** How long it takes to fly through the halo, in seconds. */
    const val FLIGHT = .7f
    /** The side of the film on the screen, in dp. The picture of the splash screen is cut from it. */
    const val SIDE = 384f

    private const val GLOW = .55f
    /** The folded sign is a little higher than the middle; this puts it back. */
    private const val LOWER = -.0112f
    /** Where the metal flashes when the light runs over it: the place, the moment and the size. */
    private val GLINTS = listOf(
      floatArrayOf(-.213f, .054f, 1.31f, .085f),
      floatArrayOf(-.162f, -.021f, 1.35f, .055f),
      floatArrayOf(.012f, -.021f, 1.38f, .06f),
      floatArrayOf(.213f, .021f, 1.43f, .075f),
      floatArrayOf(.196f, .088f, 1.52f, .1f),
    )
    private const val HALO = .985f
    /** The camera of the film: how high and how far it is, where it looks and how long its lens is. */
    private const val EYE = .4f
    private const val FAR = 9f
    private const val LOOK = -.02f
    private const val LENS = 85f / 36f
    /** The plug stands a little in front of the wings. */
    private const val AXIS = .34f

    fun smooth(value: Float, from: Float, to: Float): Float {
      val x = ((value - from) / (to - from)).coerceIn(0f, 1f)
      return x * x * (3 - 2 * x)
    }

    /** From zero to one with a little too much on the way. */
    fun spring(time: Float, speed: Float, damping: Float): Float {
      if (time <= 0) return 0f
      val turn = speed * sqrt(1 - damping * damping)
      return 1 - exp(-damping * speed * time) * (cos(turn * time) + damping * speed / turn * sin(turn * time))
    }

    private val length = hypot(EYE - LOOK, FAR)
    private val backY = (EYE - LOOK) / length
    private val backZ = FAR / length

    /** How large a thing of the size one is on the film at this height above the middle of the plug. */
    private fun scaleAt(y: Float) = LENS / -((y - EYE) * backY + (AXIS - FAR) * backZ)
    private fun heightOf(y: Float) = ((y - EYE) * backZ - (AXIS - FAR) * backY) * scaleAt(y)

    /**
     * The sparks: the angle, speed, drag and size, then the delay, life, lift and colour. A size less
     * than zero is a star. A drag less than zero is a mote that rises from the halo again and again;
     * without a drag it is a glint, and instead of the angle and the speed it has a place.
     */
    fun sparks(): List<FloatArray> {
      var seed = 7L
      fun any(from: Float, to: Float): Float {
        seed = (seed * 1664525 + 1013904223) and 0xffffffffL
        return from + (to - from) * (seed shr 8) / 16777216f
      }
      val burst = List(90) { index ->
        val isStar = index % 5 == 0
        val angle = if (index % 4 != 0) any(-.35f, 3.49f) else any(0f, 6.283f)
        val speed = any(.5f, 2.9f) * if (isStar) 1.15f else 1f
        val drag = any(3.2f, 6f)
        val size = if (isStar) -any(.02f, .046f) else any(.007f, .019f)
        floatArrayOf(angle, speed, drag, size, any(-.01f, .1f), any(.45f, 1.25f), any(-.03f, .05f), any(0f, 1f))
      }
      val motes = List(16) { index ->
        val rise = any(.05f, .12f)
        val size = any(.006f, .014f)
        val delay = .65f + any(0f, 1.6f)
        floatArrayOf(index * 2.4f, rise, -1f, size, delay, any(1.3f, 2.2f), any(.01f, .03f), any(0f, .5f))
      }
      val glints = GLINTS.map { (x, y, at, size) -> floatArrayOf(x, y, 0f, -size, at - .2f - OPEN - .02f, .4f, 0f, .8f) }
      return burst + motes + glints
    }
  }
}
