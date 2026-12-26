import { create } from 'zustand';

/** True while the phone does not keep up with real glass. Not kept: every time the app opens it is asked again. */
export const useTired = create<{ isTired: boolean }>(() => ({ isTired: false }));
