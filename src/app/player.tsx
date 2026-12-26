import { Redirect } from 'expo-router';
import { useEffect } from 'react';

import { openPlayer } from '@/store/playerView';

/** `holymuzik://player` — the notification opens the app here. The player itself is an overlay. */
export default function PlayerRoute() {
  useEffect(() => openPlayer(), []);
  return <Redirect href="/" />;
}
