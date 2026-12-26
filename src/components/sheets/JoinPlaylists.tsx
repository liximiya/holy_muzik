import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { MenuItem } from '@/components/ui/MenuItem';
import { SwitchRow } from '@/components/ui/SettingRow';
import { Text } from '@/components/ui/Text';
import { allPlaylists, playlistById } from '@/db/library';
import { errorKey, useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import { joinPlaylists, missingIn } from '@/services/playlists';
import { closeSheet, openSheet } from '@/store/sheet';

import { sheetStyles } from './styles';

/** The first step: whose songs this playlist will get. */
export function ChooseOther({ playlistId, title }: { playlistId: number; title: string }) {
  const t = useT();
  const { data = [] } = useQuery({ queryKey: ['library', 'playlists'], queryFn: allPlaylists });
  return (
    <>
      <Text variant="title" numberOfLines={2} style={sheetStyles.title}>
        {t('playlist.joinWith', { title })}
      </Text>
      {data
        .filter(({ id }) => id !== playlistId)
        .map((other) => (
          <MenuItem
            key={other.id}
            cover={other.artworkUrl}
            title={other.title}
            note={t('common.tracks', { count: other.trackCount })}
            onPress={() => openSheet({ kind: 'joinWith', playlistId, title, other })}
          />
        ))}
    </>
  );
}

interface Props {
  playlistId: number;
  title: string;
  other: { id: number; title: string };
}

/** The second one: what will come of it. */
export function JoinQuestion({ playlistId, title, other }: Props) {
  const t = useT();
  const [isLastUse, setLastUse] = useState(false);
  const { data } = useQuery({
    queryKey: ['library', 'playlists', 'join', playlistId, other.id],
    queryFn: async () => {
      const [target, source] = await Promise.all([playlistById(playlistId), playlistById(other.id)]);
      const added = missingIn(target?.tracks ?? [], source?.tracks ?? []).length;
      return { added, repeated: (source?.tracks.length ?? 0) - added };
    },
    staleTime: 0,
  });

  const join = () => {
    closeSheet();
    joinPlaylists(playlistId, other.id, isLastUse)
      .then(() => showToast({ key: 'toast.addedToPlaylist', params: { title } }))
      .catch((error: unknown) => showToast({ key: errorKey(error) }));
  };

  return (
    <>
      <Text variant="title" numberOfLines={3} style={sheetStyles.title}>
        {t('playlist.joinQuestion', { title: other.title })}
      </Text>
      <Text tone="secondary" style={styles.note}>
        {data &&
          [
            data.added > 0 && t('playlist.joinAdded', { title, count: data.added }),
            data.repeated > 0 && t('playlist.joinRepeated', { count: data.repeated }),
          ]
            .filter(Boolean)
            .join(' ')}
      </Text>
      <SwitchRow
        title={t('playlist.joinDelete', { title: other.title })}
        value={isLastUse}
        onChange={setLastUse}
      />
      <View style={styles.answers}>
        <Button title={t('common.cancel')} onPress={closeSheet} style={styles.answer} />
        <Button
          kind="primary"
          title={t('playlist.joinAction')}
          disabled={!data || (data.added === 0 && !isLastUse)}
          onPress={join}
          style={styles.answer}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  note: { paddingHorizontal: 22, paddingBottom: 10, minHeight: 32 },
  answers: { flexDirection: 'row', gap: 12, paddingHorizontal: 22, paddingTop: 14, paddingBottom: 6 },
  answer: { flex: 1 },
});
