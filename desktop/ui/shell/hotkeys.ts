import { router } from 'expo-router';
import HolyPlayer from 'holy-player';

import { isMusicLink } from '@/services/import/links';
import { openText } from '@/services/openText';
import { next, previous, seekTo, setRepeat, togglePlay, toggleShuffle } from '@/services/player/controller';
import { toggleLike } from '@/store/likes';
import { currentPosition, selectTrack, usePlayer } from '@/store/player';
import { closePlayer, openPlayer, setPlayerPage, usePlayerView, type PlayerPage } from '@/store/playerView';
import { closeSheet } from '@/store/sheet';

import { goBack } from '../back';
import { holy } from '../bridge';
import { togglePanel, useShell } from './state';

const SEEK_MS = 5000;
const LOUDER = 0.05;

const hasSong = () => usePlayer.getState().queue.length > 0;
let beforeMute = 0.8;
let shownId = 0;

async function changeVolume(work: (value: number) => number) {
  const value = Math.min(1, Math.max(0, work(await HolyPlayer.getVolume())));
  await HolyPlayer.setVolume(value);
  useShell.setState({ loudness: { value, id: ++shownId } });
}

export const addVolume = (by: number) => changeVolume((value) => Math.round((value + by) * 100) / 100);

function seekBy(ms: number) {
  if (hasSong()) void seekTo(Math.max(0, currentPosition() + ms));
}

/** A second press of the same key takes the player back to its cover. */
function showPage(page: PlayerPage) {
  if (!hasSong()) return;
  const { isOpen, page: now } = usePlayerView.getState();
  if (window.innerWidth <= window.innerHeight * 1.15) {
    if (!isOpen) openPlayer(page);
    else setPlayerPage(now === page ? 'cover' : page);
    return;
  }
  // In a wide window the words stand beside the cover by themselves, unless they were put away.
  if (page === 'queue') {
    if (!isOpen) openPlayer();
    usePlayerView.setState({ page: isOpen && now === 'queue' ? 'cover' : 'queue' });
    return;
  }
  useShell.setState(({ isBare }) => ({ isBare: isOpen && now !== 'queue' && !isBare }));
  if (!isOpen) openPlayer();
  usePlayerView.setState({ page: 'cover' });
}

function goTo(path: '/' | '/search' | '/library' | '/settings') {
  closeSheet();
  if (usePlayerView.getState().isOpen) closePlayer();
  if (path === '/settings') router.push(path);
  else router.dismissTo(path);
}

function search() {
  goTo('/search');
  // The page may only be coming.
  let tries = 0;
  const focus = () => {
    const field = [...document.querySelectorAll('input')].find((one) => one.offsetWidth > 0);
    if (field) {
      field.focus();
      field.select();
    } else if (++tries < 20) {
      setTimeout(focus, 50);
    }
  };
  setTimeout(focus, 30);
}

async function paste() {
  const text = (await navigator.clipboard.readText().catch(() => '')).trim();
  if (isMusicLink(text)) void openText(text, router);
}

export function setMini(isMini: boolean) {
  if (isMini && !hasSong()) return;
  holy.tell('window:mini', isMini);
}

export const actions = {
  toggle: () => hasSong() && void togglePlay(),
  next: () => hasSong() && void next(),
  previous: () => hasSong() && void previous(),
  forward: () => seekBy(SEEK_MS),
  rewind: () => seekBy(-SEEK_MS),
  louder: () => void addVolume(LOUDER),
  quieter: () => void addVolume(-LOUDER),
  mute: () =>
    void changeVolume((value) => {
      if (value === 0) return beforeMute;
      beforeMute = value;
      return 0;
    }),
  like: () => {
    const track = selectTrack(usePlayer.getState());
    if (track) void toggleLike(track);
  },
  shuffle: () => hasSong() && void toggleShuffle(),
  repeat: () => {
    const { repeat } = usePlayer.getState();
    void setRepeat(repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off');
  },
  player: () => {
    if (usePlayerView.getState().isOpen) closePlayer();
    else if (hasSong()) openPlayer();
  },
  lyrics: () => showPage('lyrics'),
  queue: () => showPage('queue'),
  home: () => goTo('/'),
  search,
  library: () => goTo('/library'),
  settings: () => goTo('/settings'),
  paste: () => void paste(),
  mini: () => setMini(!useShell.getState().isMini),
  equalizer: () => togglePanel('equalizer'),
  keys: () => togglePanel('keys'),
  full: () => holy.tell('window:full'),
  back: () => {
    if (useShell.getState().panel) return useShell.setState({ panel: null });
    if (useShell.getState().isMini) return setMini(false);
    if (!goBack() && router.canGoBack()) router.back();
  },
} as const;

type Action = keyof typeof actions;

/** By the place of a key and not by its letter: the keyboard may be Russian. */
const KEYS: Record<string, Action> = {
  Space: 'toggle',
  ArrowRight: 'forward',
  ArrowLeft: 'rewind',
  'Ctrl ArrowRight': 'next',
  'Ctrl ArrowLeft': 'previous',
  'Ctrl ArrowUp': 'louder',
  'Ctrl ArrowDown': 'quieter',
  KeyM: 'mute',
  KeyL: 'like',
  KeyS: 'shuffle',
  KeyR: 'repeat',
  KeyP: 'player',
  KeyT: 'lyrics',
  KeyQ: 'queue',
  Slash: 'search',
  'Ctrl KeyF': 'search',
  'Ctrl KeyK': 'search',
  'Ctrl Digit1': 'home',
  'Ctrl Digit2': 'search',
  'Ctrl Digit3': 'library',
  'Ctrl Comma': 'settings',
  'Ctrl KeyV': 'paste',
  'Ctrl KeyM': 'mini',
  KeyE: 'equalizer',
  F1: 'keys',
  'Shift Slash': 'keys',
  F11: 'full',
  KeyF: 'full',
  Escape: 'back',
  'Alt ArrowLeft': 'back',
  BrowserBack: 'back',
};

/** Holding these goes on doing the same. */
const REPEATED = new Set<Action>(['forward', 'rewind', 'louder', 'quieter']);
/** They work while something is being typed too. */
const ALWAYS = new Set<Action>([
  'back',
  'home',
  'library',
  'settings',
  'keys',
  'full',
  'louder',
  'quieter',
  'mini',
]);

/** Somebody who walks with Tab sees where they are and presses what is there; for the others the keys belong to the music. */
const walk = document.documentElement.dataset;

export function listenToKeys(): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.metaKey) return;
    if (event.code === 'Tab') walk.walks = 'yes';
    const name = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.code]
      .filter(Boolean)
      .join(' ');
    const action = KEYS[name];
    if (!action || (event.repeat && !REPEATED.has(action))) return;
    const target = event.target as HTMLElement;
    const isTheirs = /^(Space|Arrow\w+)$/.test(name) && (walk.walks || target.matches('[role=slider]'));
    if (isTheirs && target !== document.body) return;
    const isTyping = target.matches('input, textarea');
    const isLetter = !event.ctrlKey && !event.altKey && !/^(Escape|F\d+)$/.test(event.code);
    if (isTyping && (isLetter || !ALWAYS.has(action)) && action !== 'search') return;
    if (isTyping && isLetter) return;
    event.preventDefault();
    event.stopPropagation();
    if (isTyping && event.code === 'Escape') target.blur();
    actions[action]();
  };
  /** The side button of a mouse. */
  const onMouseUp = ({ button }: MouseEvent) => button === 3 && actions.back();
  window.addEventListener('keydown', onKeyDown, { capture: true });
  const onMouseDown = () => delete walk.walks;
  window.addEventListener('pointerdown', onMouseDown, { capture: true });
  window.addEventListener('mouseup', onMouseUp);
  const stops = [
    holy.on('action', (action: Action) => actions[action]?.()),
    holy.on('window:back', () => actions.back()),
  ];
  return () => {
    window.removeEventListener('keydown', onKeyDown, { capture: true });
    window.removeEventListener('pointerdown', onMouseDown, { capture: true });
    window.removeEventListener('mouseup', onMouseUp);
    stops.forEach((stop) => stop());
  };
}
