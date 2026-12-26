import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';

/**
 * The app draws under the system bars, so Android no longer moves it above the keyboard itself.
 * The strip of system buttons under the keyboard is not counted: add `insets.bottom`.
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) =>
      // With a keyboard on a cable nothing is on the screen, and the height comes out negative.
      setHeight(Math.max(0, event.endCoordinates.height)),
    );
    const hidden = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}
