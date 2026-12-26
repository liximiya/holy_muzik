import { FlashList, type FlashListProps, type FlashListRef } from '@shopify/flash-list';
import { useEffect, useRef, type Ref } from 'react';

/**
 * When something is added above, FlashList holds the visible rows in their place. That is good for
 * a chat, but here the best result or a song just liked would slip out of sight over the top edge.
 */
const NOTHING_HELD = { disabled: true };

/** Every long list of the app. */
export function List<Item>(props: FlashListProps<Item> & { ref?: Ref<FlashListRef<Item>> }) {
  return (
    <FlashList
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
      maintainVisibleContentPosition={NOTHING_HELD}
      {...props}
    />
  );
}

/** For a list that answers a question: a new `question` is answered from the beginning. */
export function useAnswerFromTop<Item>(question: string) {
  const list = useRef<FlashListRef<Item>>(null);
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [question]);
  return list;
}
