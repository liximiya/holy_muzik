import { useState } from 'react';
import { Linking } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Empty } from '@/components/ui/Empty';
import { Failure } from '@/components/ui/Failure';
import { Phone } from '@/components/ui/icons';
import { RowPlaceholders } from '@/components/ui/Placeholder';
import { useT } from '@/i18n';
import { allowPhoneMusic, usePhoneMusic } from '@/services/phoneMusic';

import { SongList } from './Songs';

/** The user's own files. Android asks for permission, so first it is said what it is for. */
export function PhoneSongs() {
  const t = useT();
  const { data, error, isLoading, refetch } = usePhoneMusic();
  const [isBlocked, setBlocked] = useState(false);

  if (isLoading) return <RowPlaceholders />;
  if (error) return <Failure error={error} onRetry={() => void refetch()} />;
  if (!data) {
    return (
      <Empty
        icon={Phone}
        title={t('library.phoneAsk')}
        hint={t('library.phoneAskHint')}
        action={
          <Button
            kind="primary"
            title={t(isBlocked ? 'library.phoneSettings' : 'library.phoneAllow')}
            onPress={() => {
              if (isBlocked) void Linking.openSettings();
              else void allowPhoneMusic().then((answer) => setBlocked(answer === 'blocked'));
            }}
          />
        }
      />
    );
  }
  return (
    <SongList
      tracks={data}
      title={t('source.local')}
      empty={<Empty icon={Phone} title={t('library.phoneEmpty')} hint={t('library.phoneEmptyHint')} />}
    />
  );
}
