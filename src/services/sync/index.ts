import HolyPlayer from 'holy-player';
import { create } from 'zustand';

import { isComputer } from '@/lib/computer';
import { device } from '@/lib/device';
import { watchLibrary } from '@/lib/queryClient';
import { wait } from '@/lib/wait';

import { syncWith } from './fetch';
import { answer } from './library';
import type { Stage, Told } from './words';

export interface Peer {
  id: string;
  name: string;
  kind: 'phone' | 'tv' | 'pc';
}

interface Links {
  linked: (Peer & { isNear: boolean })[];
  /** Devices that wait to be added. Only a phone sees them. */
  found: Peer[];
  /** What is to be typed on the phone. */
  code: string | null;
}

interface Sync extends Links {
  stages: Readonly<Record<string, Stage>>;
}

/** The phone is in the middle: a television and a computer know it and not each other. */
export const isPhone = !device.isTv && !isComputer;

/** After a change more of them may follow. */
const AFTER_CHANGE_MS = 8000;

export const useSync = create<Sync>()(() => ({ linked: [], found: [], code: null, stages: {} }));

const isMoving = (stage: Stage | undefined) => stage?.stage === 'library' || stage?.stage === 'songs';

function setStage(peer: string, stage: Stage | undefined): void {
  const { [peer]: _, ...rest } = useSync.getState().stages;
  const stages = stage ? { ...rest, [peer]: stage } : rest;
  useSync.setState({ stages });
  void HolyPlayer.syncBusy(Object.values(stages).some(isMoving));
}

const tell = (peer: string, told: Told) =>
  void HolyPlayer.syncTell(peer, JSON.stringify(told)).catch(() => undefined);

function hearLinks(text: string): void {
  const links = JSON.parse(text) as Links;
  const { linked: before, stages } = useSync.getState();
  useSync.setState(links);
  const near = links.linked.filter(({ isNear }) => isNear).map(({ id }) => id);
  const wasNear = new Set(before.filter(({ isNear }) => isNear).map(({ id }) => id));
  for (const id of Object.keys(stages))
    if (!near.includes(id) && isMoving(stages[id])) setStage(id, undefined);
  if (isPhone) return;
  for (const id of near) if (!wasNear.has(id)) void run(id, false);
}

let running: Promise<void> | null = null;
/** The phones that come after this one, and whether the button was pressed for it. */
const asked = new Map<string, boolean>();

/** On a television or a computer. The phone hears how far it is. */
async function run(peer: string, byHand: boolean): Promise<void> {
  if (running) {
    asked.set(peer, byHand || asked.get(peer) === true);
    return;
  }
  const show = (stage: Stage) => {
    // Nobody has to know that nothing had to be done, unless they have asked.
    if (stage.stage === 'done' && stage.songs === 0 && !byHand && !useSync.getState().stages[peer]) return;
    setStage(peer, stage);
    tell(peer, stage);
  };
  if (byHand) show({ stage: 'library' });
  running = syncWith(peer, show).catch((error: unknown) => {
    const isGone = error instanceof Error && error.message.includes('gone');
    if (!isGone) show({ stage: 'failed' });
    else if (isMoving(useSync.getState().stages[peer])) setStage(peer, undefined);
  });
  await running;
  running = null;
  const [next] = asked;
  if (!next) return;
  asked.delete(next[0]);
  await run(...next);
}

/** Everywhere the same button does the same: the other device is told to begin if it is the one that works. */
export function syncNow(byHand = true): void {
  for (const { id, isNear } of useSync.getState().linked) {
    if (!isNear) continue;
    if (!isPhone) {
      void run(id, byHand);
      continue;
    }
    if (byHand) setStage(id, { stage: 'library' });
    tell(id, { go: true, byHand });
  }
}

/** Keeps the linked devices the same while the app is open on both of them. */
export function followSync(): () => void {
  let isPlanned = false;
  const listeners = [
    HolyPlayer.addListener('onSync', ({ state }) => hearLinks(state)),
    HolyPlayer.addListener('onSyncAsk', ({ peer, id, text }) => {
      answer(text)
        .then(
          (reply) => HolyPlayer.syncAnswer(peer, id, reply, null),
          (error: unknown) => HolyPlayer.syncAnswer(peer, id, null, String(error)),
        )
        // It has gone and does not wait any more.
        .catch(() => undefined);
    }),
    HolyPlayer.addListener('onSyncTell', ({ peer, text }) => {
      const told = JSON.parse(text) as Told;
      if ('go' in told) void run(peer, told.byHand);
      else setStage(peer, told);
    }),
  ];
  const unwatch = watchLibrary((part) => {
    if (part === 'mixes' || isPlanned || !useSync.getState().linked.some(({ isNear }) => isNear)) return;
    isPlanned = true;
    void wait(AFTER_CHANGE_MS).then(() => {
      isPlanned = false;
      syncNow(false);
    });
  });
  void HolyPlayer.syncStart().then(hearLinks);
  return () => {
    listeners.forEach((listener) => listener.remove());
    unwatch();
  };
}
