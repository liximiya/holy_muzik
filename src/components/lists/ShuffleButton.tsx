import { IconButton } from '@/components/ui/IconButton';
import { Shuffle } from '@/components/ui/icons';
import { useT } from '@/i18n';
import type { Track } from '@/providers/types';
import { playTracks, toggleShuffle } from '@/services/player/controller';
import { useIsListShuffled } from '@/store/player';

interface Props {
  tracks: readonly Track[];
  /** What the queue will be called. */
  title: string;
  isOffered?: boolean;
  isOver?: boolean;
}

/** Starts the list in a random order. While it plays so, the button is white and puts the order back. */
export function ShuffleButton({ tracks, title, isOffered, isOver }: Props) {
  const t = useT();
  const isOn = useIsListShuffled(title, tracks);
  return (
    <IconButton
      icon={Shuffle}
      label={t(isOn ? 'player.shuffleOn' : 'player.shuffleOff')}
      accessibilityState={{ selected: isOn }}
      isRaised
      isOver={isOver}
      isOn={isOn}
      onPress={() =>
        void (isOn ? toggleShuffle() : playTracks(tracks, 0, { title, isOffered, shuffle: true }))
      }
    />
  );
}
