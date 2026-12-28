import type { Library, SharedLyrics } from '@/db/sync';
import type { Track } from '@/providers/types';

/** What a television or a computer asks the phone, and what it answers. */
export interface Questions {
  /** Changes whenever the library of the phone does. */
  stamp: [question: object, answer: { stamp: string }];
  merge: [
    question: { library: Library },
    answer: {
      library: Library;
      /** Playlists whose picture the phone wants to have. */
      covers: string[];
      downloads: { track: Track; addedAt: number }[];
      stamp: string;
    },
  ];
  covers: [question: { uids: string[] }, answer: { covers: SharedCover[] }];
  take: [question: { covers: SharedCover[] }, answer: { stamp: string }];
  lyrics: [question: { ids: string[] }, answer: { lyrics: SharedLyrics[] }];
}

export interface SharedCover {
  uid: string;
  /** The file, in base64. */
  picture: string;
  coverAt: number;
}

/** How far it has come. Whoever does the work tells the other one. */
export type Stage =
  | { stage: 'library' }
  | { stage: 'songs'; done: number; total: number }
  | { stage: 'done'; songs: number }
  | { stage: 'full' }
  | { stage: 'failed' };

export type Told = { go: true; byHand: boolean } | Stage;
