import HolyPlayer from 'holy-player';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';
import { useLanguage, useT } from '@/i18n';
import { formatBytes } from '@/lib/format';
import { openLink } from '@/lib/openLink';
import type { Release } from '@/services/release';
import { cancelUpdate, skipUpdate, startUpdate, useProgress, useReady } from '@/services/updates';
import { closeSheet } from '@/store/sheet';
import { color, radius } from '@/theme';

import { sheetStyles } from './styles';

/** A new version of the app: what is in it, how it is being downloaded, and two answers. */
export function UpdateSheet({ release }: { release: Release }) {
  const t = useT();
  const language = useLanguage();
  const { stage, part } = useProgress();
  const isReady = useReady((state) => state.version === release.version);
  const isBusy = stage === 'loading' || stage === 'installing';
  const percent = Math.round(part * 100);
  return (
    <>
      <Text variant="title" style={sheetStyles.title}>
        {t('update.title', { version: release.version })}
      </Text>
      {release.notes !== '' && (
        <Text tone="secondary" style={styles.text}>
          {release.notes}
        </Text>
      )}
      <Text variant="caption" tone={stage === 'failed' ? 'text' : 'tertiary'} style={styles.text}>
        {stage === 'failed'
          ? t('update.failed')
          : isReady
            ? t('update.ready')
            : t('update.note', { size: formatBytes(release.file?.size ?? 0, language) })}
        {stage === 'offer' && !HolyPlayer.mayInstallUpdates() ? ` ${t('update.permission')}` : ''}
      </Text>
      {isBusy && (
        <View
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: percent }}
          style={styles.track}
        >
          <View style={[styles.done, { width: `${percent}%` }]} />
        </View>
      )}
      <View style={styles.answers}>
        <Button
          title={t(isBusy ? 'common.cancel' : 'update.later')}
          onPress={() => {
            if (isBusy) cancelUpdate();
            else skipUpdate(release);
            closeSheet();
          }}
          style={styles.answer}
        />
        <Button
          kind="primary"
          isBusy={stage === 'installing'}
          disabled={stage === 'loading'}
          title={
            stage === 'loading'
              ? t('update.loading', { percent })
              : t(stage === 'failed' ? 'common.retry' : 'update.action')
          }
          onPress={() => {
            // There is no build for this phone: the page of the release shows what there is.
            if (release.file) void startUpdate(release);
            else openLink(release.page);
          }}
          style={styles.answer}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  text: { paddingHorizontal: 22, paddingBottom: 14 },
  track: {
    height: 5,
    marginHorizontal: 22,
    marginBottom: 18,
    borderRadius: radius.pill,
    overflow: 'hidden',
    backgroundColor: color.pressed,
  },
  done: { height: 5, borderRadius: radius.pill, backgroundColor: color.text },
  answers: { flexDirection: 'row', gap: 12, paddingHorizontal: 22, paddingTop: 4, paddingBottom: 6 },
  answer: { flex: 1 },
});
