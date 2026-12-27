import { Fragment, useState, type ReactElement } from 'react';
import { ScrollView } from 'react-native';

import { useRoom } from '@/hooks/useDock';
import { useSides } from '@/hooks/useSides';
import { device } from '@/lib/device';

/** Above the cards: the ring of a remote goes around them. */
const AIR = 6;

interface Props<Item> {
  items: readonly Item[];
  keyOf: (item: Item) => string;
  /** Of every card. */
  width: number;
  height: number;
  /** Between the cards. */
  gap: number;
  /** Before the first card and after the last one. */
  side: number;
  /** A card before all the others. */
  first?: ReactElement | false;
  children: (item: Item, index: number) => ReactElement;
}

/**
 * Cards of one size in a line to pull aside. Where each of them stands is known, so unlike a long
 * list it does not measure itself several times over before it is ready. The cards beyond the
 * edge of the screen are made as soon as the line is pulled.
 */
export function Row<Item>({ items, keyOf, width, height, gap, side, first, children }: Props<Item>) {
  const { width: room } = useRoom();
  // The line begins where the page begins, but what is pulled aside goes on to the edge of the screen.
  const { left, right } = useSides();
  const seen = left + room + right;
  const cardsUpTo = (x: number) => Math.ceil((x - left - side) / (width + gap));
  const [pulled, setPulled] = useState(0);
  const reach = (x: number) => setPulled((before) => Math.max(before, cardsUpTo(x + seen * 2)));
  // The arrows of a remote need a card to go to.
  const made = Math.max(pulled, cardsUpTo(seen) + (device.isTv ? 1 : 0));

  const before = first ? 1 : 0;
  const all = items.length + before;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={48}
      onScrollBeginDrag={({ nativeEvent }) => reach(nativeEvent.contentOffset.x)}
      onScroll={({ nativeEvent }) => reach(nativeEvent.contentOffset.x)}
      style={{ height: height + AIR, marginLeft: -left, marginRight: -right }}
      contentContainerStyle={{
        width: left + side + all * (width + gap) - gap + side + right,
        paddingLeft: left + side,
        paddingTop: AIR,
        gap,
      }}
    >
      {first}
      {items.slice(0, made - before).map((item, index) => (
        <Fragment key={keyOf(item)}>{children(item, index)}</Fragment>
      ))}
    </ScrollView>
  );
}
