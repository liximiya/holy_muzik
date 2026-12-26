package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.ViewParent
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext

/**
 * What lies behind glass. Everything inside is recorded once more, so that a [GlassView] standing
 * beside it can draw the same thing bent and blurred.
 */
internal class GlassTargetView(context: Context, appContext: AppContext) : ZoneView(context, appContext) {
  /** Everything but the living colour, which glass paints by itself: see [show]. */
  val node: RenderNode? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) RenderNode("behind glass") else null
  private val panes = mutableSetOf<GlassView>()
  private val curtains = mutableSetOf<CurtainView>()
  private val margin = NEAR * resources.displayMetrics.density
  private val changed = RectF()
  private var isRecording = false
  private var shownAt = 0L

  /** The living colour the page lies on, if it has one. */
  val colour: AuraView? get() = getChildAt(0) as? AuraView

  init {
    clipChildren = false
  }

  fun add(pane: GlassView) {
    panes += pane
  }

  fun remove(pane: GlassView) {
    panes -= pane
  }

  fun add(curtain: CurtainView) {
    curtains += curtain
  }

  fun remove(curtain: CurtainView) {
    curtains -= curtain
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (node == null || panes.isEmpty() || !canvas.isHardwareAccelerated || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      super.dispatchDraw(canvas)
      return
    }
    colour?.let { super.drawChild(canvas, it, drawingTime) }
    node.setPosition(0, 0, width, height)
    val record = node.beginRecording(width, height)
    isRecording = true
    try {
      super.dispatchDraw(record)
    } finally {
      isRecording = false
      node.endRecording()
    }
    canvas.drawRenderNode(node)
  }

  override fun drawChild(canvas: Canvas, child: View, drawingTime: Long): Boolean =
    if (isRecording && child === colour) false else super.drawChild(canvas, child, drawingTime)

  /** Draws the page as it is now for a glass over it. */
  @RequiresApi(Build.VERSION_CODES.S)
  fun show(canvas: Canvas) {
    colour?.let {
      canvas.save()
      canvas.translate(it.left.toFloat(), it.top.toFloat())
      it.paint(canvas)
      canvas.restore()
    }
    node?.let(canvas::drawRenderNode)
  }

  override fun onDescendantInvalidated(child: View, target: View) {
    super.onDescendantInvalidated(child, target)
    if (panes.isEmpty() && curtains.isEmpty()) return
    val living = colour
    if (living != null && target.parent === living) {
      // It flows so slowly that melted once more a few pictures of it a second are enough.
      val now = SystemClock.uptimeMillis()
      if (!living.isChanging && now - shownAt < CALM) return
      shownAt = now
      curtains.forEach(Decoration::repaint)
      panes.forEach(Decoration::repaint)
      return
    }
    val isFound = locate(target)
    for (pane in panes) if (!isFound || pane.isOver(changed)) pane.repaint()
  }

  /** Where the change is. What moves may have just left the glass, so a little more is taken. */
  private fun locate(target: View): Boolean {
    var x = 0f
    var y = 0f
    var view = target
    while (view !== this) {
      val parent = view.parent as? View ?: return false
      x += view.left + view.translationX - parent.scrollX
      y += view.top + view.translationY - parent.scrollY
      view = parent
    }
    changed.set(x - margin, y - margin, x + target.width + margin, y + target.height + margin)
    return true
  }

  private companion object {
    /** In points. */
    const val NEAR = 48f

    /** Between two pictures of the living colour in glass, in milliseconds. */
    const val CALM = 150L
  }
}

/**
 * A piece of glass: light runs along its edge, and on a strong phone it bends and melts what is
 * behind it, as a thick lens does. Elsewhere it is clear glass lying on colour, which costs nothing.
 */
internal class GlassView(context: Context, appContext: AppContext) :
  Decoration(context, appContext), ViewTreeObserver.OnPreDrawListener {

  // Set from JavaScript, in points.
  var radius = 24f

  /** The panel stands on the edge of the screen: its lower corners are square. */
  var isStanding = false

  /** Shows what is behind it. */
  var isReal = false

  /** How far what is behind is melted. */
  var blur = 14f

  /** The colour of the glass itself; its opacity is how much of it there is. */
  var tint = Color.TRANSPARENT

  /** How milky it is, 0…1. */
  var milk = 0.12f

  /** How bright its edge is, 0…1. */
  var rim = 1f

  private val density = resources.displayMetrics.density
  private val milkPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG)
  private val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val tintPaint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val frame = RectF()
  private val path = Path()

  private var target: GlassTargetView? = null
  private var lens: Any? = null
  private val place = FloatArray(2)
  private var shownX = Float.NaN
  private var shownY = Float.NaN

  /** Called after JavaScript has changed something. */
  fun update() {
    connect()
    prepare()
    repaint()
  }

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    prepare()
  }

  private fun prepare() {
    if (width == 0 || height == 0) return
    val w = width.toFloat()
    val h = height.toFloat()
    milkPaint.shader = LinearGradient(
      0f, 0f, 0f, h,
      intArrayOf(white(milk * 1.45f), white(milk * 0.75f), white(milk * 0.95f)),
      floatArrayOf(0f, 0.55f, 1f),
      Shader.TileMode.CLAMP,
    )
    // Lit from above on the left; the far corner catches what has gone through the glass.
    val slope = minOf(w, h * 2.2f)
    rimPaint.shader = LinearGradient(
      w / 2 - slope / 2, 0f, w / 2 + slope / 2, h,
      intArrayOf(white(0.62f * rim), white(0.20f * rim), white(0.09f * rim), white(0.34f * rim)),
      floatArrayOf(0f, 0.34f, 0.66f, 1f),
      Shader.TileMode.CLAMP,
    )
    rimPaint.strokeWidth = maxOf(1f, density * 0.9f)
    tintPaint.color = tint
  }

  private fun white(alpha: Float) = Color.argb((255 * alpha.coerceIn(0f, 1f)).toInt(), 255, 255, 255)

  override fun paint(canvas: Canvas) {
    if (width == 0 || height == 0) return
    val round = minOf(radius * density, minOf(width, height) / 2f)
    // A standing panel simply continues below the screen.
    val bottom = if (isStanding) height + round * 2 else height.toFloat()
    val behind = target
    var isTinted = false
    if (behind != null && canvas.isHardwareAccelerated && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      isTinted = drawBehind(canvas, behind, round, bottom)
    }
    frame.set(0f, 0f, width.toFloat(), bottom)
    if (!isTinted && Color.alpha(tint) > 0) canvas.drawRoundRect(frame, round, round, tintPaint)
    if (milk > 0) canvas.drawRoundRect(frame, round, round, milkPaint)
    if (rim > 0) {
      val half = rimPaint.strokeWidth / 2
      frame.inset(half, half)
      canvas.drawRoundRect(frame, round - half, round - half, rimPaint)
    }
  }

  /** Returns true if the colour of the glass has been taken care of. */
  @RequiresApi(Build.VERSION_CODES.S)
  private fun drawBehind(canvas: Canvas, behind: GlassTargetView, round: Float, bottom: Float): Boolean {
    if (behind.node?.hasDisplayList() != true) return false
    val lens = lens as? Lens ?: Lens().also { lens = it }
    offsetTo(behind)
    shownX = place[0]
    shownY = place[1]
    lens.draw(
      canvas, behind, shownX, shownY, width, height, round, bottom,
      blur * density, tint, density,
    )
    return lens.isBending
  }

  /** Whether something that has changed is seen through this glass. */
  fun isOver(area: RectF): Boolean =
    shownX.isNaN() || area.intersects(shownX, shownY, shownX + width, shownY + height)

  /** Where the glass is, seen from what is behind it. */
  private fun offsetTo(behind: GlassTargetView) {
    val root = behind.parent
    place[0] = -behind.left - behind.translationX
    place[1] = -behind.top - behind.translationY
    var view: View? = this
    while (view != null && view.parent !== root) {
      add(view)
      view = view.parent as? View
    }
    view?.let(::add)
  }

  private fun add(view: View) {
    val parent = view.parent as? View
    place[0] += view.left + view.translationX - (parent?.scrollX ?: 0)
    place[1] += view.top + view.translationY - (parent?.scrollY ?: 0)
  }

  // It may be carried by something that moves without being drawn again.
  override fun onPreDraw(): Boolean {
    target?.let {
      offsetTo(it)
      if (place[0] != shownX || place[1] != shownY) {
        // Remembered here and not only when drawn: glass that is hidden is not drawn at all.
        shownX = place[0]
        shownY = place[1]
        repaint()
      }
    }
    return true
  }

  private fun connect() {
    val found = if (isReal && isAttachedToWindow && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) find() else null
    if (found === target) return
    target?.remove(this)
    target = found
    found?.add(this)
    viewTreeObserver.removeOnPreDrawListener(this)
    if (found != null) {
      viewTreeObserver.addOnPreDrawListener(this)
      found.invalidate()
    }
  }

  /** The nearest thing that stands beside this glass or beside something the glass is in. */
  private fun find(): GlassTargetView? {
    var inside: View = this
    var parent: ViewParent? = inside.parent
    while (parent is ViewGroup) {
      for (index in 0 until parent.childCount) {
        val child = parent.getChildAt(index)
        if (child is GlassTargetView && child !== inside) return child
      }
      inside = parent
      parent = parent.parent
    }
    return null
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    // The rest of the page may still be on its way.
    post { if (isAttachedToWindow) update() }
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnPreDrawListener(this)
    target?.remove(this)
    target = null
    super.onDetachedFromWindow()
  }
}

/** Draws a part of a recorded screen as it is seen through thick glass. */
@RequiresApi(Build.VERSION_CODES.S)
private class Lens {
  private val node = RenderNode("glass")
  private val clip = Path()
  private val frame = RectF()
  private var made = ""
  private var shader: RuntimeShader? = null
  private var canBend = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU

  val isBending: Boolean get() = canBend

  fun draw(
    canvas: Canvas, behind: GlassTargetView, x: Float, y: Float, width: Int, height: Int,
    radius: Float, bottom: Float, blur: Float, tint: Int, density: Float,
  ) {
    val margin = (EDGE * density).toInt()
    val fullWidth = width + 2 * margin
    val fullHeight = height + 2 * margin
    val shape = "$fullWidth $fullHeight $radius $bottom $blur $tint"
    if (shape != made) {
      made = shape
      node.setPosition(0, 0, fullWidth, fullHeight)
      node.setRenderEffect(effect(width, bottom, radius, blur, tint, margin, density))
    }
    val record = node.beginRecording(fullWidth, fullHeight)
    record.translate(margin - x, margin - y)
    behind.show(record)
    node.endRecording()
    canvas.save()
    if (!canBend) {
      clip.reset()
      frame.set(0f, 0f, width.toFloat(), bottom)
      clip.addRoundRect(frame, radius, radius, Path.Direction.CW)
      canvas.clipPath(clip)
    }
    canvas.translate(-margin.toFloat(), -margin.toFloat())
    canvas.drawRenderNode(node)
    canvas.restore()
  }

  private fun effect(
    width: Int, bottom: Float, radius: Float, blur: Float, tint: Int, margin: Int, density: Float,
  ): RenderEffect {
    val soft = maxOf(blur, 0.1f)
    val melted = RenderEffect.createBlurEffect(soft, soft, Shader.TileMode.MIRROR)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !canBend) return melted
    // A phone that does not understand the shader still gets its blur.
    val glass = try {
      shader ?: RuntimeShader(GLASS).also { shader = it }
    } catch (_: IllegalArgumentException) {
      canBend = false
      return melted
    }
    glass.setFloatUniform("size", width.toFloat(), bottom)
    glass.setFloatUniform("margin", margin.toFloat())
    glass.setFloatUniform("radius", radius)
    glass.setFloatUniform("edge", minOf(EDGE * density, minOf(width.toFloat(), bottom) * 0.48f))
    glass.setFloatUniform("bend", BEND * density)
    glass.setFloatUniform(
      "tint", Color.red(tint) / 255f, Color.green(tint) / 255f, Color.blue(tint) / 255f, Color.alpha(tint) / 255f,
    )
    return RenderEffect.createChainEffect(RenderEffect.createRuntimeShaderEffect(glass, "behind"), melted)
  }

  private companion object {
    /** The width of the bent edge and how far it looks aside, in points. */
    const val EDGE = 20f
    const val BEND = 26f

    const val GLASS = """
      uniform shader behind;
      uniform float2 size;
      uniform float margin;
      uniform float radius;
      uniform float edge;
      uniform float bend;
      uniform float4 tint;

      float away(float2 p) {
        float2 q = abs(p) - size * 0.5 + radius;
        return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - radius;
      }

      half4 main(float2 at) {
        float2 p = at - margin - size * 0.5;
        float deep = -away(p);
        if (deep < -1.0) return half4(0.0);
        float2 out1 = float2(away(p + float2(1.0, 0.0)) - away(p - float2(1.0, 0.0)),
                             away(p + float2(0.0, 1.0)) - away(p - float2(0.0, 1.0)));
        float2 n = out1 / max(length(out1), 0.0001);
        // Flat in the middle and round at the edge, as a drop is.
        float t = clamp(1.0 - deep / edge, 0.0, 1.0);
        float curve = 1.0 - sqrt(max(0.0, 1.0 - t * t));
        float2 aside = -n * curve * bend;
        float3 light = float3(
          behind.eval(at + aside * 0.90).r,
          behind.eval(at + aside).g,
          behind.eval(at + aside * 1.10).b);
        float gray = dot(light, float3(0.2126, 0.7152, 0.0722));
        light = max(mix(float3(gray), light, 1.55), 0.0);
        light = mix(light, tint.rgb, tint.a);
        // The edge gathers light on the side it comes from and on the opposite one.
        float facing = dot(n, float2(-0.47, -0.88));
        float shine = curve * (0.20 * max(facing, 0.0) + 0.10 * max(-facing, 0.0));
        light = clamp(light + shine, 0.0, 1.0);
        float solid = clamp(deep + 0.5, 0.0, 1.0);
        return half4(half3(light * solid), half(solid));
      }
    """
  }
}
