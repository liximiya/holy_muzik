import { useLayoutEffect, useRef, type ReactNode } from 'react';

import { CoverDeck as Deck } from '@/components/player/CoverDeck';
import type { PlayerLayout } from '@/components/player/layout';
import { PlayerHalo as Ring } from '@/components/player/PlayerHalo';
import { usePlayerView } from '@/store/playerView';

/** The cover gives way to the words and comes back to the middle: it goes there, and does not jump. */
function Moving({ layout, children }: { layout: PlayerLayout; children: ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  const before = useRef(layout);
  useLayoutEffect(() => {
    const { full: from, width, height } = before.current;
    before.current = layout;
    const to = layout.full;
    const isSame = from.x === to.x && from.y === to.y && from.size === to.size;
    // A window that changes its size leads the cover itself, and in the dock nobody sees it.
    if (isSame || width !== layout.width || height !== layout.height) return;
    if (!usePlayerView.getState().isVisible || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const scale = from.size / to.size;
    const [x, y] = [from.x - to.x * scale, from.y - to.y * scale];
    place.current?.animate(
      [{ transform: `translate(${x}px, ${y}px) scale(${scale})` }, { transform: 'none' }],
      {
        duration: 480,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
      },
    );
  }, [layout]);
  return (
    <div
      ref={place}
      data-deck=""
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', transformOrigin: '0 0' }}
    >
      {children}
    </div>
  );
}

export function CoverDeck({ layout }: { layout: PlayerLayout }) {
  return (
    <Moving layout={layout}>
      <Deck layout={layout} />
    </Moving>
  );
}

export function PlayerHalo({ layout }: { layout: PlayerLayout }) {
  return (
    <Moving layout={layout}>
      <Ring layout={layout} />
    </Moving>
  );
}
