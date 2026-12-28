import { OPEN, sparks, stageAt } from './stage';

/** The side of the film in the window. */
const SIDE = 460;
/** The side of a dot of the glow, and how far the light spreads each time, in dots. */
const STEP = 3.05;
const SPREAD = [0.75, 0.95, 1.3, 1.5] as const;
const FILES = ['light', 'film', 'bright', 'rays', 'soft', 'picture', 'screen', 'spark', 'glint'] as const;
/** The background of the app, #0B090C, as light. */
const GROUND = [11, 9, 12].map((value) => {
  const y = (value / 255) ** 2.2;
  const a = 1.5562 - 1.5066 * y;
  const b = 0.89 * y - 0.58;
  return (b + Math.sqrt(b * b + 1.76 * a * y)) / (2 * a);
});

interface Program {
  id: WebGLProgram;
  at: (name: string) => WebGLUniformLocation | null;
}
interface Target {
  width: number;
  height: number;
  texture: WebGLTexture;
  frame: WebGLFramebuffer;
}

/** The window in points, and how many dots there are in one. */
export interface Size {
  width: number;
  height: number;
  scale: number;
}

/** `shot` is the next one of the film, if its time has come. */
export type Painter = (time: number, gone: number, seen: number, shot: VideoFrame | null) => void;

/** Draws the intro with the very shaders of the phone: see `IntroPainter.kt`. */
export async function createPainter(canvas: OffscreenCanvas, sizeOf: () => Size): Promise<Painter> {
  const texts = await Promise.all(
    FILES.map(async (name) => [name, await (await fetch(`/intro/holy_intro_${name}.glsl`)).text()] as const),
  );
  const text = Object.fromEntries(texts) as Record<(typeof FILES)[number], string>;
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) throw new Error('No light');

  const programOf = (vertex: string, fragment: string): Program => {
    const id = gl.createProgram();
    const head = 'precision highp float;\n#define SAMPLER sampler2D\nuniform float fine;\n';
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, head + fragment],
    ] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) ?? 'No light');
      gl.attachShader(id, shader);
    }
    gl.linkProgram(id);
    const places = new Map<string, WebGLUniformLocation | null>();
    return {
      id,
      at: (name) => {
        if (!places.has(name)) places.set(name, gl.getUniformLocation(id, name));
        return places.get(name)!;
      },
    };
  };
  const bright = programOf(text.screen, text.light + text.film + text.bright);
  const rays = programOf(text.screen, text.light + text.rays);
  const soft = programOf(text.screen, text.light + text.soft);
  const picture = programOf(text.screen, text.light + text.film + text.picture);
  const spark = programOf(text.spark, text.glint);

  const bufferOf = (values: number[]) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
    return buffer;
  };
  const corners = bufferOf([-1, -1, 1, -1, -1, 1, 1, 1]);
  const shape = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  const flying = sparks();
  const flyingBuffer = bufferOf(flying.flatMap((one) => shape.flatMap((corner) => [...corner, ...one])));

  const smoothen = () => {
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, name, gl.LINEAR);
    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
  };
  const filmTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, filmTexture);
  smoothen();

  let targets: Target[] = [];
  let [halfWidth, halfHeight, dot] = [0, 0, 0];
  const resize = () => {
    const { scale, ...size } = sizeOf();
    const [width, height] = [Math.round(size.width * scale), Math.round(size.height * scale)];
    if (canvas.width === width && canvas.height === height && targets.length > 0) return;
    canvas.width = width;
    canvas.height = height;
    dot = 1 / (SIDE * scale);
    halfWidth = (width * dot) / 2;
    halfHeight = (height * dot) / 2;
    for (const { texture, frame } of targets) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(frame);
    }
    // The glow is wide: a small picture is enough for it, and for the widest a tiny one.
    targets = [1, 1, 1, 1, 2, 2, 4, 4, 8, 8].map((part) => {
      const step = STEP * scale * part;
      const target = {
        width: Math.max(1, Math.round(width / step)),
        height: Math.max(1, Math.round(height / step)),
        texture: gl.createTexture(),
        frame: gl.createFramebuffer(),
      };
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      // Ten bits for a colour: with eight there would be steps in the dark.
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGB10_A2,
        target.width,
        target.height,
        0,
        gl.RGBA,
        gl.UNSIGNED_INT_2_10_10_10_REV,
        null,
      );
      smoothen();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
      return target;
    });
  };

  const feed = ({ id }: Program, name: string, count: number, stride: number, shift: number) => {
    const place = gl.getAttribLocation(id, name);
    if (place < 0) return;
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, count, gl.FLOAT, false, stride, shift);
  };
  const square = (program: Program) => {
    gl.uniform2f(program.at('screen'), halfWidth, halfHeight);
    gl.uniform1f(program.at('fine'), 1 / 1023);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    feed(program, 'corner', 2, 8, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  const into = (program: Program, to: Target, from?: Target) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame);
    gl.viewport(0, 0, to.width, to.height);
    gl.useProgram(program.id);
    if (!from) return;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, from.texture);
    gl.uniform1i(program.at('from'), 1);
  };
  const upright = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

  return (time, gone, seen, shot) => {
    resize();
    const stage = stageAt(time, gone, halfWidth, halfHeight);
    const place = (program: Program, step: number) => {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, filmTexture);
      gl.uniform1i(program.at('film'), 0);
      gl.uniformMatrix4fv(program.at('turn'), false, upright);
      gl.uniform4fv(program.at('body'), stage.body);
      gl.uniform4fv(program.at('ring'), stage.ring);
      gl.uniform2fv(program.at('tube'), stage.tube);
      gl.uniform3fv(program.at('gate'), stage.gate);
      gl.uniform3f(program.at('warm'), 1, 0.9, 0.74);
      gl.uniform1f(program.at('dot_'), step);
    };
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, filmTexture);
    if (shot) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, shot);
    }
    gl.disable(gl.BLEND);

    into(bright, targets[0]!);
    place(bright, STEP / SIDE);
    square(bright);

    into(rays, targets[1]!, targets[0]);
    gl.uniform2f(
      rays.at('source'),
      stage.source[0] / halfWidth / 2 + 0.5,
      stage.source[1] / halfHeight / 2 + 0.5,
    );
    gl.uniform2fv(rays.at('rays'), stage.rays);
    square(rays);

    SPREAD.forEach((spread, index) => {
      const [across, down] = [targets[2 + 2 * index]!, targets[3 + 2 * index]!];
      into(soft, across, targets[1 + 2 * index]);
      gl.uniform2f(soft.at('way'), spread / across.width, 0);
      square(soft);
      into(soft, down, across);
      gl.uniform2f(soft.at('way'), 0, spread / down.height);
      square(soft);
    });

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(picture.id);
    SPREAD.forEach((_, index) => {
      gl.activeTexture(gl.TEXTURE1 + index);
      gl.bindTexture(gl.TEXTURE_2D, targets[3 + 2 * index]!.texture);
      gl.uniform1i(picture.at(`glow${index + 1}`), 1 + index);
    });
    place(picture, dot);
    gl.uniform3fv(picture.at('ground'), GROUND);
    gl.uniform1f(picture.at('seen'), seen);
    square(picture);

    if (stage.burst[3] <= 0 || time <= OPEN) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(spark.id);
    gl.uniform2f(spark.at('screen'), halfWidth, halfHeight);
    gl.uniform4f(spark.at('burst'), stage.burst[0], stage.burst[1], stage.burst[2], stage.burst[3] * seen);
    gl.uniform4fv(spark.at('ring'), stage.ring);
    gl.uniform4fv(spark.at('body'), stage.body);
    gl.uniform3fv(spark.at('fly'), stage.fly);
    gl.bindBuffer(gl.ARRAY_BUFFER, flyingBuffer);
    feed(spark, 'corner', 2, 40, 0);
    feed(spark, 'one', 4, 40, 8);
    feed(spark, 'two', 4, 40, 24);
    gl.drawArrays(gl.TRIANGLES, 0, flying.length * shape.length);
  };
}
