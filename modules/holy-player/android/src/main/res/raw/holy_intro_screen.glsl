// The whole screen: `uv` is a place on it, `p` the same in parts of the film, zero in the middle.
attribute vec2 corner;
uniform vec2 screen;
varying vec2 uv;
varying vec2 p;

void main() {
  uv = corner * .5 + .5;
  p = corner * screen;
  gl_Position = vec4(corner, 0., 1.);
}
