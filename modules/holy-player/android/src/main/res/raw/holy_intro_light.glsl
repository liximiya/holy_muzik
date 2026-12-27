// From what is shown to the light behind it and back: highlights keep their strength in an ordinary film.
vec3 lightOf(vec3 color) {
  vec3 y = pow(color, vec3(2.2));
  vec3 a = 1.5562 - 1.5066 * y;
  vec3 b = .89 * y - .58;
  return (b + sqrt(b * b + 1.76 * a * y)) / (2. * a);
}

vec3 colorOf(vec3 light) {
  vec3 y = light * (1.5562 * light + .58) / (light * (1.5066 * light + .89) + .44);
  return pow(clamp(y, 0., 1.), vec3(1. / 2.2));
}

// Light has no upper limit, a texture has one.
vec3 pack(vec3 light) {
  return sqrt(clamp(light * .125, 0., 1.));
}

vec3 unpack(vec3 packed_) {
  return 8. * packed_ * packed_;
}

// How far a point is from the line of an ellipse, less than zero inside.
float awayFrom(vec2 point, vec2 radii) {
  vec2 k = point / radii;
  float f = length(k);
  float g = length(k / radii);
  return g < 1e-4 ? -min(radii.x, radii.y) : f * (f - 1.) / g;
}

// Hides the steps between close shades.
float grain() {
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
}
