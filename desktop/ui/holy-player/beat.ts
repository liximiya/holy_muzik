/** One clock for everything that moves by itself. */
export interface Mover {
  /** It changes once in so many sixtieths of a second. */
  readonly every: number;
  /** Returns false when it has come to rest. */
  onBeat(seconds: number): boolean;
}

const SIXTIETH = 1000 / 60;
/** Without music and without a hand on the mouse everything comes to rest. */
const PATIENCE_MS = 20_000;
/** While another program is in front, a third of the frames is enough. */
const ASIDE = 3;

const seats = new Map<Mover, number>();
let frame = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let isSeen = true;
let isAside = false;
let touchedAt = performance.now();

export function join(mover: Mover): void {
  if (!seats.has(mover)) seats.set(mover, performance.now());
  schedule();
}

export const leave = (mover: Mover) => void seats.delete(mover);

/** Nothing moves in a window that nobody sees. */
export function setSeen(value: boolean): void {
  isSeen = value;
  wake();
}

export function setAside(value: boolean): void {
  isAside = value;
  wake();
}

function wake() {
  touchedAt = performance.now();
  schedule();
}

const isPlaying = () => navigator.mediaSession.playbackState === 'playing';
const isResting = () => !isPlaying() && performance.now() - touchedAt > PATIENCE_MS;
const stepOf = ({ every }: Mover) => (isAside ? Math.max(ASIDE, every) : every) * SIXTIETH - 5;

function schedule() {
  if (frame || timer !== undefined || !isSeen || seats.size === 0 || isResting()) return;
  // A frame that nothing is painted in costs too: the browser is not woken before the next one is due.
  const now = performance.now();
  let next = Infinity;
  for (const [mover, last] of seats) next = Math.min(next, last + stepOf(mover) - now);
  if (next < 9) frame = requestAnimationFrame(tick);
  else {
    timer = setTimeout(() => {
      timer = undefined;
      frame = requestAnimationFrame(tick);
    }, next - 4);
  }
}

function tick(now: number) {
  frame = 0;
  for (const [mover, last] of [...seats]) {
    const passed = now - last;
    if (passed < stepOf(mover)) continue;
    if (mover.onBeat(Math.min(0.15, passed / 1000))) seats.set(mover, now);
    else seats.delete(mover);
  }
  schedule();
}

for (const event of ['pointermove', 'pointerdown', 'wheel', 'keydown'])
  window.addEventListener(event, wake, { capture: true, passive: true });
window.addEventListener('focus', () => setAside(false));
window.addEventListener('blur', () => setAside(true));
