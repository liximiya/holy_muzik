import type { ViewProps } from 'react-native';

import { join, leave, type Mover } from './beat';
import { pulse } from './sound';
import { sharpness, Surface, type Painted } from './surface';

type Props = ViewProps & { isMoving: boolean; barHeight: number };

const REST = [0.45, 0.8, 0.34, 0.6];
const PACE = [6.8, 5.1, 8.3, 5.8];

/** Four bars that jump to the bass: they mark the song that is playing now. */
class Bars implements Painted<Props>, Mover {
  readonly every = 2;
  private readonly context: CanvasRenderingContext2D;
  private props: Props | null = null;
  private readonly heights = [...REST];
  private time = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d')!;
  }

  update(props: Props) {
    this.props = props;
    join(this);
  }

  resize(width: number, height: number) {
    this.canvas.width = Math.round(width * sharpness());
    this.canvas.height = Math.round(height * sharpness());
    this.paint();
    join(this);
  }

  onBeat(seconds: number) {
    if (this.canvas.clientWidth === 0) return false;
    const isMoving = this.props?.isMoving ?? false;
    this.time = (this.time + seconds) % 3600;
    const level = isMoving ? pulse() : 0;
    let isChanging = false;
    this.heights.forEach((height, index) => {
      const wave = 0.5 + 0.5 * Math.sin(this.time * PACE[index]! + index * 1.9);
      const wanted = isMoving
        ? Math.min(1, 0.24 + 0.42 * wave + 0.5 * level * (0.45 + 0.55 * wave))
        : REST[index]!;
      const way = wanted - height;
      this.heights[index] = height + way * (1 - Math.exp(-seconds / (way > 0 ? 0.05 : 0.13)));
      if (Math.abs(way) > 0.01) isChanging = true;
    });
    this.paint();
    return isMoving || isChanging;
  }

  private paint() {
    const { context, canvas } = this;
    const scale = sharpness();
    const tall = (this.props?.barHeight ?? 20) * scale;
    const wide = Math.max(2.5 * scale, tall * 0.15);
    const step = wide * 1.9;
    const foot = canvas.height / 2 + tall / 2;
    const left = canvas.width / 2 - (step * (this.heights.length - 1) + wide) / 2;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#fff';
    context.beginPath();
    this.heights.forEach((part, index) =>
      context.roundRect(left + step * index, foot - tall * part, wide, tall * part, wide / 2),
    );
    context.fill();
  }

  release() {
    leave(this);
  }
}

export function BarsView(props: Props) {
  return <Surface create={(canvas) => new Bars(canvas)} props={props} />;
}
