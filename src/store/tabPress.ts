import { useEffect } from 'react';
import { create } from 'zustand';

/** The open tab was pressed again: its screen goes back to the beginning. */
const useTabPress = create<{ tab: number; times: number }>()(() => ({ tab: -1, times: 0 }));

export function pressTab(tab: number): void {
  useTabPress.setState(({ times }) => ({ tab, times: times + 1 }));
}

export function useOnTabPress(tab: number, action: () => void): void {
  useEffect(
    () =>
      useTabPress.subscribe((state) => {
        if (state.tab === tab) action();
      }),
    [action, tab],
  );
}
