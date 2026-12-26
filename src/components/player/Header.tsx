import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { IconButton } from '@/components/ui/IconButton';
import { ChevronDown, More } from '@/components/ui/icons';
import { Text } from '@/components/ui/Text';
import { useT } from '@/i18n';
import { providerOf } from '@/providers/registry';
import type { Track } from '@/providers/types';
import { usePlayer } from '@/store/player';
import { closePlayer } from '@/store/playerView';
import { openSheet } from '@/store/sheet';

import { HEADER } from './layout';

/** What is being played: a list, or else the service the sound really comes from. */
export function useOrigin(track: Track): string {
  const queueTitle = usePlayer((state) => state.queueTitle);
  const playingFrom = usePlayer((state) => state.playingFrom);
  return queueTitle ?? providerOf(playingFrom ?? track.source).name;
}

export function CloseButton() {
  const t = useT();
  return <IconButton icon={ChevronDown} label={t('player.close')} isRaised onPress={closePlayer} />;
}

export function MenuButton({ track }: { track: Track }) {
  const t = useT();
  return (
    <IconButton
      icon={More}
      label={t('track.menu')}
      isRaised
      onPress={() => openSheet({ kind: 'track', track })}
    />
  );
}

/** `children` are the buttons that have no place beside the name when the phone lies on its side. */
export function Header({ track, children }: { track: Track; children?: ReactNode }) {
  const origin = useOrigin(track);
  return (
    <View style={styles.header}>
      <CloseButton />
      <Text
        variant="caption"
        tone="secondary"
        align={children ? 'left' : 'center'}
        numberOfLines={1}
        style={styles.origin}
      >
        {origin}
      </Text>
      {children}
      <MenuButton track={track} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { height: HEADER, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  origin: { flex: 1 },
});
