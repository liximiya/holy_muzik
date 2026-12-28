/** The intro begins before the app is even read from the disk, in a small script of its own: see `begin.ts`. */
declare global {
  interface Window {
    holyIntro?: { leave: () => void };
  }
}

const NOTE = 'no-intro';

export function setIntro(isWanted: boolean): void {
  if (isWanted) localStorage.removeItem(NOTE);
  else localStorage.setItem(NOTE, '1');
}

/** The app is drawn and can be shown. */
export const leaveIntro = () => window.holyIntro?.leave();
