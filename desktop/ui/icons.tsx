import { SignView } from 'holy-player';
import { processColor } from 'react-native';

import type { Icon, IconProps } from '@/components/ui/icons';

export * from '@/components/ui/icons';

function icon(parts: string): Icon {
  function DrawnIcon({ size = 24, color = '#FFFFFF', strokeWidth = 1.8 }: IconProps) {
    return (
      <SignView
        parts={parts}
        tint={processColor(color)}
        thickness={strokeWidth}
        isFilled={false}
        style={{ width: size, height: size }}
      />
    );
  }
  return Object.assign(DrawnIcon, { parts });
}

/** Music lies on a computer here, and not on a phone. */
export const Phone = icon(
  'line M5.4 4.4h13.2a2.2 2.2 0 0 1 2.2 2.2v7.6a2.2 2.2 0 0 1-2.2 2.2H5.4a2.2 2.2 0 0 1-2.2-2.2V6.6a2.2 2.2 0 0 1 2.2-2.2Z\nline M12 16.4v3.4M8.4 19.8h7.2',
);

const SPEAKER = 'shape M3.8 9.7v4.6h3.4l4.9 4.1V5.6L7.2 9.7Z';
export const Quiet = icon(`${SPEAKER}\nline M15.6 9.2a4 4 0 0 1 0 5.6`);
export const Silent = icon(`${SPEAKER}\nline M15.8 9.7l4.6 4.6M20.4 9.7l-4.6 4.6`);

/** Back from the small window to the whole one. */
export const Large = icon('line M14 4.5h5.5V10M19.2 4.8l-6 6\nline M10 19.5H4.5V14M4.8 19.2l6-6');
