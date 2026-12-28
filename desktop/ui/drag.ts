/** A row of covers is pulled with the mouse as with a finger, and goes on by itself when it is let go. */
const FAR = 6;

interface Options {
  /** The cards stop at every such distance. */
  step?: number;
  onPull: () => void;
}

export function followMouse(node: HTMLElement, { step, onPull }: Options): () => void {
  let from: { x: number; left: number } | null = null;
  let isPulled = false;
  let speed = 0;
  let last = { x: 0, time: 0 };
  let frame = 0;

  const onDown = (event: PointerEvent) => {
    cancelAnimationFrame(frame);
    if (event.pointerType !== 'mouse' || event.button !== 0 || node.scrollWidth <= node.clientWidth) return;
    if ((event.target as Element).closest('input, textarea')) return;
    from = { x: event.clientX, left: node.scrollLeft };
    isPulled = false;
    speed = 0;
    last = { x: event.clientX, time: event.timeStamp };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  };
  const onMove = (event: PointerEvent) => {
    if (!from) return;
    const way = event.clientX - from.x;
    if (!isPulled && Math.abs(way) < FAR) return;
    isPulled = true;
    onPull();
    node.scrollLeft = from.left - way;
    const passed = Math.max(1, event.timeStamp - last.time);
    speed = 0.7 * ((last.x - event.clientX) / passed) + 0.3 * speed;
    last = { x: event.clientX, time: event.timeStamp };
  };
  const onUp = (event: PointerEvent) => {
    window.removeEventListener('pointermove', onMove);
    from = null;
    if (!isPulled) return;
    // Letting go over a card must not open it.
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);
    if (event.timeStamp - last.time > 80) speed = 0;
    const free = node.scrollLeft + speed * 260;
    glide(step ? Math.round(free / step) * step : free);
  };
  const swallow = (event: Event) => {
    event.stopPropagation();
    event.preventDefault();
  };
  const glide = (to: number) => {
    const begin = node.scrollLeft;
    const end = Math.min(node.scrollWidth - node.clientWidth, Math.max(0, to));
    const time = performance.now();
    const go = (now: number) => {
      const part = Math.min(1, (now - time) / 520);
      node.scrollLeft = begin + (end - begin) * (1 - (1 - part) ** 4);
      onPull();
      if (part < 1) frame = requestAnimationFrame(go);
    };
    frame = requestAnimationFrame(go);
  };

  node.addEventListener('pointerdown', onDown);
  return () => {
    cancelAnimationFrame(frame);
    node.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };
}
