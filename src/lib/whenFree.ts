/** Between two pieces of work: touches and pictures come first. */
const PAUSE_MS = 50;

const waiting: (() => void)[] = [];
let isBusy = false;

/**
 * Work that nobody waits for, like the parts of a page below the edge of the screen. It is done piece
 * by piece as soon as the phone has nothing else to do. Returns how to give it up.
 */
export function whenFree(work: () => void): () => void {
  waiting.push(work);
  goOn();
  return () => {
    const place = waiting.indexOf(work);
    if (place >= 0) waiting.splice(place, 1);
  };
}

function goOn() {
  if (isBusy || waiting.length === 0) return;
  isBusy = true;
  setTimeout(() => requestIdleCallback(doNext), PAUSE_MS);
}

function doNext() {
  isBusy = false;
  const work = waiting.shift();
  goOn();
  work?.();
}
