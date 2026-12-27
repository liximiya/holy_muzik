package io.github.liximiya.holyplayer

import android.content.Context
import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.opengl.GLES11Ext
import android.opengl.GLES20.*
import android.opengl.GLES30
import android.view.Surface
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Draws the intro: takes a picture of the film, finds what shines, spreads this light around and
 * puts everything together. All calls come from one thread. The place for the film is ready long
 * before the rest, and [onScreen] gets it at once.
 */
internal class IntroPainter(private val context: Context, onScreen: (SurfaceTexture) -> Unit) {
  private val display: EGLDisplay = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
  private val config: EGLConfig
  private val egl: EGLContext
  /** Something to draw on while there is no window yet. */
  private val nowhere: EGLSurface
  private var window: EGLSurface = EGL14.EGL_NO_SURFACE

  private val isNew: Boolean
  private val bright: Program
  private val rays: Program
  private val soft: Program
  private val picture: Program
  private val spark: Program
  private val corners: Int
  private val sparks: Int
  private val sparksCount: Int

  private val film = IntArray(1)
  private val turn = FloatArray(16)
  private var targets = emptyList<Target>()
  private var width = 0
  private var height = 0
  /** Half the screen and one of its dots in parts of the film. */
  private var halfWidth = 0f
  private var halfHeight = 0f
  private var dot = 0f

  private val texture: SurfaceTexture

  init {
    check(EGL14.eglInitialize(display, IntArray(2), 0, IntArray(2), 1)) { "no graphics" }
    val configs = arrayOfNulls<EGLConfig>(1)
    val wish = intArrayOf(
      EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8,
      EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
      EGL14.EGL_SURFACE_TYPE, EGL14.EGL_WINDOW_BIT or EGL14.EGL_PBUFFER_BIT, EGL14.EGL_NONE,
    )
    EGL14.eglChooseConfig(display, wish, 0, configs, 0, 1, IntArray(1), 0)
    config = checkNotNull(configs[0]) { "no picture with transparency" }
    var made = contextOf(3)
    isNew = made != EGL14.EGL_NO_CONTEXT
    if (!isNew) made = contextOf(2)
    egl = made
    val dotSize = intArrayOf(EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE)
    nowhere = EGL14.eglCreatePbufferSurface(display, config, dotSize, 0)
    check(EGL14.eglMakeCurrent(display, nowhere, nowhere, egl)) { "graphics did not start" }
    glGenTextures(1, film, 0)
    glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, film[0])
    smoothen(GLES11Ext.GL_TEXTURE_EXTERNAL_OES)
    texture = SurfaceTexture(film[0])
    onScreen(texture)

    val light = read(R.raw.holy_intro_light)
    val metal = read(R.raw.holy_intro_film)
    val screen = read(R.raw.holy_intro_screen)
    bright = Program(screen, light + metal + read(R.raw.holy_intro_bright))
    rays = Program(screen, light + read(R.raw.holy_intro_rays))
    soft = Program(screen, light + read(R.raw.holy_intro_soft))
    picture = Program(screen, light + metal + read(R.raw.holy_intro_picture))
    spark = Program(read(R.raw.holy_intro_spark), read(R.raw.holy_intro_glint))
    corners = bufferOf(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f))
    val shape = listOf(-1f to -1f, 1f to -1f, -1f to 1f, -1f to 1f, 1f to -1f, 1f to 1f)
    val flying = IntroStage.sparks()
    sparks = bufferOf(flying.flatMap { one -> shape.flatMap { (x, y) -> listOf(x, y) + one.toList() } }.toFloatArray())
    sparksCount = flying.size * shape.size
    verify()
  }

  /** [density] is that of the screen; a weak phone gets fewer dots, and the screen stretches them. */
  fun attach(surface: Surface, density: Float, viewWidth: Int) {
    detach()
    window = EGL14.eglCreateWindowSurface(display, config, surface, intArrayOf(EGL14.EGL_NONE), 0)
    check(window != EGL14.EGL_NO_SURFACE && EGL14.eglMakeCurrent(display, window, window, egl)) { "no window" }
    val size = IntArray(1)
    EGL14.eglQuerySurface(display, window, EGL14.EGL_WIDTH, size, 0)
    width = size[0]
    EGL14.eglQuerySurface(display, window, EGL14.EGL_HEIGHT, size, 0)
    height = size[0]
    val dp = density * width / viewWidth
    dot = 1 / (IntroStage.SIDE * dp)
    halfWidth = width * dot / 2
    halfHeight = height * dot / 2
    targets.forEach(Target::forget)
    // The glow is wide: a small picture is enough for it, and for the widest a tiny one.
    targets = listOf(1, 1, 1, 1, 2, 2, 4, 4, 8, 8).map { Target((width / (STEP * dp * it)).roundToInt(), (height / (STEP * dp * it)).roundToInt()) }
    verify()
  }

  fun detach() {
    if (window == EGL14.EGL_NO_SURFACE) return
    EGL14.eglMakeCurrent(display, nowhere, nowhere, egl)
    EGL14.eglDestroySurface(display, window)
    window = EGL14.EGL_NO_SURFACE
  }

  /** [seen] is less than one while the intro melts away before its end. */
  fun draw(stage: IntroStage, time: Float, gone: Float, seen: Float) {
    stage.at(time, gone, halfWidth, halfHeight)
    glActiveTexture(GL_TEXTURE0)
    texture.updateTexImage()
    texture.getTransformMatrix(turn)
    glDisable(GL_BLEND)

    bright.use(targets[0])
    place(bright, stage, STEP / IntroStage.SIDE)
    square(bright)

    rays.use(targets[1], targets[0])
    glUniform2f(rays["source"], stage.source[0] / halfWidth / 2 + .5f, stage.source[1] / halfHeight / 2 + .5f)
    glUniform2fv(rays["rays"], 1, stage.rays, 0)
    square(rays)

    for (index in SPREAD.indices) {
      val across = targets[2 + 2 * index]
      val down = targets[3 + 2 * index]
      soft.use(across, targets[1 + 2 * index])
      glUniform2f(soft["way"], SPREAD[index] / across.width, 0f)
      square(soft)
      soft.use(down, across)
      glUniform2f(soft["way"], 0f, SPREAD[index] / down.height)
      square(soft)
    }

    glBindFramebuffer(GL_FRAMEBUFFER, 0)
    glViewport(0, 0, width, height)
    glUseProgram(picture.id)
    for (index in SPREAD.indices) {
      glActiveTexture(GL_TEXTURE1 + index)
      glBindTexture(GL_TEXTURE_2D, targets[3 + 2 * index].texture)
      glUniform1i(picture[GLOWS[index]], 1 + index)
    }
    place(picture, stage, dot)
    glUniform3f(picture["ground"], GROUND[0], GROUND[1], GROUND[2])
    glUniform1f(picture["seen"], seen)
    square(picture)

    if (stage.burst[3] > 0 && time > IntroStage.OPEN) {
      glEnable(GL_BLEND)
      glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA)
      glUseProgram(spark.id)
      glUniform2f(spark["screen"], halfWidth, halfHeight)
      glUniform4f(spark["burst"], stage.burst[0], stage.burst[1], stage.burst[2], stage.burst[3] * seen)
      glUniform4fv(spark["ring"], 1, stage.ring, 0)
      glUniform4fv(spark["body"], 1, stage.body, 0)
      glUniform3fv(spark["fly"], 1, stage.fly, 0)
      glBindBuffer(GL_ARRAY_BUFFER, sparks)
      spark.feed("corner", 2, 40, 0)
      spark.feed("one", 4, 40, 8)
      spark.feed("two", 4, 40, 24)
      glDrawArrays(GL_TRIANGLES, 0, sparksCount)
    }
    EGL14.eglSwapBuffers(display, window)
  }

  fun close() {
    detach()
    texture.release()
    EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
    EGL14.eglDestroySurface(display, nowhere)
    EGL14.eglDestroyContext(display, egl)
    EGL14.eglReleaseThread()
  }

  private fun place(program: Program, stage: IntroStage, step: Float) {
    glActiveTexture(GL_TEXTURE0)
    glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, film[0])
    glUniform1i(program["film"], 0)
    glUniformMatrix4fv(program["turn"], 1, false, turn, 0)
    glUniform4fv(program["body"], 1, stage.body, 0)
    glUniform4fv(program["ring"], 1, stage.ring, 0)
    glUniform2fv(program["tube"], 1, stage.tube, 0)
    glUniform3fv(program["gate"], 1, stage.gate, 0)
    glUniform3f(program["warm"], 1f, .9f, .74f)
    glUniform1f(program["dot_"], step)
  }

  private fun square(program: Program) {
    glUniform2f(program["screen"], halfWidth, halfHeight)
    glUniform1f(program["fine"], if (isNew) 1 / 1023f else 1 / 255f)
    glBindBuffer(GL_ARRAY_BUFFER, corners)
    program.feed("corner", 2, 8, 0)
    glDrawArrays(GL_TRIANGLE_STRIP, 0, 4)
  }

  /** Draws into this small picture and, if needed, takes the light from another one. */
  private fun Program.use(to: Target, from: Target? = null) {
    glBindFramebuffer(GL_FRAMEBUFFER, to.frame)
    glViewport(0, 0, to.width, to.height)
    glUseProgram(id)
    if (from == null) return
    glActiveTexture(GL_TEXTURE1)
    glBindTexture(GL_TEXTURE_2D, from.texture)
    glUniform1i(this["from"], 1)
  }

  private fun contextOf(version: Int): EGLContext {
    val wish = intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, version, EGL14.EGL_NONE)
    return EGL14.eglCreateContext(display, config, EGL14.EGL_NO_CONTEXT, wish, 0)
  }

  private fun read(id: Int) = context.resources.openRawResource(id).bufferedReader().use { it.readText() }

  private fun verify() = glGetError().let { check(it == GL_NO_ERROR) { "graphics failed with $it" } }

  private inner class Target(wide: Int, high: Int) {
    val width = max(1, wide)
    val height = max(1, high)
    val texture = IntArray(1).also { glGenTextures(1, it, 0) }[0]
    val frame = IntArray(1).also { glGenFramebuffers(1, it, 0) }[0]

    init {
      glActiveTexture(GL_TEXTURE1)
      glBindTexture(GL_TEXTURE_2D, texture)
      // Ten bits for a colour: with eight there would be steps in the dark.
      val (inside, type) = if (isNew) GLES30.GL_RGB10_A2 to GLES30.GL_UNSIGNED_INT_2_10_10_10_REV else GL_RGBA to GL_UNSIGNED_BYTE
      glTexImage2D(GL_TEXTURE_2D, 0, inside, width, height, 0, GL_RGBA, type, null)
      smoothen(GL_TEXTURE_2D)
      glBindFramebuffer(GL_FRAMEBUFFER, frame)
      glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, texture, 0)
      check(glCheckFramebufferStatus(GL_FRAMEBUFFER) == GL_FRAMEBUFFER_COMPLETE) { "no picture for the light" }
    }

    fun forget() {
      glDeleteFramebuffers(1, intArrayOf(frame), 0)
      glDeleteTextures(1, intArrayOf(texture), 0)
    }
  }

  private class Program(vertex: String, fragment: String) {
    val id = glCreateProgram()
    private val places = HashMap<String, Int>()

    init {
      // The first line must stay the first: there an extension is turned on.
      val head = "#extension GL_OES_EGL_image_external : require\nprecision highp float;\n#define SAMPLER samplerExternalOES\nuniform float fine;\n"
      val parts = listOf(part(GL_VERTEX_SHADER, vertex), part(GL_FRAGMENT_SHADER, head + fragment))
      parts.forEach { glAttachShader(id, it) }
      glLinkProgram(id)
      val state = IntArray(1)
      glGetProgramiv(id, GL_LINK_STATUS, state, 0)
      check(state[0] == GL_TRUE) { glGetProgramInfoLog(id) }
      parts.forEach { glDeleteShader(it) }
    }

    operator fun get(name: String) = places.getOrPut(name) { glGetUniformLocation(id, name) }

    fun feed(name: String, size: Int, stride: Int, shift: Int) {
      val place = places.getOrPut("in $name") { glGetAttribLocation(id, name) }
      glEnableVertexAttribArray(place)
      glVertexAttribPointer(place, size, GL_FLOAT, false, stride, shift)
    }

    private fun part(type: Int, source: String): Int {
      val shader = glCreateShader(type)
      glShaderSource(shader, source)
      glCompileShader(shader)
      val state = IntArray(1)
      glGetShaderiv(shader, GL_COMPILE_STATUS, state, 0)
      check(state[0] == GL_TRUE) { glGetShaderInfoLog(shader) }
      return shader
    }
  }

  private companion object {
    /** The side of a dot of the glow, in dp, and how far the light spreads each time, in dots. */
    const val STEP = 3.05f
    val SPREAD = floatArrayOf(.75f, .95f, 1.3f, 1.5f)
    val GLOWS = arrayOf("glow1", "glow2", "glow3", "glow4")
    /** The background of the app, #0B090C, as light. */
    val GROUND = floatArrayOf(11f, 9f, 12f).map { lightOf(it / 255) }.toFloatArray()

    fun lightOf(color: Float): Float {
      val y = color.pow(2.2f)
      val a = 1.5562f - 1.5066f * y
      val b = .89f * y - .58f
      return (b + sqrt(b * b + 1.76f * a * y)) / (2 * a)
    }

    fun smoothen(kind: Int) {
      glTexParameteri(kind, GL_TEXTURE_MIN_FILTER, GL_LINEAR)
      glTexParameteri(kind, GL_TEXTURE_MAG_FILTER, GL_LINEAR)
      glTexParameteri(kind, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE)
      glTexParameteri(kind, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE)
    }

    fun bufferOf(values: FloatArray): Int {
      val bytes = ByteBuffer.allocateDirect(values.size * 4).order(ByteOrder.nativeOrder())
      bytes.asFloatBuffer().put(values)
      val id = IntArray(1)
      glGenBuffers(1, id, 0)
      glBindBuffer(GL_ARRAY_BUFFER, id[0])
      glBufferData(GL_ARRAY_BUFFER, values.size * 4, bytes, GL_STATIC_DRAW)
      return id[0]
    }
  }
}
