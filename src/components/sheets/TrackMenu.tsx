import { useRouter } from 'expo-router';
import { Share, StyleSheet, View } from 'react-native';

import {
  AddToEnd,
  AddToList,
  Ban,
  CheckAll,
  Download,
  Heart,
  Lyrics,
  Moon,
  Pencil,
  Person,
  PlayNext,
  Radio,
  RemoveFromList,
  Share as ShareSign,
  Trash,
} from '@/components/ui/icons';
import { MenuItem } from '@/components/ui/MenuItem';
import { Text } from '@/components/ui/Text';
import { TrackCover } from '@/components/ui/TrackCover';
import { artistName, errorKey, useT } from '@/i18n';
import { sourceName } from '@/i18n/sourceName';
import { device } from '@/lib/device';
import { showToast } from '@/lib/toast';
import { shareUrl } from '@/lib/shareUrl';
import { isReceived, type Track } from '@/providers/types';
import { useSingers } from '@/services/artists';
import { download, removeDownloads } from '@/services/downloads';
import { useLyrics } from '@/services/lyrics';
import { openArtist, openEditor } from '@/services/openArtist';
import { addToQueue, playNext, playTracks } from '@/services/player/controller';
import { similarTracks } from '@/services/player/similar';
import { removeSongs } from '@/services/playlists';
import { useDownloadStatus } from '@/store/downloads';
import { toggleLike, useIsLiked } from '@/store/likes';
import { selectTrack, usePlayer } from '@/store/player';
import { closeSheet, openSheet } from '@/store/sheet';
import { radius } from '@/theme';

interface Props {
  track: Track;
  playlistId?: number;
  /** Begins the choice of several songs with this one. */
  onChoose?: () => void;
}

export function TrackMenu({ track, playlistId, onChoose }: Props) {
  const t = useT();
  const router = useRouter();
  const isLiked = useIsLiked(track.id);
  const status = useDownloadStatus(track.id);
  const isPlaying = usePlayer((state) => selectTrack(state)?.id === track.id);
  const { lyrics } = useLyrics(isPlaying ? track : undefined);
  const [singer, ...others] = useSingers(track);

  const isFile = track.source === 'local' && !isReceived(track);
  /** Closes the menu at once and does the work after it. */
  const act = (action: () => Promise<unknown> | void) => () => {
    closeSheet();
    void Promise.resolve(action()).catch((error: unknown) => showToast({ key: errorKey(error) }));
  };

  return (
    <View>
      <View style={styles.header}>
        <TrackCover track={track} size={52} radius={radius.cover} />
        <View style={styles.names}>
          <Text variant="heading" numberOfLines={1}>
            {track.title}
          </Text>
          <Text variant="caption" tone="secondary" numberOfLines={1}>
            {artistName(track, t)} · {sourceName(track.source, t)}
          </Text>
        </View>
      </View>
      <MenuItem
        icon={Heart}
        isFilled={isLiked}
        title={t(isLiked ? 'track.unlike' : 'track.like')}
        onPress={act(() => toggleLike(track))}
      />
      <MenuItem
        icon={PlayNext}
        title={t('track.playNext')}
        onPress={act(async () => {
          await playNext([track]);
          showToast({ key: 'toast.playNext', params: { count: 1 } });
        })}
      />
      <MenuItem
        icon={AddToEnd}
        title={t('track.addToQueue')}
        onPress={act(async () => {
          await addToQueue([track]);
          showToast({ key: 'toast.addedToQueue' });
        })}
      />
      <MenuItem
        icon={AddToList}
        title={t('track.addToPlaylist')}
        onPress={() => openSheet({ kind: 'choosePlaylist', tracks: [track] })}
      />
      {playlistId !== undefined && (
        <MenuItem
          icon={RemoveFromList}
          title={t('track.removeFromPlaylist')}
          onPress={act(() => removeSongs(playlistId, [track.id]))}
        />
      )}
      {isFile || (track.source === 'local' && status !== 'done') ? null : status === undefined ||
        status === 'failed' ? (
        <MenuItem
          icon={Download}
          title={t('track.download')}
          onPress={act(async () => {
            const count = await download([track]);
            showToast({ key: 'toast.downloading', params: { count } });
          })}
        />
      ) : (
        <MenuItem
          icon={Trash}
          title={t('track.removeDownload')}
          onPress={act(() => removeDownloads([track.id]))}
        />
      )}
      <MenuItem
        icon={Radio}
        title={t('track.radio')}
        onPress={act(async () => {
          await playTracks([track, ...(await similarTracks([track]))], 0, { title: t('track.radio') });
        })}
      />
      {singer !== undefined && (
        <MenuItem
          icon={Person}
          title={t('track.findArtist')}
          onPress={
            others.length > 0
              ? () => openSheet({ kind: 'artists', track })
              : act(() => openArtist(singer, router, track.title))
          }
        />
      )}
      {/* What is loved or lies on the phone is not something the app has offered. */}
      {!isLiked && track.source !== 'local' && (
        <MenuItem icon={Ban} title={t('track.refuse')} onPress={() => openSheet({ kind: 'refuse', track })} />
      )}
      {isFile && (
        <>
          <MenuItem icon={Pencil} title={t('phone.edit')} onPress={act(() => openEditor(track, router))} />
          <MenuItem
            icon={Trash}
            title={t('common.delete')}
            onPress={() => openSheet({ kind: 'removePhoneSongs', tracks: [track] })}
          />
        </>
      )}
      {onChoose && <MenuItem icon={CheckAll} title={t('choice.begin')} onPress={act(onChoose)} />}
      {lyrics && lyrics.lines.length > 0 && (
        <MenuItem icon={Lyrics} title={t('lyrics.move')} onPress={() => openSheet({ kind: 'moveWords' })} />
      )}
      {isPlaying && (
        <MenuItem icon={Moon} title={t('player.sleep')} onPress={() => openSheet({ kind: 'sleep' })} />
      )}
      {/* There is nobody on a television to send it to. */}
      {!device.isTv && (
        <MenuItem
          icon={ShareSign}
          title={t('track.share')}
          onPress={act(() => {
            const name = [track.artist, track.title].filter(Boolean).join(' — ');
            return Share.share({ message: `${name}\n${shareUrl(track)}` }).then(() => undefined);
          })}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 22,
    paddingTop: 6,
    paddingBottom: 14,
  },
  names: { flex: 1, gap: 2 },
});
