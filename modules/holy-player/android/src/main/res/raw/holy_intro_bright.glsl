// Only what shines: glints on the metal and the halo. The glow is made of it.
varying vec2 uv;
varying vec2 p;
uniform vec4 body;
uniform vec4 ring;
uniform vec2 tube;
uniform vec3 gate;
uniform vec3 warm;
uniform float dot_;

vec3 shineOf(vec2 at, vec3 black) {
  return max(lightOf(filmAt(at, black)) - .9, 0.);
}

void main() {
  vec2 at = (p - body.xy) / body.z;
  vec3 light = vec3(0.);
  if (abs(at.x) < .52 && abs(at.y) < .52) {
    vec3 black = blackOf();
    for (int i = 0; i < 4; i++) {
      for (int j = 0; j < 4; j++) {
        light += shineOf(at + (vec2(float(i), float(j)) - 1.5) * dot_ * .25 / body.z, black);
      }
    }
    light *= .0625 * body.w;
  }
  float d = awayFrom(p - ring.xy, ring.zw);
  light *= 1. - gate.x * clamp(.5 - d / dot_, 0., 1.);
  light += warm * tube.y * clamp(.5 - (abs(d) - tube.x) / dot_, 0., 1.) * min(1., 2. * tube.x / dot_);
  gl_FragColor = vec4(pack(light / (1. + light * .06)) + grain() * fine, 1.);
}
