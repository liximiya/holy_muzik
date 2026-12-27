// Light that breaks out between the feathers: every point gathers what shines on the way to the source.
varying vec2 uv;
uniform sampler2D from;
uniform vec2 source;
uniform vec2 rays;

void main() {
  vec3 light = unpack(texture2D(from, uv).rgb);
  if (rays.x > .002) {
    vec2 way = (source - uv) * rays.y / 24.;
    vec2 at = uv + way * (grain() + .5);
    vec3 sum = vec3(0.);
    for (int i = 0; i < 24; i++) {
      float k = 1. - float(i) / 24.;
      sum += unpack(texture2D(from, at).rgb) * k * k;
      at += way;
    }
    light += sum * rays.x;
  }
  gl_FragColor = vec4(pack(light) + grain() * fine, 1.);
}
