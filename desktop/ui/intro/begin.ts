import { FLIGHT } from './stage';
import type { News, Order } from './worker';

/** If it has not begun by then, there is just no intro. */
const LONGEST_START = 3000;
/** And if the app does not open, its own words about that must be seen. */
const LONGEST = 15_000;

/** The sign of the app opens its wings while the app itself is loading behind it, and we fly in through the halo. */
function begin() {
  if (localStorage.getItem('no-intro') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.id = 'intro';
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100vw',
    height: '100vh',
    zIndex: '60',
  });
  document.body.append(canvas);
  const sizeOf = () => ({ width: innerWidth, height: innerHeight, scale: Math.min(2, devicePixelRatio) });
  const worker = new Worker('/intro/worker.js');
  const tell = (order: Order, moved: Transferable[] = []) => worker.postMessage(order, moved);
  const surface = canvas.transferControlToOffscreen();
  tell({ canvas: surface, size: sizeOf() }, [surface]);

  const hurry = (event: Event) => {
    if (event instanceof KeyboardEvent && event.repeat) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    tell('hurry');
  };
  const onResize = () => tell({ size: sizeOf() });
  const end = () => {
    clearTimeout(givingUp);
    window.removeEventListener('keydown', hurry, { capture: true });
    window.removeEventListener('resize', onResize);
    worker.terminate();
    canvas.remove();
    delete window.holyIntro;
  };
  let givingUp = setTimeout(end, LONGEST_START);
  window.addEventListener('keydown', hurry, { capture: true });
  window.addEventListener('resize', onResize);
  canvas.addEventListener('pointerdown', hurry);
  worker.onerror = end;
  worker.onmessage = ({ data }: MessageEvent<News>) => {
    if (data === 'over') return end();
    if (data === 'opening') return letIn();
    clearTimeout(givingUp);
    givingUp = setTimeout(end, LONGEST);
  };
  window.holyIntro = { leave: () => tell('ready') };
}

/** The app comes closer while we fly to it. */
function letIn() {
  document.getElementById('root')?.animate([{ scale: 1.14 }, { scale: 1 }], {
    duration: FLIGHT * 850,
    delay: FLIGHT * 150,
    fill: 'backwards',
    easing: 'cubic-bezier(0.25, 0.6, 0.3, 1)',
  });
}

begin();
