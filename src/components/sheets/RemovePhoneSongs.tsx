import { Hide, Trash } from '@/components/ui/icons';
import { MenuItem } from '@/components/ui/MenuItem';
import { Text } from '@/components/ui/Text';
import { errorKey, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { ASKS_ITSELF, deleteSongs, hideSongs } from '@/services/phoneChanges';
import { stopChoosing } from '@/store/choice';
import { closeSheet, openSheet } from '@/store/sheet';

import { sheetStyles } from './styles';

/** Songs of the phone: they leave only the app, or the phone as well. */
export function RemovePhoneSongs({ tracks }: { tracks: readonly Track[] }) {
  const t = useT();
  const count = tracks.length;
  const act = (work: () => Promise<unknown>) => {
    closeSheet();
    stopChoosing();
    work().catch((error: unknown) => showToast({ key: errorKey(error) }));
  };
  const hide = async () => {
    await hideSongs(tracks);
    showToast({ key: 'toast.hidden' });
  };
  const remove = async () => {
    const gone = await deleteSongs(tracks);
    if (gone > 0) showToast({ key: 'toast.deleted' });
  };
  // One file or several: how many exactly does not matter for the words.
  const files = { count: Math.min(count, 2) };
  return (
    <>
      <Text variant="title" numberOfLines={2} style={sheetStyles.title}>
        {count === 1 ? tracks[0]?.title : t('common.tracks', { count })}
      </Text>
      <MenuItem
        icon={Hide}
        title={t('phone.hide')}
        note={t('phone.hideNote', files)}
        onPress={() => act(hide)}
      />
      <MenuItem
        icon={Trash}
        title={t('phone.delete')}
        note={t('phone.deleteNote', files)}
        onPress={() => {
          if (ASKS_ITSELF) return act(remove);
          openSheet({
            kind: 'question',
            title: t('phone.deleteQuestion', { count }),
            note: t('phone.deleteNote', files),
            action: t('common.delete'),
            onAgree: () => act(remove),
          });
        }}
      />
    </>
  );
}
