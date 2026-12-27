import { Children, isValidElement, type ReactNode } from 'react';

import { useInTurn } from '@/hooks/useInTurn';

/**
 * Parts of a long page, most of them below the edge of the screen. They come one after another, so
 * a finger never has to wait for all of them.
 */
export function Parts({ children }: { children: ReactNode }) {
  const parts = Children.toArray(children).filter(isValidElement);
  const keyOf = ({ key }: (typeof parts)[number]) => String(key);
  const isTurnOf = useInTurn(parts.map(keyOf));
  return parts.filter((part) => isTurnOf(keyOf(part)));
}
