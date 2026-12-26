function toHex(channels: readonly number[]): string {
  return `#${channels
    .map((value) =>
      Math.round(Math.min(255, Math.max(0, value)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** A colour written as #RRGGBB, moved towards white: 0 leaves it as it is, 1 makes it white. */
export function lighter(hex: string, part: number): string {
  return toHex(
    [1, 3, 5].map((at) => {
      const value = Number.parseInt(hex.slice(at, at + 2), 16);
      return value + (255 - value) * part;
    }),
  );
}

/** The same colour, written as #RRGGBB, as thin as `opacity`. */
export function withOpacity(hex: string, opacity: number): string {
  const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return `rgba(${red},${green},${blue},${opacity})`;
}

/** Turns a hue by so many degrees and multiplies the brightness. */
function shifted(hex: string, degrees: number, brightness: number): string {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map(
    (at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255,
  );
  const top = Math.max(red, green, blue);
  const spread = top - Math.min(red, green, blue);
  const saturation = top === 0 ? 0 : spread / top;
  const sector =
    spread === 0
      ? 0
      : top === red
        ? (green - blue) / spread
        : top === green
          ? 2 + (blue - red) / spread
          : 4 + (red - green) / spread;
  const hue = (sector * 60 + degrees + 720) % 360;
  const value = top * brightness;
  // Pale lights would make a grey page.
  const strength = Math.min(1, saturation * 1.35 + 0.12);
  return [5, 3, 1]
    .map((n) => {
      const k = (n + hue / 60) % 6;
      const part = value - value * strength * Math.max(0, Math.min(k, 4 - k, 1));
      return Math.round(255 * part)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')
    .toUpperCase();
}

/** Colours of a page, as `ArtworkLook.mesh`, out of a single light. */
export function meshOf(light: string): string {
  const steps = [0, 1, 2, 3];
  return steps
    .flatMap((row) =>
      steps.map((column) =>
        shifted(light, (column - 1.2) * 17 - row * 9, 0.86 - row * 0.17 - Math.abs(column - 1) * 0.05),
      ),
    )
    .join('');
}
