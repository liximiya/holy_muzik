import { Redirect } from 'expo-router';
import { useEffect } from 'react';

import { errorKey, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import { resumeStream } from '@/services/player/controller';

/** `holymuzik://stream` — from the long press on the icon of the app: music at once. */
export default function StreamRoute() {
  const t = useT();
  useEffect(() => {
    resumeStream(t('home.stream')).catch((error: unknown) => showToast({ key: errorKey(error) }));
  }, [t]);
  return <Redirect href="/" />;
}
