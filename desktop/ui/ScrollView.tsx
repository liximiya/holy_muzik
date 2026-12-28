import { useCallback, useLayoutEffect, useRef, useState, type Ref } from 'react';
import type { ScrollViewProps, StyleProp, ViewStyle } from 'react-native';
import Original from 'react-native-web/dist/exports/ScrollView';

import { followMouse } from './drag';
import { fade } from './useFadingEdges';

const Plain = Original;

type Node = HTMLElement | null;

function join(ref: Ref<Node> | undefined, node: Node) {
  if (typeof ref === 'function') return ref(node);
  if (ref) ref.current = node;
}

/** After so long without a turn of the wheel the page has come to rest. */
const REST_MS = 160;

/** What scrolls also tells when the user begins and ends to scroll it, with the wheel or by pulling it. */
export default function ScrollView({
  ref,
  style,
  fadingEdgeLength,
  snapToInterval,
  contentOffset,
  ...props
}: ScrollViewProps & { ref?: Ref<Node> }) {
  const latest = useRef(props);
  const hasStarted = useRef(false);
  useLayoutEffect(() => {
    latest.current = props;
  });
  // A browser begins every list at its top.
  const [start] = useState(contentOffset);
  const { horizontal } = props;
  const isLocked = props.scrollEnabled === false;

  const attach = useCallback(
    (node: Node) => {
      join(ref, node);
      if (!node) return;
      if (start && !hasStarted.current) {
        hasStarted.current = true;
        node.scrollTo(start.x, start.y);
      }
      const event = () =>
        ({ nativeEvent: { contentOffset: { x: node.scrollLeft, y: node.scrollTop } } }) as never;
      let resting: ReturnType<typeof setTimeout> | undefined;
      const begin = () => {
        if (resting === undefined) latest.current.onScrollBeginDrag?.(event());
        clearTimeout(resting);
        resting = setTimeout(() => {
          resting = undefined;
          latest.current.onScrollEndDrag?.(event());
          latest.current.onMomentumScrollEnd?.(event());
        }, REST_MS);
      };
      const onWheel = ({ deltaX, deltaY, shiftKey }: WheelEvent) => {
        if (horizontal ? deltaX !== 0 || shiftKey : deltaY !== 0) begin();
      };
      node.addEventListener('wheel', onWheel, { passive: true });
      const stop =
        horizontal && !isLocked
          ? followMouse(node, { step: snapToInterval ?? undefined, onPull: begin })
          : undefined;
      return () => {
        node.removeEventListener('wheel', onWheel);
        clearTimeout(resting);
        stop?.();
        join(ref, null);
      };
    },
    [ref, horizontal, isLocked, snapToInterval, start],
  );

  const edges =
    typeof fadingEdgeLength === 'number'
      ? { start: fadingEdgeLength, end: fadingEdgeLength }
      : fadingEdgeLength;
  const mask = edges && fade(edges.start, edges.end, horizontal ?? false);
  return (
    <Plain
      {...props}
      ref={attach}
      style={[
        style,
        mask && ({ maskImage: mask } as StyleProp<ViewStyle>),
        isLocked && ({ overflow: 'hidden' } as const),
      ]}
    />
  );
}
