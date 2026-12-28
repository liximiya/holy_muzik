import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Appear } from '@/components/ui/Appear';
import { isComputer } from '@/lib/computer';
import { device } from '@/lib/device';

interface Props<T extends string> {
  values: readonly T[];
  value: T;
  onChange: (value: T) => void;
  children: (value: T) => ReactNode;
}

/** The neighbours are made ready once the open page has settled. */
const NEIGHBOURS_AFTER_MS = 500;

/** Parts of a screen side by side: a finger moves from one to the next. A remote and a mouse only choose. */
export function Pages<T extends string>(props: Props<T>) {
  if (!device.isTv && !isComputer) return <Swiped {...props} />;
  return (
    <Appear key={props.value} duration={220} style={styles.fill}>
      {props.children(props.value)}
    </Appear>
  );
}

function Swiped<T extends string>({ values, value, onChange, children }: Props<T>) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [width, setWidth] = useState(0);
  const [start, setStart] = useState({ x: 0, y: 0 });
  const [ready, setReady] = useState<readonly T[]>([value]);
  const index = values.indexOf(value);
  /** The page that is mostly on the screen. */
  const seen = useRef(index);
  /** On the way to a page chosen by its name those in between are only passed by. */
  const target = useRef<number | null>(null);
  const placedAt = useRef(0);

  if (!ready.includes(value)) setReady([...ready, value]);
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setReady((known) => values.filter((one, at) => known.includes(one) || Math.abs(at - index) === 1)),
      NEIGHBOURS_AFTER_MS,
    );
    return () => clearTimeout(timer);
  }, [index, values]);

  useEffect(() => {
    if (width === 0 || placedAt.current !== width || seen.current === index) return;
    target.current = index;
    seen.current = index;
    scroll.current?.scrollTo({ x: index * width, animated: true });
  }, [index, width]);

  /** At the start, and when the phone has been turned. */
  function place(next: number) {
    if (next === width) return;
    placedAt.current = next;
    target.current = null;
    seen.current = index;
    setStart({ x: index * next, y: 0 });
    setWidth(next);
  }

  return (
    <View style={styles.fill} onLayout={({ nativeEvent }) => place(nativeEvent.layout.width)}>
      {width > 0 && (
        <ScrollView
          // It stands at its page only from its very beginning: while it is empty there is nowhere to scroll.
          key={width}
          contentOffset={start}
          ref={scroll}
          horizontal
          pagingEnabled
          overScrollMode="never"
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScrollBeginDrag={() => (target.current = null)}
          onScroll={({ nativeEvent }) => {
            if (placedAt.current !== width) return;
            const next = Math.round(nativeEvent.contentOffset.x / width);
            if (target.current !== null) {
              if (next === target.current) target.current = null;
              return;
            }
            const page = values[next];
            if (next === seen.current || page === undefined) return;
            seen.current = next;
            onChange(page);
          }}
          style={styles.fill}
        >
          {values.map((one) => (
            <View
              key={one}
              style={{ width }}
              // What is beside the screen is not read aloud.
              importantForAccessibility={one === value ? 'auto' : 'no-hide-descendants'}
            >
              {ready.includes(one) && children(one)}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
