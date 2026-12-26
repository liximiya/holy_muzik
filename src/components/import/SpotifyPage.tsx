import { WebPageView, type WebPageRef } from 'holy-player';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

import { DESKTOP_USER_AGENT } from '@/lib/http';
import { showToast } from '@/lib/toast';
import { ProviderError } from '@/providers/types';
import {
  readSongs,
  SIGN_IN_HOSTS,
  waitForSignIn,
  type Reading,
  type Songs,
} from '@/services/import/spotifyPage';

interface Props {
  /** The page with the list. */
  list: string;
  /** Where the user signs in, if the list is shown only to them. */
  signIn?: string;
  onChange: (reading: Reading) => void;
  onEnd: (songs: Songs) => void;
  onFailure: (error: unknown) => void;
}

/** The page of Spotify itself: the user signs in there, and the app reads the list it shows them. */
export function SpotifyPage({ list, signIn, onChange, onEnd, onFailure }: Props) {
  const page = useRef<WebPageRef>(null);
  const [isIn, setIn] = useState(signIn === undefined);
  const change = useEffectEvent(onChange);
  const end = useEffectEvent(onEnd);
  const fail = useEffectEvent(onFailure);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    // At first the view itself may not be there yet: then there is nobody to answer.
    const run = async (script: string) => (await page.current?.run(script).catch(() => null)) ?? null;
    const work = async () => {
      if (isIn) {
        const songs = await readSongs(run, list, { onChange: change, signal });
        if (!signal.aborted) end(songs);
      } else {
        await waitForSignIn(run, { onChange: change, signal });
        if (!signal.aborted) setIn(true);
      }
    };
    work().catch((error: unknown) => {
      if (!signal.aborted) fail(error);
    });
    return () => controller.abort();
  }, [list, isIn]);
  return (
    <WebPageView
      ref={page}
      url={signIn === undefined || isIn ? list : signIn}
      // One signs in as from a phone, which it is, but only the page for computers has whole rows.
      userAgent={isIn ? DESKTOP_USER_AGENT : ''}
      hosts={SIGN_IN_HOSTS}
      onFailure={({ nativeEvent }) => onFailure(new ProviderError('network', 'spotify', nativeEvent.message))}
      onBlocked={({ nativeEvent }) => {
        if (/(^|\.)google\./.test(nativeEvent.host)) showToast({ key: 'likes.noGoogle' });
      }}
      style={styles.page}
    />
  );
}

const styles = StyleSheet.create({ page: { flex: 1 } });
