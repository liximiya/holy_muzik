// A spark that flies out of the wings and slows down, a mote that rises from the halo, or a glint on the metal.
attribute vec2 corner;
attribute vec4 one;
attribute vec4 two;
uniform vec2 screen;
uniform vec4 burst;
uniform vec4 ring;
uniform vec4 body;
uniform vec3 fly;
varying vec2 q;
varying vec3 look;

void main() {
  float age = burst.z - two.x;
  vec2 at;
  if (one.z > 0.) {
    float gone = (1. - exp(-one.z * max(age, 0.))) / one.z;
    float a = one.x + .5 * gone;
    at = burst.xy + vec2(cos(a), sin(a)) * one.y * gone + vec2(0., two.z * age * age);
  } else if (one.z < 0.) {
    float turns = max(age, 0.) / two.y;
    float a = one.x + floor(turns) * 2.4;
    age = min(age, fract(turns) * two.y);
    at = ring.xy + ring.zw * vec2(cos(a), sin(a)) + vec2(two.z * sin(age * 2.1 + one.x), one.y * age);
  } else {
    at = body.xy + one.xy * body.z;
  }
  float life = age / two.y;
  float light = step(0., age) * smoothstep(0., .08, life) * (1. - smoothstep(.55, 1., life)) * burst.w;
  if (one.z == 0.) {
    float s = sin(3.1416 * clamp(life, 0., 1.));
    light = s * s * burst.w;
  } else {
    light *= .55 + .45 * sin(age * (18. + 14. * two.w) + one.x * 9.);
  }
  if (one.z != 0.) at = fly.xy + (at - fly.xy) * fly.z;
  q = corner;
  look = vec3(light, two.w, one.w);
  float size = light > .004 ? abs(one.w) * fly.z : 0.;
  gl_Position = vec4((at + corner * size) / screen, 0., 1.);
}
