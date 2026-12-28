import { useContext } from 'react';

import type { AuraViewProps } from '../../../modules/holy-player';

import { join, leave, type Mover } from './beat';
import { paintAura } from './light';
import { pulse } from './sound';
import { Surface, type Painted } from './surface';
import { TargetContext, type Target } from './target';

/** The colour has no edges in it, so a few hundred points across are as good as thousands. */
const WIDEST = 480;
const AWAKE_S = 15;
const SPREAD_S = 1.15;
const SOFTNESS = 0.55;

/** One clock for all pages: the colour goes on flowing from the same place on every one of them. */
const flow = {
  time: 40,
  pace: 0.6,
  advance(seconds: number, wanted: number) {
    this.pace += (wanted - this.pace) * Math.min(1, seconds * 1.5);
    this.time += seconds * this.pace;
  },
};

/** The living colour everything lies on. */
export class Aura implements Painted<AuraViewProps>, Mover {
  private readonly context: CanvasRenderingContext2D;
  private props: AuraViewProps | null = null;
  private from = '';
  private to = '';
  private blend = 1;
  private level = 0;
  private calmFor = 0;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly target: Target | null,
  ) {
    this.context = canvas.getContext('2d', { alpha: false })!;
    // A card may have a living colour of its own, and that is not the colour of the page.
    if (target && !target.aura) target.aura = this;
  }

  get isReady() {
    return this.to !== '';
  }

  get every() {
    return this.blend < 1 ? 1 : this.props?.listens ? 2 : 3;
  }

  update(props: AuraViewProps) {
    const before = this.props;
    this.props = props;
    const keys = ['mesh', 'veil', 'light', 'isActive', 'listens', 'isAwake', 'isStill'] as const;
    if (before && keys.every((key) => before[key] === props[key])) return;
    this.calmFor = 0;
    if (props.mesh && props.mesh !== this.to) {
      const isFirst = !this.to;
      // If they are still changing, the new ones spread over those that were on their way.
      this.from = this.to;
      this.to = props.mesh;
      this.blend = isFirst || !props.isActive ? 1 : 0;
    }
    this.paint();
    if (props.isActive && (!props.isStill || this.blend < 1)) join(this);
  }

  resize(width: number, height: number) {
    if (width === 0 || height === 0) return;
    const scale = Math.min(1, WIDEST / Math.max(width, height));
    const [wide, high] = [Math.round(width * scale), Math.round(height * scale)];
    if (this.canvas.width === wide && this.canvas.height === high) return;
    this.canvas.width = wide;
    this.canvas.height = high;
    this.paint();
    if (this.props?.isActive) join(this);
  }

  onBeat(seconds: number) {
    const { props } = this;
    if (!props?.isActive || this.canvas.clientWidth === 0) return false;
    this.calmFor += seconds;
    const isResting = !props.isAwake && this.calmFor > AWAKE_S;
    if (!props.isStill) flow.advance(seconds, isResting ? 0 : props.listens ? 1 : 0.6);
    this.blend = Math.min(1, this.blend + seconds / SPREAD_S);
    const heard = props.listens && !props.isStill ? pulse() : 0;
    this.level += (heard - this.level) * (1 - Math.exp(-seconds / (heard > this.level ? 0.05 : 0.35)));
    this.paint();
    return this.blend < 1 || (!props.isStill && !(isResting && flow.pace < 0.01));
  }

  private paint() {
    const { props, canvas, blend } = this;
    if (!props || !this.to || canvas.width < 2) return;
    const [x, y] = [props.originX, props.originY];
    const tall = canvas.height / canvas.width;
    const farthest = Math.hypot(Math.max(x, 1 - x), Math.max(y, 1 - y) * tall);
    paintAura(this.context, this.from || this.to, this.to, {
      time: flow.time,
      veil: props.veil,
      bright: props.light * (1 + 0.16 * this.level),
      origin: [x, y],
      isSpreading: blend < 1 ? 1 : 0,
      edge: blend * blend * (3 - 2 * blend) * (farthest + SOFTNESS),
    });
    if (this.target?.aura === this) this.target.curtains.forEach((curtain) => curtain());
  }

  release() {
    leave(this);
    if (this.target?.aura === this) this.target.aura = null;
  }
}

export function AuraView(props: AuraViewProps) {
  const target = useContext(TargetContext);
  return <Surface create={(canvas) => new Aura(canvas, target)} props={props} />;
}
