import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ViewProps } from 'react-native';
import { View } from 'react-native';

/** Something that paints itself on a canvas as large as its view. */
export interface Painted<Props> {
  update(props: Props): void;
  resize(width: number, height: number): void;
  release(): void;
}

/** A view that one of the painters fills. The props of the view itself go to it, and all of them to the painter. */
export function Surface<Props extends ViewProps>({
  create,
  props,
}: {
  create: (canvas: HTMLCanvasElement) => Painted<Props>;
  props: Props;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<Painted<Props> | null>(null);
  const [make] = useState(() => create);
  useLayoutEffect(() => {
    const element = canvas.current!;
    const made = make(element);
    painter.current = made;
    const watch = new ResizeObserver(() => {
      made.resize(element.clientWidth, element.clientHeight);
    });
    watch.observe(element);
    return () => {
      watch.disconnect();
      made.release();
      painter.current = null;
    };
  }, [make]);
  useEffect(() => painter.current?.update(props));
  const { style, pointerEvents, nativeID } = props;
  return (
    <View style={style} pointerEvents={pointerEvents} nativeID={nativeID}>
      <canvas
        ref={canvas}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
      />
    </View>
  );
}

export const sharpness = () => window.devicePixelRatio || 1;

/** As `processColor` of the app gives it: opacity, red, green, blue. */
export function channels(tint: unknown): [number, number, number, number] {
  const color = typeof tint === 'number' ? tint >>> 0 : 0;
  return [(color >>> 16) & 255, (color >>> 8) & 255, color & 255, (color >>> 24) / 255];
}

export function css(tint: unknown): string {
  const [red, green, blue, opacity] = channels(tint);
  return `rgba(${red},${green},${blue},${opacity.toFixed(3)})`;
}
