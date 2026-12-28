import { Film } from './film';
import { createPainter, type Size } from './painter';
import { FLIGHT, OPEN, WHOLE } from './stage';

/** Before this moment there is no halo to fly through. */
const READY_TO_OPEN = 1.05;
const MELTING = 0.22;

/** What the page tells the intro. */
export type Order = { canvas: OffscreenCanvas; size: Size } | { size: Size } | 'ready' | 'hurry';
/** And what it hears: the light burns, we are flying in, it is over. */
export type News = 'begun' | 'opening' | 'over';

const say = (news: News) => postMessage(news);
let isAppReady = false;
let isHurried = false;
let size: Size;

addEventListener('message', ({ data }: MessageEvent<Order>) => {
  if (data === 'ready') isAppReady = true;
  else if (data === 'hurry') isHurried = true;
  else {
    size = data.size;
    if ('canvas' in data) play(data.canvas).catch(() => say('over'));
  }
});

/** All of it goes on in a thread of its own: the app is loading meanwhile, and would hold every picture up. */
async function play(canvas: OffscreenCanvas) {
  let isBroken = false;
  const [paint, film] = await Promise.all([
    createPainter(canvas, () => size),
    Film.open('/intro/holy_intro.mp4', () => (isBroken = true)),
  ]);
  // The first use of every shader takes long, so all of them are used once before anything moves.
  paint(OPEN + 0.2, 0, 0, null);
  paint(0, 0, 1, null);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  let [last, time, gone, melted] = [0, 0, 0, 0];
  let way: 'halo' | 'melting' | null = null;
  const step = (now: number) => {
    const passed = last === 0 ? 0 : Math.min(0.05, (now - last) / 1000);
    if (last === 0) say('begun');
    last = now;
    time += passed;
    if (isAppReady && !way) {
      if (isHurried && time < READY_TO_OPEN) way = 'melting';
      else if (time >= (isHurried ? READY_TO_OPEN : WHOLE)) way = 'halo';
      if (way === 'halo') say('opening');
    }
    if (way === 'halo') gone = Math.min(1, gone + passed / FLIGHT);
    if (way === 'melting') melted = Math.min(1, melted + passed / MELTING);
    const picture = film.at(time);
    paint(time, gone, 1 - melted, picture);
    picture?.close();
    if (gone >= 1 || melted >= 1 || isBroken) {
      film.close();
      say('over');
    } else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
