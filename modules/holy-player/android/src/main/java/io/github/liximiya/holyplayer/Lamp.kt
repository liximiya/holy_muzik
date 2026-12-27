package io.github.liximiya.holyplayer

import android.graphics.Bitmap
import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PointF
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import android.graphics.RuntimeShader
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.annotation.RequiresApi
import java.nio.ByteBuffer
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.random.Random

/** Everything about a ring of light at one moment. Lengths are in pixels. */
internal class Glow {
  var x = 0f
  var y = 0f
  var radiusX = 1f
  var radiusY = 1f
  var thickness = 1f

  /** How far the light spreads around the ring. */
  var reach = 1f

  /** How far down it falls on whatever is under the ring. 0 = on nothing. */
  var fall = 0f

  var tint = Color.WHITE

  /** 0 = put out, 1 = burning. */
  var lit = 1f

  /** 0…1, the hit of the bass. */
  var level = 0f

  /** 0…1, how much of the ring has already been drawn. */
  var birth = 1f

  /** Seconds, for the light running along the ring. */
  var time = 0f

  /** Where on the ring the spark is, in radians, and how bright it is. */
  var spark = 0f
  var trail = 0f
}

/** Something that can draw a ring of light over a picture. */
internal interface Lamp {
  fun draw(canvas: Canvas, glow: Glow, width: Int, height: Int)
}

/** The light is calculated for every pixel by the graphics chip. */
@RequiresApi(Build.VERSION_CODES.TIRAMISU)
internal class ShaderLamp : Lamp {
  private val shader = RuntimeShader(LIGHT)
  private val paint = Paint().also {
    it.shader = shader
    it.blendMode = BlendMode.PLUS
  }

  override fun draw(canvas: Canvas, glow: Glow, width: Int, height: Int) {
    shader.setFloatUniform("ring", glow.x, glow.y, glow.radiusX, glow.radiusY)
    shader.setFloatUniform("width", glow.thickness)
    shader.setFloatUniform("reach", glow.reach)
    shader.setFloatUniform("fall", glow.fall)
    shader.setFloatUniform("lit", glow.lit)
    shader.setFloatUniform("level", glow.level)
    shader.setFloatUniform("birth", glow.birth)
    shader.setFloatUniform("time", glow.time)
    shader.setFloatUniform("spark", glow.spark)
    shader.setFloatUniform("trail", glow.trail)
    shader.setFloatUniform(
      "tint",
      Color.red(glow.tint) / 255f,
      Color.green(glow.tint) / 255f,
      Color.blue(glow.tint) / 255f,
    )
    canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), paint)
  }

  private companion object {
    const val LIGHT = """
      uniform float4 ring;
      uniform float width;
      uniform float reach;
      uniform float fall;
      uniform float lit;
      uniform float level;
      uniform float birth;
      uniform float time;
      uniform float spark;
      uniform float trail;
      uniform float3 tint;

      float noise(float2 p) {
        return fract(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453);
      }

      // The point of the ring nearest to `p` in one quarter of it, found in three steps.
      float2 nearest(float2 p, float2 r) {
        float2 t = float2(0.7071);
        float c = r.x * r.x - r.y * r.y;
        for (int i = 0; i < 3; i++) {
          float2 e = c * float2(t.x * t.x * t.x / r.x, -t.y * t.y * t.y / r.y);
          float2 q = p - e;
          t = normalize(clamp((q * (length(r * t - e) / max(length(q), 0.0001)) + e) / r, 0.0, 1.0) + 0.00001);
        }
        return r * t;
      }

      // Goes down to nothing before the view ends, so the view has no visible borders.
      float spread(float d) {
        float part = d / (reach * 1.2);
        float rest = max(0.0, 1.0 - part * part);
        return rest * rest * (exp(-d / (width * 1.15)) * 0.62 +
          exp(-d / (reach * 0.24)) * (0.25 + 0.24 * level) +
          exp(-d / (reach * 0.80)) * (0.12 + 0.15 * level));
      }

      half4 main(float2 p) {
        float2 q = p - ring.xy;
        float2 r = ring.zw;
        float2 a = abs(q);
        float2 n = nearest(a, r);
        float d = length(a - n);

        float angle = atan(q.y / r.y, q.x / r.x);
        float front = 0.5 + 0.5 * sin(angle);
        // In the middle all angles meet, so there nothing may depend on them.
        float rim = smoothstep(0.35, 1.0, length(q / r));

        // The ring is drawn from its nearest point to both sides.
        float turn = angle - 1.5708;
        float away = abs(atan(sin(turn), cos(turn))) / 3.1416;
        float drawn = mix(birth, smoothstep(birth * 1.18, birth * 1.18 - 0.18, away), rim);

        // The spark and its tail, which fades along a third of the ring. The light around it begins
        // even softer than the spark: a sharp edge in the air would look like a blade.
        float since = mod(spark - angle, 6.2832);
        float tail = trail * rim * exp(-since * 1.9) * mix(0.55, 1.0, front);
        float comet = 1.35 * tail * smoothstep(0.0, 0.32, since);
        float air = 2.35 * tail * smoothstep(0.0, 0.90, since);

        float flow = 0.5 + 0.5 * sin(angle * 2.0 - time * 0.9 + 1.3 * sin(angle + time * 0.37));
        float w = width * mix(0.42, 1.0, front) * (1.0 + 0.10 * level + 0.75 * comet);
        float core = smoothstep(w * 0.5 + 1.0, w * 0.5 - 1.0, d);

        // Both arcs shine, the near one brighter. The far one is the same point mirrored:
        // this way their sum has no creases.
        float power = lit * (0.62 + 0.38 * level);
        float other = length(a - n * float2(1.0, -1.0));
        float glow = q.y > 0.0 ? spread(d) + 0.65 * spread(other) : 0.65 * spread(d) + spread(other);
        glow *= 1.0 + 0.50 * (flow - 0.5) * rim + 1.9 * air;

        // A thin flare at both ends, as in a lens.
        float past = max(0.0, a.x - r.x);
        float left = past / (reach * 1.2);
        glow += 0.30 * exp(-a.y / (width * 0.30) - past / (reach * 0.30)) *
          smoothstep(r.x * 0.9, r.x, a.x) * max(0.0, 1.0 - left * left);

        float3 hot = mix(tint, float3(1.0), clamp(0.40 + 0.45 * front * (0.60 + 0.40 * flow) + comet, 0.0, 1.0));
        float3 light = hot * core * min(1.0, mix(0.50, 0.90, front) + comet) * mix(0.30, 1.0, lit);
        light += tint * glow * power * (1.0 - core * 0.8);

        // What stands under the ring is lit from above.
        if (fall > 0.0) {
          float below = clamp((q.y - r.y * 0.4) / fall, 0.0, 1.0);
          float side = q.x / (r.x * 1.55);
          float edge = q.x / (r.x + reach * 1.2);
          edge = max(0.0, 1.0 - edge * edge) * (1.0 - below);
          light += tint * smoothstep(0.0, 0.10, below) * exp(-below * 2.2 - side * side * 1.6) *
            edge * edge * 0.46 * power;
        }

        light *= drawn;
        // A grain finer than one step of brightness hides the bands of a smooth gradient.
        light += (noise(p + fract(time)) - 0.5) * 0.0063 * step(0.004, max(light.r, max(light.g, light.b)));
        light = clamp(light, 0.0, 1.0);
        return half4(half3(light), half(max(light.r, max(light.g, light.b))));
      }
    """
  }
}

/**
 * The same light painted once and then only made brighter and dimmer: for phones without
 * programmable shaders, for weak ones, and for home screen widgets.
 *
 * On a weak phone it takes a while to paint. A page does not wait for that: it gives [whenPainted],
 * and until then nothing is drawn.
 */
internal class PaintedLamp(
  private val hasRing: Boolean = true,
  private val whenPainted: (() -> Unit)? = null,
) : Lamp {
  private var shape: Shape? = null
  private var light: Light? = null
  private var spot: Bitmap? = null
  private val place = RectF()
  private val paint = Paint(Paint.FILTER_BITMAP_FLAG).also {
    it.xfermode = PorterDuffXfermode(PorterDuff.Mode.ADD)
  }

  override fun draw(canvas: Canvas, glow: Glow, width: Int, height: Int) {
    if (width <= 0 || height <= 0) return
    val wanted = Shape(
      width, height, glow.x, glow.y, glow.radiusX, glow.radiusY, glow.thickness, glow.reach, glow.fall,
    )
    if (wanted != shape) {
      shape = wanted
      prepare(wanted)
    }
    val light = light ?: return
    val power = glow.lit * (0.62f + 0.38f * glow.level) * glow.birth
    place.set(0f, 0f, width.toFloat(), height.toFloat())
    val (calm, beat) = light.air
    canvas.drawBitmap(calm, null, place, colour(glow.tint, power))
    canvas.drawBitmap(beat, null, place, colour(glow.tint, power * glow.level))
    val (coloured, hot) = light.ring ?: return
    val x = glow.x - coloured.width / 2f
    val y = glow.y - coloured.height / 2f
    val bright = (0.30f + 0.70f * glow.lit) * glow.birth
    canvas.drawBitmap(coloured, x, y, colour(glow.tint, bright))
    canvas.drawBitmap(hot, x, y, colour(Color.WHITE, bright))
    if (glow.trail > 0.02f) spark(canvas, glow)
  }

  private fun colour(color: Int, opacity: Float): Paint = paint.also {
    it.color = color
    it.alpha = (255 * opacity).toInt().coerceIn(0, 255)
  }

  private fun prepare(wanted: Shape) {
    if (whenPainted == null) {
      light = Light(wanted, hasRing)
      return
    }
    painter.execute {
      val painted = Light(wanted, hasRing)
      main.post {
        if (shape == wanted) {
          light = painted
          whenPainted()
        }
      }
    }
  }

  /** The spark running along the ring, and its tail: the same small light painted a few times. */
  private fun spark(canvas: Canvas, glow: Glow) {
    val light = spot ?: spot().also { spot = it }
    for (i in 0 until 14) {
      val angle = glow.spark - i * 0.085f
      val front = 0.5f + 0.5f * sin(angle)
      val size = glow.thickness * (3.2f + 2.6f * front) * (1 - i / 18f)
      val x = glow.x + glow.radiusX * cos(angle)
      val y = glow.y + glow.radiusY * sin(angle)
      place.set(x - size, y - size, x + size, y + size)
      val opacity = glow.trail * glow.lit * (1 - i / 14f) * (0.25f + 0.30f * front)
      canvas.drawBitmap(light, null, place, colour(glow.tint, opacity))
    }
  }

  private fun spot(): Bitmap {
    val side = 48
    val pixels = ByteArray(side * side)
    for (row in 0 until side) {
      for (column in 0 until side) {
        val far = hypot(column + 0.5f - side / 2f, row + 0.5f - side / 2f) / (side / 2f)
        val rest = maxOf(0f, 1 - far * far)
        pixels[row * side + column] = (255 * rest * rest * exp(-far * 2.4f)).toInt().toByte()
      }
    }
    return mask(pixels, side, side)
  }

  /** Everything the painted light depends on. Its colour and its strength are only given to it when it is drawn. */
  private data class Shape(
    val width: Int,
    val height: Int,
    val x: Float,
    val y: Float,
    val radiusX: Float,
    val radiusY: Float,
    val thickness: Float,
    val reach: Float,
    val fall: Float,
  ) {
    /** The same three steps to the nearest point of the ring as in the shader. */
    fun nearest(dx: Float, dy: Float, found: PointF) {
      val x = abs(dx)
      val y = abs(dy)
      var tx = 0.7071f
      var ty = 0.7071f
      val c = radiusX * radiusX - radiusY * radiusY
      repeat(3) {
        val ex = c * tx * tx * tx / radiusX
        val ey = -c * ty * ty * ty / radiusY
        val scale = hypot(radiusX * tx - ex, radiusY * ty - ey) / maxOf(hypot(x - ex, y - ey), 0.0001f)
        tx = (((x - ex) * scale + ex) / radiusX).coerceIn(0f, 1f) + 0.00001f
        ty = (((y - ey) * scale + ey) / radiusY).coerceIn(0f, 1f) + 0.00001f
        val length = hypot(tx, ty)
        tx /= length
        ty /= length
      }
      found.set(radiusX * tx, radiusY * ty)
    }
  }

  /** The pictures the light consists of, without any colour. */
  private class Light(private val shape: Shape, hasRing: Boolean) {
    /** The light around the ring: what always shines, and what the beat adds to it. */
    val air = air()

    /** The bright line itself: how much of it has the colour of the light, and how much is white-hot. */
    val ring = if (hasRing) ring() else null

    /**
     * There is nothing sharp in it, so it is small and stretched. Usually both sides are the same
     * and one is enough.
     */
    private fun air(): Pair<Bitmap, Bitmap> {
      val grain = (shape.thickness / 2).toInt().coerceIn(1, 4)
      val columns = maxOf(1, shape.width / grain)
      val rows = maxOf(1, shape.height / grain)
      val isEven = abs(shape.x - shape.width / 2f) < 1f
      val steady = ByteArray(columns * rows)
      val pulsing = ByteArray(columns * rows)
      val random = Random(1)
      val point = PointF()
      val end = shape.reach * 1.2f
      for (row in 0 until rows) {
        val dy = (row + 0.5f) * shape.height / rows - shape.y
        val y = abs(dy)
        for (column in 0 until if (isEven) (columns + 1) / 2 else columns) {
          val x = abs((column + 0.5f) * shape.width / columns - shape.x)
          shape.nearest(x, y, point)
          val near = hypot(x - point.x, y - point.y)
          val far = hypot(x - point.x, y + point.y)
          val nearPart = if (dy > 0) 1f else 0.65f
          val farPart = if (dy > 0) 0.65f else 1f

          fun soft(distance: Float, narrow: Float, middle: Float, wide: Float): Float {
            if (distance >= end) return 0f
            val rest = 1 - (distance / end) * (distance / end)
            return rest * rest * (
              (if (narrow > 0) narrow * exp(-distance / (shape.thickness * 1.15f)) else 0f) +
                middle * exp(-distance / (shape.reach * 0.24f)) +
                wide * exp(-distance / (shape.reach * 0.80f))
              )
          }
          var light = nearPart * soft(near, 0.62f, 0.25f, 0.12f) + farPart * soft(far, 0.62f, 0.25f, 0.12f)
          val beat = nearPart * soft(near, 0f, 0.24f, 0.15f) + farPart * soft(far, 0f, 0.24f, 0.15f)
          val past = maxOf(0f, x - shape.radiusX)
          if (x > shape.radiusX * 0.9f && past < end) {
            light += 0.30f * exp(-y / maxOf(shape.thickness * 0.30f, grain.toFloat()) - past / (shape.reach * 0.30f)) *
              smooth(shape.radiusX * 0.9f, shape.radiusX, x) * (1 - (past / end) * (past / end))
          }
          val below = if (shape.fall > 0) (dy - shape.radiusY * 0.4f) / shape.fall else 0f
          if (below > 0 && below < 1) {
            val side = x / (shape.radiusX * 1.55f)
            val edge = x / (shape.radiusX + end)
            val rest = maxOf(0f, 1 - edge * edge) * (1 - below)
            light += 0.46f * smooth(0f, 0.10f, below) * exp(-below * 2.2f - side * side * 1.6f) * rest * rest
          }
          // Less than one step of noise hides the bands of a smooth gradient.
          val noise = random.nextFloat() - 0.5f
          val value = (light * 255 + noise).toInt().coerceIn(0, 255).toByte()
          val added = (beat * 255 + noise).toInt().coerceIn(0, 255).toByte()
          steady[row * columns + column] = value
          pulsing[row * columns + column] = added
          if (isEven) {
            steady[row * columns + columns - 1 - column] = value
            pulsing[row * columns + columns - 1 - column] = added
          }
        }
      }
      return mask(steady, columns, rows) to mask(pulsing, columns, rows)
    }

    /** Sharp, so it is painted at its full size. */
    private fun ring(): Pair<Bitmap, Bitmap> {
      val margin = shape.thickness * 2
      val width = (2 * (shape.radiusX + margin)).toInt().coerceAtLeast(1)
      val height = (2 * (shape.radiusY + margin)).toInt().coerceAtLeast(1)
      val coloured = ByteArray(width * height)
      val hot = ByteArray(width * height)
      val point = PointF()
      for (row in 0 until height) {
        for (column in 0 until width) {
          val dx = column + 0.5f - width / 2f
          val dy = row + 0.5f - height / 2f
          // Most of the picture is empty, and this is enough to know it.
          val off = abs(hypot(dx / shape.radiusX, dy / shape.radiusY) - 1) * minOf(shape.radiusX, shape.radiusY)
          if (off > shape.thickness / 2 + 1) continue
          val front = 0.5f + 0.5f * sin(atan2(dy / shape.radiusY, dx / shape.radiusX))
          val w = shape.thickness * (0.42f + 0.58f * front)
          shape.nearest(dx, dy, point)
          val distance = hypot(abs(dx) - point.x, abs(dy) - point.y)
          val core = 255 * smooth(w * 0.5f + 1f, w * 0.5f - 1f, distance) * (0.58f + 0.42f * front)
          val white = 0.55f + 0.40f * front
          coloured[row * width + column] = (core * (1 - white)).toInt().toByte()
          hot[row * width + column] = (core * white).toInt().toByte()
        }
      }
      return mask(coloured, width, height) to mask(hot, width, height)
    }

    private fun smooth(from: Float, to: Float, value: Float): Float {
      val t = ((value - from) / (to - from)).coerceIn(0f, 1f)
      return t * t * (3 - 2 * t)
    }
  }

  private companion object {
    val main = Handler(Looper.getMainLooper())
    val painter = Executors.newSingleThreadExecutor { task ->
      Thread(task, "holy-lamp").apply { priority = Thread.NORM_PRIORITY - 1 }
    }

    fun mask(pixels: ByteArray, columns: Int, rows: Int): Bitmap =
      Bitmap.createBitmap(columns, rows, Bitmap.Config.ALPHA_8).also { bitmap ->
        // Rows of a bitmap may be longer than its width.
        val stride = bitmap.rowBytes
        val padded = ByteArray(stride * rows)
        for (row in 0 until rows) System.arraycopy(pixels, row * columns, padded, row * stride, columns)
        bitmap.copyPixelsFromBuffer(ByteBuffer.wrap(padded))
      }
  }
}

/** A calm wave for when there is no music to follow: one breath in about six seconds. */
internal fun breath(time: Float): Float = 0.30f + 0.22f * sin(time * 2 * PI.toFloat() / 6f)
