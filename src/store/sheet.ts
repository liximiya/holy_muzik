import { Keyboard } from 'react-native';
import { create } from 'zustand';

import type { Track } from '@/providers/types';
import type { Release } from '@/services/release';

/** Asked before something is deleted for good. */
export interface Question {
  title: string;
  note: string;
  action: string;
  onAgree: () => void;
}

export type SheetContent =
  /** `onChoose` begins the choice of several songs with this one. */
  | { kind: 'track'; track: Track; playlistId?: number; onChoose?: () => void }
  /** Several sing together: whose page to open. */
  | { kind: 'artists'; track: Track }
  | { kind: 'refuse'; track: Track }
  | { kind: 'removePhoneSongs'; tracks: readonly Track[] }
  | { kind: 'choosePlaylist'; tracks: readonly Track[] }
  | { kind: 'playlistName'; playlistId?: number; title?: string; tracks?: readonly Track[] }
  | { kind: 'playlist'; playlistId: number; title: string }
  /** Another playlist is chosen, and then the question what to do with it. */
  | { kind: 'join'; playlistId: number; title: string }
  | { kind: 'joinWith'; playlistId: number; title: string; other: { id: number; title: string } }
  | { kind: 'sleep' }
  | { kind: 'moveWords' }
  | { kind: 'update'; release: Release }
  | ({ kind: 'question' } & Question);

interface SheetState {
  content: SheetContent | null;
  /** The sheet is sliding away; `content` stays until it is gone. */
  isClosing: boolean;
}

export const useSheet = create<SheetState>()(() => ({ content: null, isClosing: false }));

export function openSheet(content: SheetContent): void {
  // Something was being typed under it. A sheet with a field of its own asks for the keyboard again.
  Keyboard.dismiss();
  useSheet.setState({ content, isClosing: false });
}

export function closeSheet(): void {
  if (useSheet.getState().content) useSheet.setState({ isClosing: true });
}
