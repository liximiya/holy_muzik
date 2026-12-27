import HolyPlayer from 'holy-player';

import { queryClient } from '@/lib/queryClient';

/** What has not loaded without a connection loads by itself as soon as there is one again. */
export function followConnection(): () => void {
  const subscription = HolyPlayer.addListener('onInternet', () => {
    void queryClient.refetchQueries({ type: 'active', predicate: ({ state }) => state.status === 'error' });
  });
  return () => subscription.remove();
}
