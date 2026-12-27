import * as Linking from 'expo-linking';

import { device } from './device';
import { showToast } from './toast';

/** In the browser. A television seldom has one: there the address itself is shown. */
export function openLink(url: string): void {
  const showAddress = () =>
    showToast({ key: 'toast.address', params: { address: url.replace(/^https:\/\//, '') } });
  if (device.isTv) showAddress();
  else Linking.openURL(url).catch(showAddress);
}
