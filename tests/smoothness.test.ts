import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({
  fingerprint: 'samsung/pa1qxxx/pa1q:16/BP2A.250605.031/release-keys',
  heavy: () => {},
  visit: (_state: string) => {},
  watch: vi.fn(),
  saved: new Map<string, string>(),
}));

vi.mock('holy-player', () => ({
  default: {
    getDevice: () => ({ isLowRam: false, isPowerSaving: false, ramMb: 11000, allowsBlur: true }),
    watchSmoothness: phone.watch,
    addListener: (_name: string, listener: () => void) => {
      phone.heavy = listener;
      return { remove: () => undefined };
    },
  },
}));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.2.0' } } }));
vi.mock('react-native', () => ({
  Platform: { OS: 'android', constants: { Fingerprint: phone.fingerprint } },
  AppState: {
    currentState: 'active',
    addEventListener: (_name: string, listener: (state: string) => void) => {
      phone.visit = listener;
      return { remove: () => undefined };
    },
  },
}));
vi.mock('@/store/storage', () => ({
  persistentStorage: {
    getItem: (key: string) => phone.saved.get(key) ?? null,
    setItem: (key: string, value: string) => void phone.saved.set(key, value),
    removeItem: (key: string) => void phone.saved.delete(key),
  },
}));

/** Starts the app anew: what was only in memory is forgotten, the settings are kept. */
async function launch() {
  vi.resetModules();
  phone.watch.mockClear();
  const { watchSmoothness } = await import('@/services/smoothness');
  const { useSettings, changeSettings } = await import('@/store/settings');
  const { useTired } = await import('@/store/tired');
  const { isGlassTooHeavy, isStrongPhone } = await import('@/lib/device');
  const stop = watchSmoothness();
  return {
    stop,
    isStrongPhone,
    changeSettings,
    isWatching: () => phone.watch.mock.lastCall?.[0] === true,
    isLight: () => useTired.getState().isTired || isGlassTooHeavy(useSettings.getState()),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  phone.saved.clear();
});
afterEach(() => void vi.useRealTimers());

describe('watchSmoothness', () => {
  it('does not judge the phone by the first seconds', async () => {
    const app = await launch();
    vi.advanceTimersByTime(9_000);
    expect(app.isWatching()).toBe(false);
    vi.advanceTimersByTime(2_000);
    expect(app.isWatching()).toBe(true);
    app.stop();
    expect(app.isWatching()).toBe(false);
  });

  it('makes the glass light at once, and tries real glass again when the app comes back', async () => {
    const app = await launch();
    phone.heavy();
    expect(app.isLight()).toBe(true);
    phone.visit('background');
    phone.visit('active');
    expect(app.isLight()).toBe(false);
  });

  it('gives up after three times in a row, and the next start is light from the first frame', async () => {
    const app = await launch();
    for (let i = 0; i < 3; i++) {
      phone.visit('active');
      phone.heavy();
    }
    phone.visit('background');
    phone.visit('active');
    expect(app.isLight()).toBe(true);
    expect((await launch()).isStrongPhone).toBe(false);
  });

  it('forgets old trouble after two quiet minutes', async () => {
    const app = await launch();
    for (let i = 0; i < 5; i++) {
      phone.heavy();
      phone.visit('active');
      vi.advanceTimersByTime(121_000);
    }
    expect(app.isLight()).toBe(false);
    expect((await launch()).isStrongPhone).toBe(true);
  });

  it('gives a new version of the app another chance', async () => {
    const app = await launch();
    app.changeSettings({ heavy: { version: '1.1.0', times: 3 } });
    expect((await launch()).isStrongPhone).toBe(true);
  });

  it('leaves alone a phone whose owner has chosen the glass, and does not watch while hidden', async () => {
    const app = await launch();
    app.changeSettings({ glass: 'real' });
    vi.advanceTimersByTime(20_000);
    expect(app.isWatching()).toBe(false);
    app.changeSettings({ glass: 'auto' });
    phone.visit('background');
    vi.advanceTimersByTime(20_000);
    expect(app.isWatching()).toBe(false);
  });
});
