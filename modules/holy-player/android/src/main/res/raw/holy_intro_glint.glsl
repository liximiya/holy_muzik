// A spark is a soft dot or a star with four points.
varying vec2 q;
varying vec3 look;

void main() {
  float r = dot(q, q);
  vec2 a = abs(q);
  float dot_ = exp(-r * 44.) * 1.15 + exp(-r * 7.) * .3;
  float star = exp(-a.x * a.y * 420. - r * 5.) * .9 + exp(-r * 40.);
  float light = mix(dot_, star, step(0., -look.z)) * look.x * (1. - smoothstep(.7, 1., r));
  vec3 color = min(mix(vec3(1., .8, .52), vec3(.96, .97, 1.), look.y) * light + light * light * .5, 1.);
  gl_FragColor = vec4(color, max(color.r, max(color.g, color.b)));
}
