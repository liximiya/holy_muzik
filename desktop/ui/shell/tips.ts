import { translate, type MessageKey } from '@/i18n';

/** The first name appears after a rest, and the next ones at once while the mouse goes along the buttons. */
const REST_MS = 420;
const WARM_MS = 500;
/** Anything larger is a picture or a line of a list, and speaks for itself. */
const LARGEST = 84;
const AIR = 8;

const KEYS: [MessageKey, string][] = [
  ['player.play', '␣'],
  ['player.pause', '␣'],
  ['player.nextTrack', 'Ctrl →'],
  ['player.previousTrack', 'Ctrl ←'],
  ['player.shuffleOff', 'S'],
  ['player.shuffleOn', 'S'],
  ['player.repeatOff', 'R'],
  ['player.repeatAll', 'R'],
  ['player.repeatOne', 'R'],
  ['player.lyrics', 'T'],
  ['player.queue', 'Q'],
  ['player.volume', 'Ctrl ↑ ↓'],
  ['player.close', 'P'],
  ['track.like', 'L'],
  ['track.unlike', 'L'],
  ['common.back', 'Esc'],
];

/** A button that is only a sign. */
function signUnder(target: EventTarget | null): HTMLElement | null {
  const button = (target as Element | null)?.closest?.<HTMLElement>('[data-press][aria-label]');
  if (!button || button.textContent?.trim()) return null;
  return button.offsetWidth <= LARGEST && button.offsetHeight <= LARGEST ? button : null;
}

/** Says what a button does when the mouse rests on it. */
export function listenToMouse(): () => void {
  const tip = document.createElement('div');
  tip.id = 'tip';
  tip.setAttribute('aria-hidden', 'true');
  document.body.append(tip);
  let over: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hiddenAt = 0;

  const hide = () => {
    clearTimeout(timer);
    if (tip.dataset.shown) hiddenAt = Date.now();
    delete tip.dataset.shown;
  };
  const show = (button: HTMLElement) => {
    const label = button.getAttribute('aria-label');
    if (!label || !button.isConnected) return;
    // The key of a song that plays says nothing about the other songs on the page.
    const isMain = !!button.closest('[data-main]');
    const key = KEYS.find(([name]) => translate(name) === label)?.[1];
    tip.replaceChildren(label);
    if (key && (isMain || label === translate('common.back'))) {
      const sign = document.createElement('kbd');
      sign.textContent = key;
      tip.append(sign);
    }
    const place = button.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = tip;
    const left = place.left + (place.width - width) / 2;
    const top = place.top - height - AIR;
    const x = Math.max(AIR, Math.min(window.innerWidth - width - AIR, left));
    // The buttons of the window lie along its upper edge.
    const y = top < 40 ? place.bottom + AIR : top;
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    tip.dataset.shown = 'yes';
  };

  const onOver = ({ target, pointerType }: PointerEvent) => {
    if (pointerType === 'touch') return;
    const button = signUnder(target);
    if (button === over) return;
    over = button;
    hide();
    if (!button) return;
    const isBright = getComputedStyle(button).backgroundColor === 'rgb(255, 255, 255)';
    button.dataset.sign ??= isBright ? 'bright' : 'plain';
    const isWarm = Date.now() - hiddenAt < WARM_MS;
    timer = setTimeout(() => show(button), isWarm ? 0 : REST_MS);
  };
  const onLeave = () => {
    over = null;
    hide();
  };
  window.addEventListener('pointerover', onOver);
  document.documentElement.addEventListener('pointerleave', onLeave);
  for (const event of ['pointerdown', 'wheel', 'keydown', 'blur']) window.addEventListener(event, hide, true);
  return () => {
    window.removeEventListener('pointerover', onOver);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    for (const event of ['pointerdown', 'wheel', 'keydown', 'blur'])
      window.removeEventListener(event, hide, true);
    clearTimeout(timer);
    tip.remove();
  };
}
