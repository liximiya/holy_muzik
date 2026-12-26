import { useQuery } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import HolyPlayer from 'holy-player';
import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TopBar } from '@/components/lists/TrackListScreen';
import { Screen } from '@/components/ui/Screen';
import { ChoiceRow, LinkRow, SettingGroup, SwitchRow } from '@/components/ui/SettingRow';
import { Text } from '@/components/ui/Text';
import { clearHistory } from '@/db/library';
import { useDock } from '@/hooks/useDock';
import { useLanguage, useT } from '@/i18n';
import { sourceName } from '@/i18n/sourceName';
import { device, VERSION } from '@/lib/device';
import { formatBytes } from '@/lib/format';
import { refreshLibrary } from '@/lib/queryClient';
import { showToast } from '@/lib/toast';
import { SEARCHABLE } from '@/providers/registry';
import type { Quality, SourceId } from '@/providers/types';
import { REPOSITORY } from '@/services/release';
import { useUpdate } from '@/services/updates';
import { changeSettings, useSettings, type GlassMode, type Language } from '@/store/settings';
import { openSheet } from '@/store/sheet';
import { GUTTER } from '@/theme';

function addWidget(kind: 'player' | 'cover'): void {
  // Some launchers cannot be asked; then the user is told where to look.
  if (!HolyPlayer.pinWidget(kind)) showToast({ key: 'settings.widgetByHand' });
}

export default function SettingsScreen() {
  const t = useT();
  const language = useLanguage();
  const insets = useSafeAreaInsets();
  const { contentPadding } = useDock();
  const settings = useSettings();
  const update = useUpdate();
  const [isScrolled, setScrolled] = useState(false);
  const { data: storage, refetch } = useQuery({
    queryKey: ['storage'],
    queryFn: () => HolyPlayer.getStorage(),
    staleTime: 0,
  });

  const qualities: { value: Quality; title: string }[] = [
    { value: 'high', title: t('settings.high') },
    { value: 'low', title: t('settings.low') },
  ];
  const languages: { value: Language; title: string }[] = [
    { value: 'auto', title: t('settings.auto') },
    { value: 'ru', title: 'Русский' },
    { value: 'en', title: 'English' },
  ];
  const glass: { value: GlassMode; title: string }[] = [
    { value: 'auto', title: t('settings.auto') },
    { value: 'real', title: t('settings.glassReal') },
    { value: 'light', title: t('settings.glassLight') },
  ];
  const sizes = [256, 512, 1024, 2048].map((value) => ({
    value,
    title: formatBytes(value * 1024 * 1024, language),
  }));

  const toggleSource = (id: SourceId, isOn: boolean) =>
    changeSettings({
      disabledSources: isOn
        ? settings.disabledSources.filter((item) => item !== id)
        : [...settings.disabledSources, id],
    });

  return (
    <Screen over={<TopBar title={t('tab.settings')} isSolid={isScrolled} />}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={64}
        onScroll={({ nativeEvent }) => setScrolled(nativeEvent.contentOffset.y > 40)}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 60, paddingBottom: contentPadding },
        ]}
      >
        <Text variant="display" accessibilityRole="header" style={styles.title}>
          {t('tab.settings')}
        </Text>

        <SettingGroup title={t('settings.sound')}>
          <ChoiceRow
            title={t('settings.wifiQuality')}
            options={qualities}
            value={settings.wifiQuality}
            onChange={(wifiQuality) => changeSettings({ wifiQuality })}
          />
          <ChoiceRow
            title={t('settings.mobileQuality')}
            options={qualities}
            value={settings.mobileQuality}
            onChange={(mobileQuality) => changeSettings({ mobileQuality })}
          />
          <SwitchRow
            title={t('settings.levelling')}
            hint={t('settings.levellingHint')}
            value={settings.levelling}
            onChange={(levelling) => changeSettings({ levelling })}
          />
          <SwitchRow
            title={t('settings.autoplay')}
            hint={t('settings.autoplayHint')}
            value={settings.autoplay}
            onChange={(autoplay) => changeSettings({ autoplay })}
          />
          <LinkRow
            title={t('settings.equalizer')}
            onPress={() =>
              void HolyPlayer.openEqualizer().then((isOpen) => {
                if (!isOpen) showToast({ key: 'settings.noEqualizer' });
              })
            }
          />
        </SettingGroup>

        <SettingGroup title={t('settings.look')}>
          <ChoiceRow
            title={t('settings.language')}
            options={languages}
            value={settings.language}
            onChange={(value) => changeSettings({ language: value })}
          />
          <ChoiceRow
            title={t('settings.glass')}
            hint={t('settings.glassHint')}
            options={glass}
            value={settings.glass}
            onChange={(value) => changeSettings({ glass: value })}
          />
          {!device.isTv && (
            <>
              <LinkRow title={t('settings.widgetPlayer')} onPress={() => addWidget('player')} />
              <LinkRow title={t('settings.widgetCover')} onPress={() => addWidget('cover')} />
            </>
          )}
        </SettingGroup>

        <SettingGroup title={t('settings.downloads')}>
          <ChoiceRow
            title={t('settings.downloadQuality')}
            options={qualities}
            value={settings.downloadQuality}
            onChange={(downloadQuality) => changeSettings({ downloadQuality })}
          />
          <SwitchRow
            title={t('settings.wifiOnly')}
            value={settings.wifiOnlyDownloads}
            onChange={(wifiOnlyDownloads) => changeSettings({ wifiOnlyDownloads })}
          />
          <ChoiceRow
            title={t('settings.cache')}
            hint={t('settings.cacheHint')}
            options={sizes}
            value={settings.cacheMb}
            onChange={(cacheMb) => changeSettings({ cacheMb })}
          />
          <LinkRow
            title={t('settings.clearCache')}
            hint={
              storage &&
              t('settings.used', {
                cache: formatBytes(storage.cache, language),
                downloads: formatBytes(storage.downloads, language),
              })
            }
            onPress={() => {
              void HolyPlayer.clearCache().then(() => {
                showToast({ key: 'toast.cacheCleared' });
                setTimeout(() => void refetch(), 800);
              });
            }}
          />
          <LinkRow
            title={t('settings.clearHistory')}
            onPress={() =>
              openSheet({
                kind: 'question',
                title: t('settings.clearHistoryQuestion'),
                note: t('settings.clearHistoryNote'),
                action: t('common.clear'),
                onAgree: () => void clearHistory().then(() => refreshLibrary('history')),
              })
            }
          />
        </SettingGroup>

        <SettingGroup title={t('settings.sources')}>
          {SEARCHABLE.map((id) => (
            <SwitchRow
              key={id}
              title={sourceName(id, t)}
              value={!settings.disabledSources.includes(id)}
              onChange={(isOn) => toggleSource(id, isOn)}
            />
          ))}
        </SettingGroup>

        <SettingGroup title={t('settings.about')}>
          {update && (
            <LinkRow
              title={t('settings.update', { version: update.version })}
              hint={update.file ? formatBytes(update.file.size, language) : undefined}
              onPress={() => openSheet({ kind: 'update', release: update })}
            />
          )}
          <LinkRow
            title={t('settings.code')}
            hint={t('settings.version', { version: VERSION })}
            onPress={() => void Linking.openURL(REPOSITORY)}
          />
        </SettingGroup>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 30 },
  title: { paddingHorizontal: GUTTER },
});
