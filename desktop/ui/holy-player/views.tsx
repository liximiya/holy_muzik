import {
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import type {
  AppearViewProps,
  CoverViewProps,
  GlassViewProps,
  PictureViewProps,
  RevealViewProps,
  SignViewProps,
  WebPageViewProps,
  ZoneViewProps,
} from '../../../modules/holy-player';

import { css } from './surface';
import { TargetContext, type Target } from './target';

/** Styles of the browser that React Native has no names for. */
const web = (style: object) => style as StyleProp<ViewStyle>;
const nodeOf = (view: unknown) => view as HTMLElement | null;

/** From nothing to everything, slow at both ends: a straight gradient has a visible beginning. */
function curtain(direction: string, from: string, to: string): string {
  const steps = Array.from({ length: 9 }, (_, step) => {
    const part = step / 8;
    return `rgba(0,0,0,${(part * part * (3 - 2 * part)).toFixed(3)}) calc(${from} + (${to} - ${from}) * ${part})`;
  });
  return `linear-gradient(${direction}, ${steps.join(', ')})`;
}

// region Parts of the screen

/** Covered by something: neither the mouse nor the keyboard gets in. */
export function ZoneView({ isShut, isAside: _, ...props }: ZoneViewProps) {
  return <View {...props} {...({ inert: isShut || undefined } as object)} />;
}

export function GlassTargetView(props: ZoneViewProps) {
  const [target] = useState<Target>(() => ({ aura: null, curtains: new Set() }));
  return (
    <TargetContext.Provider value={target}>
      <ZoneView {...props} />
    </TargetContext.Provider>
  );
}

export function PartView({ isPicture: _, ...props }: ViewProps & { isPicture?: boolean }) {
  return <View {...props} />;
}

export function EdgeView(props: ViewProps) {
  return <View {...props} />;
}

interface ArrowsViewProps extends ViewProps {
  isCarried?: boolean;
  onStep: (event: { nativeEvent: { by: number } }) => void;
  onTake?: (event: { nativeEvent: { isTaken: boolean } }) => void;
}

/** A slider listens to the arrows while it is the one chosen with Tab. */
export function ArrowsView({ onStep, onTake: _, isCarried, ...props }: ArrowsViewProps) {
  if (isCarried !== undefined) return <View {...props} />;
  const onKeyDown = (event: KeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!by || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    onStep({ nativeEvent: { by } });
  };
  return <View {...props} {...({ tabIndex: 0, onKeyDown } as object)} />;
}

// endregion

// region Glass

export function GlassView({
  radius,
  isStanding,
  isReal,
  blur,
  tint,
  milk,
  rim,
  style,
  ...props
}: GlassViewProps) {
  const white = (part: number) => `rgba(255,255,255,${Math.min(1, Math.max(0, part)).toFixed(3)})`;
  const round = isStanding ? `${radius}px ${radius}px 0 0` : `${radius}px`;
  const [m, r] = [milk, rim];
  return (
    <View
      {...props}
      style={[
        style,
        web({
          borderRadius: round,
          overflow: 'hidden',
          backgroundColor: css(tint),
          backgroundImage:
            milk > 0
              ? `linear-gradient(180deg, ${white(m * 1.45)}, ${white(m * 0.75)} 55%, ${white(m * 0.95)})`
              : undefined,
          backdropFilter: isReal ? `blur(${blur}px) saturate(1.55)` : undefined,
        }),
      ]}
    >
      {rim > 0 && (
        <View
          style={web({
            position: 'absolute',
            inset: 0,
            bottom: isStanding ? -2 : 0,
            borderRadius: round,
            padding: 1,
            backgroundImage: `linear-gradient(155deg, ${white(0.62 * r)}, ${white(0.2 * r)} 34%, ${white(0.09 * r)} 66%, ${white(0.34 * r)})`,
            // Only the line itself is left of this plate.
            mask: 'linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)',
          })}
        />
      )}
    </View>
  );
}

export function MeltView({
  fromTop,
  fromBottom,
  fromLeft = 0,
  style,
  ...props
}: ViewProps & { fromTop: number; fromBottom: number; fromLeft?: number }) {
  const masks = [
    fromTop > 0 && curtain('180deg', '0px', `${fromTop}px`),
    fromBottom > 0 && curtain('0deg', '0px', `${fromBottom}px`),
    fromLeft > 0 && curtain('90deg', '0px', `${fromLeft}px`),
  ].filter(Boolean);
  const isWhole = masks.length === 0;
  return (
    <View
      {...props}
      style={[style, !isWhole && web({ maskImage: masks.join(', '), maskComposite: 'intersect' })]}
    />
  );
}

/** The colour of the page once more, over the upper edge of what scrolls. */
export function CurtainView({ whole, style, ...props }: ViewProps & { whole: number }) {
  const target = useContext(TargetContext);
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!target || !element || !context) return;
    const show = () => {
      const source = target.aura?.canvas;
      if (!source || !target.aura?.isReady || element.clientWidth === 0) return;
      // As fine as the colour itself, which is far from every point of the screen.
      const scale = source.width / Math.max(1, source.clientWidth);
      const [width, height] = [
        Math.max(1, Math.round(element.clientWidth * scale)),
        Math.max(1, Math.round(element.clientHeight * scale)),
      ];
      if (element.width !== width || element.height !== height) {
        element.width = width;
        element.height = height;
      }
      const [here, there] = [element.getBoundingClientRect(), source.getBoundingClientRect()];
      const [x, y] = [(here.left - there.left) * scale, (here.top - there.top) * scale];
      const [wide, high] = [element.clientWidth * scale, element.clientHeight * scale];
      context.drawImage(source, x, y, wide, high, 0, 0, width, height);
    };
    target.curtains.add(show);
    const watch = new ResizeObserver(show);
    watch.observe(element);
    return () => {
      watch.disconnect();
      target.curtains.delete(show);
    };
  }, [target]);
  return (
    <View {...props} style={[style, web({ maskImage: curtain('0deg', '0px', `(100% - ${whole}px)`) })]}>
      <canvas ref={canvas} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
    </View>
  );
}

/** The leading child of a `RevealView` goes so many points while the window opens. */
const WAY = 1000;

/** A window that grows from a small capsule to the whole screen. Its first child leads it. */
export function RevealView({
  fromX,
  fromY,
  fromWidth,
  fromHeight,
  fromRadius,
  toRadius,
  isAwake: _,
  style,
  ...props
}: RevealViewProps) {
  const view = useRef(null);
  useLayoutEffect(() => {
    const element = nodeOf(view.current);
    const leader = element?.firstElementChild as HTMLElement | null;
    if (!element || !leader) return;
    let shown = -1;
    const show = () => {
      const moved = Number(/translateX\((-?[\d.e-]+)px\)/.exec(leader.style.transform)?.[1] ?? 0);
      const open = Math.min(1, Math.max(0, moved / WAY));
      if (open === shown) return;
      shown = open;
      if (open >= 0.999) return void (element.style.clipPath = 'none');
      // It becomes wide before it becomes tall, as a drop spreads.
      const wide = 1 - (1 - open) * (1 - open);
      const right = Math.max(0, element.clientWidth - fromX - fromWidth);
      const bottom = Math.max(0, element.clientHeight - fromY - fromHeight);
      const edges = [fromY * (1 - open), right * (1 - wide), bottom * (1 - wide), fromX * (1 - wide)];
      const radius = fromRadius + (toRadius - fromRadius) * open;
      element.style.clipPath = `inset(${edges.map((edge) => `${edge.toFixed(1)}px`).join(' ')} round ${radius.toFixed(1)}px)`;
    };
    show();
    const watch = new MutationObserver(show);
    watch.observe(leader, { attributes: true, attributeFilter: ['style'] });
    return () => watch.disconnect();
  }, [fromX, fromY, fromWidth, fromHeight, fromRadius, toRadius]);
  return <ZoneView {...props} {...({ ref: view } as object)} style={style} />;
}

/** Fades in once, when it comes to the screen. */
export function AppearView({ fromX, fromY, duration, delay, style, ...props }: AppearViewProps) {
  const [first] = useState({ fromX, fromY, duration, delay });
  const view = useRef(null);
  useLayoutEffect(() => {
    if (first.duration === 0) return;
    const motion = nodeOf(view.current)?.animate(
      [
        { opacity: 0, translate: `${first.fromX}px ${first.fromY}px` },
        { opacity: 1, translate: '0px 0px' },
      ],
      {
        duration: first.duration,
        delay: first.delay,
        easing: 'cubic-bezier(0.23,1,0.32,1)',
        fill: 'backwards',
      },
    );
    return () => motion?.cancel();
  }, [first]);
  return <View ref={view} {...props} style={style} />;
}

// endregion

// region Pictures

function Sign({
  parts,
  color,
  thickness,
  isFilled,
}: {
  parts: string;
  color: string;
  thickness: number;
  isFilled: boolean;
}) {
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" style={{ display: 'block', overflow: 'visible' }}>
      <g strokeWidth={thickness} strokeLinecap="round" strokeLinejoin="round" stroke={color} fill="none">
        {parts
          .split('\n')
          .filter(Boolean)
          .map((line, index) => {
            const [kind, d] = [line.slice(0, line.indexOf(' ')), line.slice(line.indexOf(' ') + 1)];
            if (kind === 'solid') return <path key={index} d={d} fill={color} stroke="none" />;
            if (kind === 'hole' && isFilled) return <path key={index} d={d} stroke="#000" />;
            return (
              <path
                key={index}
                d={d}
                fill={kind === 'shape' && isFilled ? color : 'none'}
                opacity={kind === 'soft' ? 0.5 : 1}
              />
            );
          })}
      </g>
    </svg>
  );
}

/** An icon. */
export function SignView({ parts, tint, thickness, isFilled, ...props }: SignViewProps) {
  return (
    <View {...props}>
      <Sign parts={parts} color={css(tint)} thickness={thickness} isFilled={isFilled} />
    </View>
  );
}

const PICTURE = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  objectFit: 'cover',
} as const;

/** Addresses that have not opened: they are not asked for again and again. */
const broken = new Set<string>();

/** A cover with round corners, and a sign in place of one that does not exist. */
export function CoverView({ source, spare, preview, sign, corner, style, ...props }: CoverViewProps) {
  // `broken` changes without React knowing of it.
  'use no memo';
  const [failure, setFailure] = useState(0);
  const [whole, setWhole] = useState<string>();
  const address = [source, spare].find((one) => one && !broken.has(one)) ?? undefined;
  const small = preview && preview !== address && !broken.has(preview) ? preview : undefined;
  const view = useRef(null);
  const [isLarge, setLarge] = useState(false);
  useLayoutEffect(() => setLarge((nodeOf(view.current)?.clientWidth ?? 0) > 160), []);
  const miss = (url: string) => {
    broken.add(url);
    // The connection may have been the reason.
    setTimeout(() => broken.delete(url), 60_000);
    setFailure(failure + 1);
  };
  return (
    <View
      ref={view}
      {...props}
      style={[
        style,
        web({
          borderRadius: corner,
          overflow: 'hidden',
          backgroundColor: address ? undefined : 'rgba(255,255,255,0.09)',
        }),
      ]}
    >
      {small && whole !== address && (
        <img
          src={small}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => miss(small)}
          style={PICTURE}
        />
      )}
      {address ? (
        <img
          key={address}
          src={address}
          alt=""
          draggable={false}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setWhole(address)}
          onError={() => miss(address)}
          style={{ ...PICTURE, opacity: whole === address || !small ? 1 : 0 }}
        />
      ) : (
        sign && (
          <div style={{ position: 'absolute', inset: '29%', opacity: 61 / 255 }}>
            <Sign parts={sign} color="#fff" thickness={isLarge ? 1.3 : 1.8} isFilled={false} />
          </div>
        )
      )}
    </View>
  );
}

/** Where a picture begins to melt, and over which part of its height it does. */
const FROM = 44;
const OVER = 24;
const FOG = 32;

/** The colour of the glass over it: none before the picture has begun to melt, almost whole at the lower edge. */
function glassOver(surface: unknown): string {
  const color = css(surface).replace(/,[\d.]+\)$/, '');
  const steps = Array.from({ length: 15 }, (_, step) => {
    const part = step / 14;
    const depth = part < 0.48 ? (0.55 * part) / 0.48 : 0.55 + (0.25 * (part - 0.48)) / 0.52;
    const melted = Math.min(1, (part * (100 - FROM)) / OVER);
    return `${color},${(depth * melted * melted * (3 - 2 * melted)).toFixed(3)}) ${(part * 100).toFixed(1)}%`;
  });
  return `linear-gradient(180deg, ${steps.join(', ')})`;
}

/** The picture of a card, which melts towards the words at the bottom into a fog of its own colours. */
export function PictureView({ source, surface, style, ...props }: PictureViewProps) {
  const [shown, setShown] = useState<string>();
  const fog = useRef<HTMLCanvasElement>(null);
  const melt = (picture: HTMLImageElement) => {
    const canvas = fog.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !picture.naturalWidth) return;
    const { clientWidth, clientHeight } = picture;
    const scale = Math.max(clientWidth / picture.naturalWidth, clientHeight / picture.naturalHeight);
    const [wide, high] = [clientWidth / scale, clientHeight / scale];
    const from = [(picture.naturalWidth - wide) / 2, (picture.naturalHeight - high) / 2, wide, high] as const;
    // Beyond its edges the picture goes on, or the fog would grow pale there.
    context.filter = 'blur(3.4px)';
    context.drawImage(picture, ...from, -12, -12, FOG + 24, FOG + 24);
    context.drawImage(picture, ...from, 0, 0, FOG, FOG);
    setShown(source);
  };
  const mask = curtain('180deg', `${FROM}%`, `${FROM + OVER}%`);
  const glass = useMemo(() => glassOver(surface), [surface]);
  return (
    <View {...props} style={[style, web({ overflow: 'hidden' })]}>
      {source && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            opacity: shown === source ? 1 : 0,
            transition: 'opacity 260ms',
          }}
        >
          <img
            key={source}
            src={source}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            onLoad={({ currentTarget }) => melt(currentTarget)}
            style={PICTURE}
          />
          <canvas
            ref={fog}
            width={FOG}
            height={FOG}
            style={{ ...PICTURE, objectFit: 'fill', maskImage: mask }}
          />
        </div>
      )}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: `${FROM}%`,
          bottom: 0,
          backgroundImage: glass,
        }}
      />
    </View>
  );
}

// endregion

// region A page of the internet

interface WebviewElement extends HTMLElement {
  executeJavaScript(script: string): Promise<unknown>;
  loadURL(url: string, options?: { userAgent?: string }): Promise<void>;
  stop(): void;
}

/** Signs in and reads what a service shows only to the user. The page knows nothing about the app. */
export function WebPageView({
  url,
  userAgent,
  hosts,
  onFailure,
  onBlocked,
  ref,
  style,
  ...props
}: WebPageViewProps) {
  const box = useRef(null);
  const page = useRef<WebviewElement | null>(null);
  const [isReady, setReady] = useState(false);
  const allowed = (address: string) => {
    try {
      const { protocol, hostname } = new URL(address);
      return (
        protocol === 'https:' && hosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))
      );
    } catch {
      return false;
    }
  };
  const latest = useRef({ allowed, onFailure, onBlocked });
  useEffect(() => {
    latest.current = { allowed, onFailure, onBlocked };
  });
  useImperativeHandle(
    ref,
    () => ({
      run: async (script: string) => {
        if (!page.current || !isReady) return null;
        return JSON.stringify((await page.current.executeJavaScript(script)) ?? null);
      },
    }),
    [isReady],
  );

  useEffect(() => {
    const element = document.createElement('webview') as WebviewElement;
    element.setAttribute('partition', 'sign-in');
    element.setAttribute('src', 'about:blank');
    Object.assign(element.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
    element.addEventListener('dom-ready', () => setReady(true), { once: true });
    element.addEventListener('will-navigate', (event) => {
      const { url: next } = event as unknown as { url: string };
      if (latest.current.allowed(next)) return;
      element.stop();
      latest.current.onBlocked?.({ nativeEvent: { host: new URL(next).hostname } });
    });
    element.addEventListener('did-fail-load', (event) => {
      const { isMainFrame, errorCode, errorDescription } = event as unknown as {
        isMainFrame: boolean;
        errorCode: number;
        errorDescription: string;
      };
      // -3: another page was opened before this one has come.
      if (isMainFrame && errorCode !== -3)
        latest.current.onFailure?.({ nativeEvent: { message: errorDescription } });
    });
    element.addEventListener('render-process-gone', () =>
      latest.current.onFailure?.({ nativeEvent: { message: 'The page has crashed' } }),
    );
    nodeOf(box.current)?.append(element);
    page.current = element;
    return () => {
      page.current = null;
      element.remove();
    };
  }, []);

  useEffect(() => {
    if (isReady && url)
      void page.current?.loadURL(url, userAgent ? { userAgent } : undefined).catch(() => undefined);
  }, [isReady, url, userAgent]);

  return <View ref={box} {...props} style={style} />;
}

// endregion
