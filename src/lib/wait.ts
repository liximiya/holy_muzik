type Timer = (ms: number) => Promise<unknown>;

let timer: Timer = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function setTimer(next: Timer): void {
  timer = next;
}

/**
 * A pause that is over in time with the screen off too. React Native pauses JS timers then, so
 * nothing the music depends on may wait for `setTimeout`: it would fall silent in a pocket.
 */
export async function wait(ms: number): Promise<void> {
  await timer(ms);
}
