/**
 * Everything that is calculated for each point: the living colour of a page and the ring of light.
 * One hidden surface paints for all of them, because a page may have only a few of its own.
 */
const FIELD = 64;

const CORNERS = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }`;

const AURA = `#version 300 es
precision highp float;
uniform sampler2D before;
uniform sampler2D after;
uniform vec2 size;
uniform vec2 origin;
uniform float time;
uniform float veil;
uniform float bright;
uniform float edge;
uniform float isSpreading;
out vec4 color;

vec2 fold(vec2 p) {
  vec2 turn = p - floor(p * 0.5) * 2.0;
  return mix(turn, 2.0 - turn, step(1.0, turn));
}

float grain(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec2 at = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size;
  float tall = size.y / size.x;
  float y = (at.y - 0.5) * tall;
  float x = at.x - 0.5;
  float turn = 0.55 * sin(time * 0.11) + time * 0.035;
  float zoom = 0.62 + 0.10 * sin(time * 0.17);
  vec2 way = vec2(cos(turn), sin(turn)) * zoom;
  vec2 drift = vec2(0.5 + 0.22 * sin(time * 0.13), 0.5 + 0.22 * cos(time * 0.10));
  float px = x + 0.24 * sin(y * 2.6 + time * 0.42) + 0.08 * sin(y * 6.1 - time * 0.61);
  float py = y + 0.24 * sin(x * 2.9 - time * 0.36) + 0.08 * sin(x * 6.7 + time * 0.55);
  vec2 place = vec2(px * way.x - py * way.y, px * way.y + py * way.x) + drift;
  vec2 spot = (fold(place) * ${FIELD - 1}.0 + 0.5) / ${FIELD}.0;
  vec3 light = texture(after, spot).rgb;
  if (isSpreading > 0.5) {
    float far = length(vec2(at.x - origin.x, (at.y - origin.y) * tall));
    float part = clamp((edge - far) / 0.55, 0.0, 1.0);
    light = mix(texture(before, spot).rgb, light, part * part * (3.0 - 2.0 * part));
  }
  float shade = 1.0 - veil * at.y * at.y * (3.0 - 2.0 * at.y);
  light *= shade * bright;
  // Less than one step of noise hides the bands of smooth dark colours.
  light += (grain(gl_FragCoord.xy) + grain(gl_FragCoord.xy + 71.7) - 1.0) / 255.0;
  color = vec4(clamp(light, 0.0, 1.0), 1.0);
}`;

const HALO = `#version 300 es
precision highp float;
uniform vec2 size;
uniform vec4 ring;
uniform vec3 sway;
uniform float width;
uniform float reach;
uniform float fall;
uniform float lit;
uniform float level;
uniform float birth;
uniform float time;
uniform float spark;
uniform float trail;
uniform vec3 tint;
out vec4 color;

float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

vec2 nearest(vec2 p, vec2 r) {
  vec2 t = vec2(0.7071);
  float c = r.x * r.x - r.y * r.y;
  for (int i = 0; i < 3; i++) {
    vec2 e = c * vec2(t.x * t.x * t.x / r.x, -t.y * t.y * t.y / r.y);
    vec2 q = p - e;
    t = normalize(clamp((q * (length(r * t - e) / max(length(q), 0.0001)) + e) / r, 0.0, 1.0) + 0.00001);
  }
  return r * t;
}

float spread(float d) {
  float part = d / (reach * 1.2);
  float rest = max(0.0, 1.0 - part * part);
  return rest * rest * (exp(-d / (width * 1.15)) * 0.62 +
    exp(-d / (reach * 0.24)) * (0.25 + 0.24 * level) +
    exp(-d / (reach * 0.80)) * (0.12 + 0.15 * level));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  // How the ring hangs in the air: turned, flattened and lifted.
  vec2 q = p - ring.xy - vec2(0.0, sway.z * ring.w);
  float c = cos(sway.x);
  float s = sin(sway.x);
  q = vec2(q.x * c + q.y * s, (q.y * c - q.x * s) / sway.y);
  vec2 r = ring.zw;
  vec2 a = abs(q);
  vec2 n = nearest(a, r);
  float d = length(a - n);
  float angle = atan(q.y / r.y, q.x / r.x);
  float front = 0.5 + 0.5 * sin(angle);
  float rim = smoothstep(0.35, 1.0, length(q / r));

  float turn = angle - 1.5708;
  float away = abs(atan(sin(turn), cos(turn))) / 3.1416;
  float soft = 1.0 - smoothstep(birth * 1.18 - 0.18, birth * 1.18, away);
  float drawn = mix(birth, soft, rim);

  float since = mod(spark - angle, 6.2832);
  float tail = trail * rim * exp(-since * 1.9) * mix(0.55, 1.0, front);
  float comet = 1.35 * tail * smoothstep(0.0, 0.32, since);
  float air = 2.35 * tail * smoothstep(0.0, 0.90, since);

  float flow = 0.5 + 0.5 * sin(angle * 2.0 - time * 0.9 + 1.3 * sin(angle + time * 0.37));
  float w = width * mix(0.42, 1.0, front) * (1.0 + 0.10 * level + 0.75 * comet);
  float core = 1.0 - smoothstep(w * 0.5 - 1.0, w * 0.5 + 1.0, d);

  float power = lit * (0.62 + 0.38 * level);
  float other = length(a - n * vec2(1.0, -1.0));
  float glow = q.y > 0.0 ? spread(d) + 0.65 * spread(other) : 0.65 * spread(d) + spread(other);
  glow *= 1.0 + 0.50 * (flow - 0.5) * rim + 1.9 * air;

  float past = max(0.0, a.x - r.x);
  float left = past / (reach * 1.2);
  glow += 0.30 * exp(-a.y / (width * 0.30) - past / (reach * 0.30)) *
    smoothstep(r.x * 0.9, r.x, a.x) * max(0.0, 1.0 - left * left);

  vec3 hot = mix(tint, vec3(1.0), clamp(0.40 + 0.45 * front * (0.60 + 0.40 * flow) + comet, 0.0, 1.0));
  vec3 light = hot * core * min(1.0, mix(0.50, 0.90, front) + comet) * mix(0.30, 1.0, lit);
  light += tint * glow * power * (1.0 - core * 0.8);

  if (fall > 0.0) {
    float below = clamp((q.y - r.y * 0.4) / fall, 0.0, 1.0);
    float side = q.x / (r.x * 1.55);
    float edge = q.x / (r.x + reach * 1.2);
    edge = max(0.0, 1.0 - edge * edge) * (1.0 - below);
    light += tint * smoothstep(0.0, 0.10, below) * exp(-below * 2.2 - side * side * 1.6) *
      edge * edge * 0.46 * power;
  }

  light *= drawn;
  light += (noise(p + fract(time)) - 0.5) * 0.0063 * step(0.004, max(light.r, max(light.g, light.b)));
  light = clamp(light, 0.0, 1.0);
  color = vec4(light, max(light.r, max(light.g, light.b)));
}`;

type Values = Record<string, number | readonly number[]>;
type Painter = { program: WebGLProgram; places: Map<string, WebGLUniformLocation | null> };

let surface: OffscreenCanvas | null = null;
let gl: WebGL2RenderingContext | null = null;
let aura: Painter;
let halo: Painter;
const fields = new Map<string, WebGLTexture>();

function prepare(width: number, height: number): WebGL2RenderingContext | null {
  if (!gl || gl.isContextLost()) {
    surface = new OffscreenCanvas(1, 1);
    fields.clear();
    gl = surface.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) return null;
    aura = make(gl, AURA);
    halo = make(gl, HALO);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  if (surface && (surface.width < width || surface.height < height)) {
    surface.width = Math.max(surface.width, width);
    surface.height = Math.max(surface.height, height);
  }
  return gl;
}

function make(gl: WebGL2RenderingContext, text: string): Painter {
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, CORNERS],
    [gl.FRAGMENT_SHADER, text],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(shader) ?? 'No light');
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'corner');
  gl.linkProgram(program);
  return { program, places: new Map() };
}

function paint(
  gl: WebGL2RenderingContext,
  { program, places }: Painter,
  values: Values,
  width: number,
  height: number,
) {
  gl.useProgram(program);
  gl.viewport(0, 0, width, height);
  for (const [name, value] of Object.entries(values)) {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
    const place = places.get(name) ?? null;
    if (typeof value === 'number') gl.uniform1f(place, value);
    else if (value.length === 2) gl.uniform2fv(place, value);
    else if (value.length === 3) gl.uniform3fv(place, value);
    else gl.uniform4fv(place, value);
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** What has just been painted lies in the lower left corner of the surface. */
function bring(to: CanvasRenderingContext2D, width: number, height: number) {
  if (surface) to.drawImage(surface, 0, surface.height - height, width, height, 0, 0, width, height);
}

export function paintAura(to: CanvasRenderingContext2D, before: string, after: string, values: Values): void {
  const { width, height } = to.canvas;
  const gl = prepare(width, height);
  if (!gl) return;
  const [first, second] = [fieldOf(gl, before), fieldOf(gl, after)];
  gl.useProgram(aura.program);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, first);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, second);
  gl.uniform1i(gl.getUniformLocation(aura.program, 'before'), 0);
  gl.uniform1i(gl.getUniformLocation(aura.program, 'after'), 1);
  paint(gl, aura, { ...values, size: [width, height] }, width, height);
  bring(to, width, height);
}

export function paintHalo(to: CanvasRenderingContext2D, values: Values): void {
  const { width, height } = to.canvas;
  const gl = prepare(width, height);
  if (!gl) return;
  paint(gl, halo, { ...values, size: [width, height] }, width, height);
  bring(to, width, height);
}

/** The colours of a cover as one smooth field without borders. */
function fieldOf(gl: WebGL2RenderingContext, mesh: string): WebGLTexture {
  const known = fields.get(mesh);
  if (known) return known;
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, FIELD, FIELD, 0, gl.RGBA, gl.UNSIGNED_BYTE, smooth(mesh));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  fields.set(mesh, texture);
  if (fields.size > 12) {
    const [oldest] = fields.keys();
    if (oldest !== undefined && oldest !== mesh) {
      gl.deleteTexture(fields.get(oldest) ?? null);
      fields.delete(oldest);
    }
  }
  return texture;
}

/** A smooth curve through four neighbours: straight lines would show as creases. */
function smooth(mesh: string): Uint8Array {
  const side = Math.round(Math.sqrt(mesh.length / 6));
  const spots = Array.from({ length: side * side }, (_, at) => {
    const color = parseInt(mesh.slice(at * 6, at * 6 + 6), 16) || 0;
    return [color >> 16, (color >> 8) & 255, color & 255];
  });
  const curve = (distance: number) => {
    const x = Math.abs(distance);
    if (x < 1) return (4 - 6 * x * x + 3 * x * x * x) / 6;
    return x < 2 ? (2 - x) ** 3 / 6 : 0;
  };
  const near = Array.from({ length: FIELD }, (_, at) => {
    const place = (at * (side - 1)) / (FIELD - 1);
    return [-1, 0, 1, 2].map((step) => {
      const neighbour = Math.floor(place) + step;
      return { at: Math.min(side - 1, Math.max(0, neighbour)), weight: curve(place - neighbour) };
    });
  });
  const field = new Uint8Array(FIELD * FIELD * 4);
  near.forEach((rows, y) =>
    near.forEach((columns, x) => {
      for (let channel = 0; channel < 3; channel++) {
        let sum = 0;
        for (const row of rows) {
          for (const column of columns)
            sum += spots[row.at * side + column.at]![channel]! * row.weight * column.weight;
        }
        field[(y * FIELD + x) * 4 + channel] = Math.min(255, Math.max(0, sum));
      }
      field[(y * FIELD + x) * 4 + 3] = 255;
    }),
  );
  return field;
}
