import { useRouter } from 'expo-router';

import { MenuItem } from '@/components/ui/MenuItem';
import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { useArtistPhoto, useSingers } from '@/services/artists';
import { openArtist } from '@/services/openArtist';
import { closeSheet } from '@/store/sheet';

import { sheetStyles } from './styles';

/** Several sing together: whose page to open. */
export function ChooseArtist({ track }: { track: Track }) {
  const t = useT();
  return (
    <>
      <Text variant="title" style={sheetStyles.title}>
        {t('search.artists')}
      </Text>
      {useSingers(track).map((name) => (
        <Singer key={name} name={name} song={track.title} />
      ))}
    </>
  );
}

function Singer({ name, song }: { name: string; song: string }) {
  const router = useRouter();
  const photo = useArtistPhoto(name, song);
  return (
    <MenuItem
      cover={photo ?? null}
      isRound
      title={name}
      onPress={() => {
        closeSheet();
        openArtist(name, router, song);
      }}
    />
  );
}
