import { useRouter } from 'expo-router';
import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { createPlaylist, renamePlaylist } from '@/db/library';
import { useT } from '@/i18n';
import { refreshLibrary } from '@/lib/queryClient';
import { showToast } from '@/lib/toast';
import type { Track } from '@/providers/types';
import { stopChoosing } from '@/store/choice';
import { closeSheet } from '@/store/sheet';
import { color } from '@/theme';

import { sheetStyles } from './styles';

interface Props {
  /** Present when an existing playlist is being renamed. */
  playlistId?: number;
  title?: string;
  tracks?: readonly Track[];
}

export function PlaylistName({ playlistId, title = '', tracks = [] }: Props) {
  const t = useT();
  const router = useRouter();
  const [name, setName] = useState(title);
  const isNew = playlistId === undefined;

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    closeSheet();
    stopChoosing();
    if (isNew) {
      const id = await createPlaylist(trimmed, tracks);
      if (tracks.length > 0) showToast({ key: 'toast.addedToPlaylist', params: { title: trimmed } });
      else router.push({ pathname: '/playlist/[id]', params: { id: String(id) } });
    } else {
      await renamePlaylist(playlistId, trimmed);
    }
    refreshLibrary('playlists');
  };

  return (
    <>
      <Text variant="title" style={sheetStyles.title}>
        {t(isNew ? 'library.newPlaylist' : 'playlist.rename')}
      </Text>
      <View style={sheetStyles.form}>
        <TextInput
          autoFocus
          value={name}
          onChangeText={setName}
          onSubmitEditing={() => void save()}
          placeholder={t('playlist.name')}
          placeholderTextColor={color.tertiary}
          selectionColor={color.text}
          maxLength={80}
          returnKeyType="done"
          style={sheetStyles.input}
        />
        <Button
          kind="primary"
          title={t(isNew ? 'playlist.create' : 'common.done')}
          disabled={!name.trim()}
          onPress={() => void save()}
        />
      </View>
    </>
  );
}
