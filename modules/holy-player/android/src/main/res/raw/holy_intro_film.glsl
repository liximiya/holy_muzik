// The film: metal on black. The chips of some phones give a greenish black, and the square of the
// film would be seen. Its corners are always black, so what they show is taken away everywhere.
// Such a chip colours the metal too; then it is shown without any colour of its own.
uniform SAMPLER film;
uniform mat4 turn;

vec3 shownAt(vec2 at) {
  return texture2D(film, (turn * vec4(at + .5, 0., 1.)).xy).rgb;
}

vec3 blackOf() {
  vec3 upper = min(shownAt(vec2(-.48, .48)), shownAt(vec2(.48, .48)));
  vec3 lower = min(shownAt(vec2(-.48, -.48)), shownAt(vec2(.48, -.48)));
  return min(min(upper, lower) + .008, .9);
}

vec3 filmAt(vec2 at, vec3 black) {
  vec2 inside = step(abs(at), vec2(.499));
  vec3 color = max(shownAt(at) - black, 0.) / (1. - black) * inside.x * inside.y;
  float wrong = smoothstep(.01, .02, max(black.r, max(black.g, black.b)));
  return mix(color, vec3(dot(color, vec3(.2126, .7152, .0722))), wrong);
}
