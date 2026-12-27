// One half of a blur: along a line.
varying vec2 uv;
uniform sampler2D from;
uniform vec2 way;

vec3 at(float shift) {
  return unpack(texture2D(from, uv + way * shift).rgb);
}

void main() {
  vec3 light = at(0.) * .19648255;
  light += (at(1.41176471) + at(-1.41176471)) * .29690696;
  light += (at(3.29411765) + at(-3.29411765)) * .0944704;
  light += (at(5.17647059) + at(-5.17647059)) * .01038136;
  gl_FragColor = vec4(pack(light) + grain() * fine, 1.);
}
