/**
 * Where everything in the intro is at a moment: the same as `IntroStage.kt`. The metal is a film made in
 * advance, the light is calculated here. Lengths are parts of the side of the film, the middle is zero.
 */
export const OPEN = 0.5;
/** From here on the sign is ready and may wait for the app. */
export const WHOLE = 1.8;
/** How long it takes to fly through the halo, in seconds. */
export const FLIGHT = 0.7;

const GLOW = 0.55;
const LOWER = -0.0112;
const HALO = 0.985;
/** The camera of the film: how high and how far it is, where it looks and how long its lens is. */
const EYE = 0.4;
const FAR = 9;
const LOOK = -0.02;
const LENS = 85 / 36;
const AXIS = 0.34;
/** Where the metal flashes when the light runs over it: the place, the moment and the size. */
const GLINTS = [
  [-0.213, 0.054, 1.31, 0.085],
  [-0.162, -0.021, 1.35, 0.055],
  [0.012, -0.021, 1.38, 0.06],
  [0.213, 0.021, 1.43, 0.075],
  [0.196, 0.088, 1.52, 0.1],
] as const;

export function smooth(value: number, from: number, to: number): number {
  const x = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

/** From zero to one with a little too much on the way. */
function spring(time: number, speed: number, damping: number): number {
  if (time <= 0) return 0;
  const turn = speed * Math.sqrt(1 - damping * damping);
  return (
    1 -
    Math.exp(-damping * speed * time) *
      (Math.cos(turn * time) + ((damping * speed) / turn) * Math.sin(turn * time))
  );
}

const length = Math.hypot(EYE - LOOK, FAR);
const backY = (EYE - LOOK) / length;
const backZ = FAR / length;
const scaleAt = (y: number) => LENS / -((y - EYE) * backY + (AXIS - FAR) * backZ);
const heightOf = (y: number) => ((y - EYE) * backZ - (AXIS - FAR) * backY) * scaleAt(y);

/** `gone` runs from zero to one while we fly through the halo; `width` and `height` are half the window. */
export function stageAt(time: number, gone: number, width: number, height: number) {
  const { exp, max, min } = Math;
  const near = 0.94 + 0.06 * smooth(time, 0, 0.8) + 0.03 * (1 - exp(-max(0, time - 0.8) * 0.35));
  const grow = 0.68 + 0.32 * spring(time - OPEN + 0.03, 9.5, 0.62);
  const size = max(spring(time - OPEN - 0.27, 12.5, 0.58), 0.02);
  const born = smooth(time, OPEN + 0.27, OPEN + 0.33);
  const unit = scaleAt(HALO * grow) * grow * near;
  let y = heightOf(HALO * grow) * near + LOWER;
  let long = 0.36 * unit * size;
  let short = long * (0.2917 + 0.7083 * (1 - smooth(time, OPEN + 0.27, OPEN + 0.47)));
  let thick = 0.034 * unit * (0.35 + 0.65 * min(size, 1)) * born;
  const flare = time > OPEN + 0.45 ? 0.9 * exp(-(time - OPEN - 0.45) * 7) : 0;
  let power = 14 * born * (1 + flare) * (1 + 0.05 * Math.sin(time * 5.1));
  let closer = 1;
  let body = [0, LOWER, near, 1];
  let gate = [0, 0, GLOW];
  if (gone > 0) {
    const far = Math.hypot(width, height) * 1.3;
    closer = exp(Math.log(far / long) * gone ** 1.7);
    const flat = smooth(gone, 0, 0.5);
    short = long * closer * ((short / long) * (1 - flat) + flat);
    long *= closer;
    y *= 1 - smooth(gone, 0, 0.72);
    thick *= closer ** 0.3;
    power *= 1 - 0.55 * smooth(gone, 0.45, 1);
    body = [0, LOWER - 0.55 * gone * gone, near * (1 + 1.1 * gone * gone), 1 - smooth(gone, 0.25, 0.85)];
    gate = [smooth(gone, 0.04, 0.2), 3.2 * (1 - smooth(gone, 0.1, 0.66)) ** 1.5, GLOW];
  }
  const flash = exp(-max(0, time - OPEN - 0.05) * 5.5) * smooth(time, OPEN - 0.06, OPEN + 0.05);
  return {
    body,
    gate,
    ring: [0, y, long, short],
    tube: [max(thick, 1e-4), power],
    source: [
      0,
      heightOf((0.8 + 0.185 * smooth(time, OPEN + 0.09, OPEN + 0.33)) * grow) * near + LOWER,
    ] as const,
    rays: [0.42 * flash, 0.8 + 0.15 * smooth(time, OPEN, OPEN + 0.4)],
    burst: [0, heightOf(0.55 * grow) * near + LOWER, time - OPEN - 0.02, 1 - smooth(gone, 0.3, 0.9)] as const,
    fly: [0, y, closer ** 0.8],
  };
}

/** The angle, speed, drag and size of every spark, then the delay, life, lift and colour. */
export function sparks(): number[][] {
  let seed = 7;
  const any = (from: number, to: number) => {
    seed = Number((BigInt(seed) * 1664525n + 1013904223n) & 0xffffffffn);
    return from + ((to - from) * (seed >>> 8)) / 16777216;
  };
  const burst = Array.from({ length: 90 }, (_, index) => {
    const isStar = index % 5 === 0;
    const angle = index % 4 !== 0 ? any(-0.35, 3.49) : any(0, 6.283);
    const speed = any(0.5, 2.9) * (isStar ? 1.15 : 1);
    const drag = any(3.2, 6);
    const size = isStar ? -any(0.02, 0.046) : any(0.007, 0.019);
    return [angle, speed, drag, size, any(-0.01, 0.1), any(0.45, 1.25), any(-0.03, 0.05), any(0, 1)];
  });
  const motes = Array.from({ length: 16 }, (_, index) => {
    const rise = any(0.05, 0.12);
    const size = any(0.006, 0.014);
    const delay = 0.65 + any(0, 1.6);
    return [index * 2.4, rise, -1, size, delay, any(1.3, 2.2), any(0.01, 0.03), any(0, 0.5)];
  });
  const glints = GLINTS.map(([x, y, at, size]) => [x, y, 0, -size, at - 0.2 - OPEN - 0.02, 0.4, 0, 0.8]);
  return [...burst, ...motes, ...glints];
}
