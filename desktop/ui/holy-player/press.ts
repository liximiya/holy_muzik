/** Buttons give in under a finger, or under the button of a mouse. */
const EASE_OUT = 'cubic-bezier(0.23,1,0.32,1)';

const buttons = new WeakMap<HTMLElement, Animation>();

function go(button: HTMLElement, to: Keyframe, duration: number, fill: FillMode) {
  const { scale, filter } = getComputedStyle(button);
  buttons.get(button)?.cancel();
  buttons.set(button, button.animate([{ scale, filter }, to], { duration, easing: EASE_OUT, fill }));
}

/** On a phone a button has a number; here it is the element itself. */
export function sink(button: unknown, scale: number): void {
  go(button as HTMLElement, { scale: String(scale), filter: 'opacity(0.82)' }, 120, 'forwards');
}

export function rise(button: unknown): void {
  go(button as HTMLElement, { scale: '1', filter: 'opacity(1)' }, 180, 'none');
}
