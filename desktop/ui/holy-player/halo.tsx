import type { HaloViewProps } from '../../../modules/holy-player';

import { haloOf, picture } from './artwork';
import { join, leave, type Mover } from './beat';
import { paintHalo } from './light';
import { pulse } from './sound';
import { channels, sharpness, Surface, type Painted } from './surface';

const DIM = 0.16;
const TURN = Math.PI * 2;
const LARGE = 90;
const BIRTH_S = 1.1;
const RECOLOUR_S = 0.6;

type Rgb = [number, number, number];
type Props = HaloViewProps & { covers?: string[]; discRadius?: number };

/** What it follows without music: one breath in about six seconds. */
const breath = (time: number) => 0.3 + 0.22 * Math.sin((time * TURN) / 6);
const ease = (seconds: number, time: number) => 1 - Math.exp(-seconds / time);

/** The ring of light in the colour of the cover. A spark runs along it, and with music it burns to the beat. */
class Halo implements Painted<Props>, Mover {
  protected readonly context: CanvasRenderingContext2D;
  protected props: Props | null = null;
  private tint: Rgb | null = null;
  private fromTint: Rgb = [0, 0, 0];
  private toTint: Rgb = [0, 0, 0];
  private blend = 1;
  protected lit = 0;
  protected level = 0;
  protected birth = 0;
  private time = 0;
  private spark = 0;
  private trail = 0;
  protected roll = 0;
  protected squash = 1;
  protected lift = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d')!;
  }

  get every(): number {
    return this.birth < 1 || (this.props?.ringWidth ?? 0) > LARGE ? 1 : 2;
  }

  protected get needsMotion() {
    return Boolean(this.props && !this.props.isStill && this.props.isActive);
  }

  protected get isChanging() {
    return this.birth < 1 || this.blend < 1 || Math.abs(this.lit - this.goal) > 0.005;
  }

  private get goal() {
    return this.props?.isLit ? 1 : DIM;
  }

  update(props: Props) {
    this.props = props;
    const [red, green, blue] = channels(props.tint);
    const wanted: Rgb = [red / 255, green / 255, blue / 255];
    if (!this.tint || wanted.some((value, at) => value !== this.toTint[at])) {
      this.fromTint = this.tint ?? wanted;
      this.toTint = wanted;
      this.tint ??= wanted;
      this.blend = 0;
    }
    if (this.needsMotion) join(this);
    else {
      this.lit = this.goal;
      this.birth = 1;
      this.blend = 1;
      this.tint = wanted;
      if (!props.listens || !props.isLit) this.level = 0.3;
      this.paint();
    }
  }

  resize(width: number, height: number) {
    if (width === 0 || height === 0) return;
    const scale = sharpness();
    this.canvas.width = Math.round(width * scale);
    this.canvas.height = Math.round(height * scale);
    this.paint();
    if (this.needsMotion) join(this);
  }

  onBeat(seconds: number) {
    if (!this.needsMotion || !this.canvas.isConnected) return false;
    const place = this.canvas.getBoundingClientRect();
    if (place.width === 0) return false;
    if (
      place.bottom < 0 ||
      place.top > window.innerHeight ||
      place.right < 0 ||
      place.left > window.innerWidth
    )
      return true;
    this.step(seconds);
    this.paint();
    return Boolean(this.props?.isLit) || this.isChanging;
  }

  protected step(seconds: number) {
    const { props } = this;
    if (!props) return;
    this.time = (this.time + seconds) % 3600;
    const { time } = this;
    this.roll = 3.4 * Math.sin(time * 0.83) + 1.7 * Math.sin(time * 1.37 + 1);
    this.squash = 1 + 0.17 * Math.sin(time * 0.97 + 0.6);
    this.lift = 0.16 * Math.sin(time * 1.21);
    const hears = props.listens && props.isLit;
    this.spark = (this.spark + seconds * (hears ? 1.9 + 2.2 * this.level : 1.25)) % TURN;
    this.trail += ((props.isLit ? 1 : 0) - this.trail) * ease(seconds, 0.5);
    this.birth = Math.min(1, this.birth + seconds / BIRTH_S);
    this.lit += (this.goal - this.lit) * ease(seconds, props.isLit ? 0.22 : 0.38);
    const level = hears ? pulse() : breath(time);
    // The light flares up at once and goes out slowly, as a lamp does.
    this.level += (level - this.level) * ease(seconds, level > this.level ? 0.028 : 0.2);
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + seconds / RECOLOUR_S);
      this.tint = this.fromTint.map((value, at) => value + (this.toTint[at]! - value) * this.blend) as Rgb;
    }
  }

  protected ring() {
    const scale = sharpness();
    const { ringWidth = 0, ringHeight = 0, ringTop = 0 } = this.props ?? {};
    return {
      scale,
      x: this.canvas.width / 2,
      y: ringTop * scale,
      radiusX: (ringWidth * scale) / 2,
      radiusY: (ringHeight * scale) / 2,
    };
  }

  private paint() {
    const { props, canvas, context } = this;
    if (!props || props.ringWidth <= 0 || canvas.width < 2 || !this.tint) return;
    const { scale, x, y, radiusX, radiusY } = this.ring();
    context.clearRect(0, 0, canvas.width, canvas.height);
    this.drawBehind();
    context.globalCompositeOperation = 'lighter';
    paintHalo(context, {
      ring: [x, y, radiusX, radiusY],
      sway: [(this.roll * Math.PI) / 180, this.squash, this.lift],
      width: props.thickness * scale,
      reach: props.reach * scale,
      fall: props.fall * scale,
      lit: this.lit,
      level: this.level,
      birth: this.birth,
      time: this.time,
      spark: this.spark,
      trail: this.trail,
      tint: this.tint,
    });
    context.globalCompositeOperation = 'source-over';
    this.drawBefore();
  }

  protected drawBehind() {}
  protected drawBefore() {}

  release() {
    leave(this);
  }
}

interface Disc {
  cover: ImageBitmap;
  light: string;
  birth: number;
}

/** How far the glow of a disc goes, in its radii. */
const GLOW = 1.55;

/** The halo with covers circling along it as discs of glass. */
class Orbit extends Halo {
  private asked = '';
  private discs: Disc[] = [];
  private turn = 0;
  private pace = 0.2;

  override update(props: Props) {
    const covers = props.covers ?? [];
    const wanted = covers.join('\n');
    if (wanted !== this.asked) {
      this.asked = wanted;
      void Promise.all(
        covers.map((url) =>
          picture(url).then(
            (cover): Disc => ({ cover, light: haloOf(cover), birth: 0 }),
            () => null,
          ),
        ),
      ).then((found) => {
        if (this.asked !== wanted) return;
        this.discs = found.filter((disc) => disc !== null);
        if (this.props) super.update(this.props);
      });
    }
    super.update(props);
  }

  // It turns slowly, and it is large.
  override get every() {
    return 2;
  }

  protected override get isChanging() {
    return super.isChanging || this.discs.some(({ birth }) => birth < 1);
  }

  protected override step(seconds: number) {
    super.step(seconds);
    const hears = this.props?.listens && this.props.isLit;
    const wanted = hears ? 0.42 + 0.9 * this.level * this.level : 0.2;
    this.pace += (wanted - this.pace) * ease(seconds, 0.45);
    this.turn = (this.turn + seconds * this.pace) % TURN;
    this.discs.forEach((disc, index) => {
      // One after another.
      if (index === 0 || this.discs[index - 1]!.birth > 0.25)
        disc.birth = Math.min(1, disc.birth + seconds / 0.55);
    });
  }

  protected override drawBehind() {
    this.drawDiscs(false);
  }

  protected override drawBefore() {
    this.drawDiscs(true);
  }

  private drawDiscs(isNear: boolean) {
    const { context } = this;
    const { scale, x, y, radiusX, radiusY } = this.ring();
    const tilt = (this.roll * Math.PI) / 180;
    const placed = this.discs
      .map((disc, index) => ({ disc, angle: this.turn + (index * TURN) / this.discs.length }))
      .map((one) => ({ ...one, depth: Math.sin(one.angle) }))
      .filter(({ depth }) => depth >= 0 === isNear)
      .sort((a, b) => a.depth - b.depth);
    for (const { disc, angle, depth } of placed) {
      const birth = this.needsMotion ? disc.birth : 1;
      if (birth === 0) continue;
      const near = 0.5 + 0.5 * depth;
      const dx = radiusX * Math.cos(angle);
      const dy = radiusY * this.squash * depth;
      // It jumps out of the light and settles.
      const pop = birth * (1 + 0.9 * birth * (1 - birth));
      const size = (this.props?.discRadius ?? 0) * scale * (0.6 + 0.48 * near) * pop;
      context.save();
      context.translate(
        x + dx * Math.cos(tilt) - dy * Math.sin(tilt),
        y + dx * Math.sin(tilt) + dy * Math.cos(tilt) + this.lift * radiusY,
      );
      context.scale(size, size);
      drawDisc(context, disc, near);
      context.restore();
    }
  }
}

function drawDisc(context: CanvasRenderingContext2D, { cover, light }: Disc, near: number) {
  const circle = (radius: number) => {
    context.beginPath();
    context.arc(0, 0, radius, 0, TURN);
  };
  const glow = context.createRadialGradient(0, 0, 0, 0, 0, GLOW);
  glow.addColorStop(0.5, `${light}9A`);
  glow.addColorStop(0.75, `${light}2C`);
  glow.addColorStop(1, `${light}00`);
  context.globalAlpha = 0.25 + 0.75 * near;
  context.fillStyle = glow;
  circle(GLOW);
  context.fill();
  context.globalAlpha = 1;

  context.save();
  circle(1);
  context.clip();
  const side = Math.min(cover.width, cover.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(cover, (cover.width - side) / 2, (cover.height - side) / 2, side, side, -1, -1, 2, 2);
  const gloss = context.createLinearGradient(0, -1, 0, 0.35);
  gloss.addColorStop(0, 'rgba(255,255,255,0.41)');
  gloss.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gloss;
  context.fillRect(-1, -1, 2, 2);
  if (near < 1) {
    context.fillStyle = `rgba(0,0,0,${0.59 * (1 - near)})`;
    context.fillRect(-1, -1, 2, 2);
  }
  context.restore();

  const rim = context.createLinearGradient(-0.7, -1, 0.7, 1);
  rim.addColorStop(0, 'rgba(255,255,255,0.92)');
  rim.addColorStop(0.55, 'rgba(255,255,255,0.20)');
  rim.addColorStop(1, 'rgba(255,255,255,0.59)');
  context.strokeStyle = rim;
  context.lineWidth = 0.045;
  circle(0.975);
  context.stroke();
}

export function HaloView(props: HaloViewProps) {
  return <Surface<Props> create={(canvas) => new Halo(canvas)} props={props} />;
}

export function OrbitView(props: HaloViewProps & { covers: string[]; discRadius: number }) {
  return <Surface<Props> create={(canvas) => new Orbit(canvas)} props={props} />;
}
