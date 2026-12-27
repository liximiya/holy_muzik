import { IconButton } from '@/components/ui/IconButton';
import { Ban } from '@/components/ui/icons';
import { errorKey, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { refuse } from '@/services/taste/refuse';
import { color } from '@/theme';

/** For a song the app has offered: not this one again, and on to the next. */
export function RefuseSong({ track }: { track: Track }) {
  const t = useT();
  return (
    <IconButton
      icon={Ban}
      label={t('track.refuse')}
      iconSize={25}
      tint={color.secondary}
      onPress={() => void refuse({ track }).catch((error: unknown) => showToast({ key: errorKey(error) }))}
    />
  );
}
