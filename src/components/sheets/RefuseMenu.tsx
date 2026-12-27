import { Ban, Person } from '@/components/ui/icons';
import { MenuItem } from '@/components/ui/MenuItem';
import { Text } from '@/components/ui/Text';
import { errorKey, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { useSingers } from '@/services/artists';
import { refuse } from '@/services/taste/refuse';
import { closeSheet } from '@/store/sheet';

import { sheetStyles } from './styles';

const MOST_NAMES = 3;

/** One song may be tired of, or everything somebody sings. */
export function RefuseMenu({ track }: { track: Track }) {
  const t = useT();
  const singers = useSingers(track);
  const act = (subject: Parameters<typeof refuse>[0]) => () => {
    closeSheet();
    refuse(subject).catch((error: unknown) => showToast({ key: errorKey(error) }));
  };
  return (
    <>
      <Text variant="title" numberOfLines={2} style={sheetStyles.title}>
        {t('refuse.title')}
      </Text>
      <MenuItem icon={Ban} title={t('refuse.song')} note={track.title} onPress={act({ track })} />
      {singers.slice(0, MOST_NAMES).map((name) => (
        <MenuItem
          key={name}
          icon={Person}
          title={t('refuse.artist', { name })}
          onPress={act({ artist: name })}
        />
      ))}
    </>
  );
}
