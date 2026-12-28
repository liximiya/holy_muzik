import { holy } from './bridge';
import { setSeen } from './holy-player/beat';

type State = 'active' | 'background';
type Listener = (state: State) => void;

const listeners = new Set<Listener>();

/** The app is in the background while its window is hidden. */
const AppState = {
  isAvailable: true,
  currentState: 'active' as State,
  addEventListener(name: string, listener: Listener) {
    if (name === 'change') listeners.add(listener);
    return { remove: () => void listeners.delete(listener) };
  },
};

holy.on('window:seen', (isSeen: boolean) => {
  setSeen(isSeen);
  const next: State = isSeen ? 'active' : 'background';
  if (next === AppState.currentState) return;
  AppState.currentState = next;
  for (const listener of [...listeners]) listener(next);
});

export default AppState;
