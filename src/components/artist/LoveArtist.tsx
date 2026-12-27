import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';

import { IconButton } from '@/components/ui/IconButton';
import { Heart } from '@/components/ui/icons';
import { useT } from '@/i18n';
import { showToast } from '@/lib/toast';
import { say, takeBack, verdictOn } from '@/services/taste/opinions';
import { artistOpinion } from '@/services/taste/portrait';
import { artistKey } from '@/providers/matching';

/** More of this artist, please: the playlists put together for the user listen to it. */
export function LoveArtist({ name, artworkUrl }: { name: string; artworkUrl?: string }) {
  const t = useT();
  const { data: verdict } = useQuery({
    queryKey: ['library', 'mixes', 'verdict', artistKey(name)],
    queryFn: () => verdictOn(name),
  });
  const isLoved = verdict === 'more';
  const press = () => {
    void Haptics.selectionAsync();
    if (isLoved) return void takeBack(artistOpinion(artistKey(name)));
    void say('more', { artist: name, artworkUrl });
    showToast({ key: 'toast.artistLoved', params: { name } });
  };
  return (
    <IconButton
      icon={Heart}
      label={t(isLoved ? 'artist.unlove' : 'artist.love')}
      accessibilityState={{ selected: isLoved }}
      isFilled={isLoved}
      isRaised
      onPress={press}
    />
  );
}
