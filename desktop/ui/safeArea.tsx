import type { ReactNode } from 'react';
import { SafeAreaFrameContext, SafeAreaInsetsContext, type EdgeInsets } from 'react-native-safe-area-context';

export * from 'react-native-safe-area-context';

/** The buttons of the window lie over the page, as the clock of a phone does. */
export const BAR = 36;

const insets: EdgeInsets = { top: BAR, right: 0, bottom: 0, left: 0 };

export const initialWindowMetrics = {
  insets,
  frame: { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight },
};

/** The library measures the notch of a phone in the browser. Here the bar is always the same. */
export function SafeAreaProvider({ children }: { children?: ReactNode }) {
  return (
    <SafeAreaFrameContext.Provider value={initialWindowMetrics.frame}>
      <SafeAreaInsetsContext.Provider value={insets}>{children}</SafeAreaInsetsContext.Provider>
    </SafeAreaFrameContext.Provider>
  );
}
