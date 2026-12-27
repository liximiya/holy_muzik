// The picture itself: the metal, the halo, the glow, and the app inside the halo when it opens.
varying vec2 uv;
varying vec2 p;
uniform sampler2D glow1;
uniform sampler2D glow2;
uniform sampler2D glow3;
uniform sampler2D glow4;
uniform vec4 body;
uniform vec4 ring;
uniform vec2 tube;
uniform vec3 gate;
uniform vec3 warm;
uniform vec3 ground;
uniform float dot_;
uniform float seen;

vec3 glowOf(sampler2D glow) {
  return unpack(texture2D(glow, uv).rgb);
}

void main() {
  vec2 at = (p - body.xy) / body.z;
  vec3 metal = lightOf(filmAt(at, blackOf())) * body.w;
  vec3 light = (glowOf(glow1) * .32 + glowOf(glow2) * .26 + glowOf(glow3) * .2 + glowOf(glow4) * .14) * gate.z;
  float d = awayFrom(p - ring.xy, ring.zw);
  light += warm * tube.y * (1. - smoothstep(-dot_, dot_, abs(d) - tube.x));
  float open = gate.x * (1. - smoothstep(-tube.x, tube.x, d));
  light += warm * gate.y * open;

  vec3 outside = colorOf(ground + metal + light);
  vec3 through = open > 0. ? colorOf(light) : outside;
  float alpha = mix(1., max(through.r, max(through.g, through.b)), open);
  gl_FragColor = vec4(clamp(mix(outside, through, open) + grain() / 255., 0., alpha), alpha) * seen;
}
