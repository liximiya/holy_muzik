import HolyPlayer, { FIRST } from 'holy-player';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { sheetStyles } from '@/components/sheets/styles';
import { Button } from '@/components/ui/Button';
import { Glass } from '@/components/ui/Glass';
import { IconButton } from '@/components/ui/IconButton';
import { Computer, Handset, Sync, Television, Trash } from '@/components/ui/icons';
import { Screen } from '@/components/ui/Screen';
import { Spinner } from '@/components/ui/Spinner';
import { Text } from '@/components/ui/Text';
import { BELOW_BAR, TopBar } from '@/components/ui/TopBar';
import { useDock } from '@/hooks/useDock';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { useT, type Translate } from '@/i18n';
import { device } from '@/lib/device';
import { showToast } from '@/lib/toast';
import { isPhone, syncNow, useSync, type Peer } from '@/services/sync';
import type { Stage } from '@/services/sync/words';
import { openSheet } from '@/store/sheet';
import { color, GUTTER, radius, semibold } from '@/theme';

const DIGITS = 4;
/** On a large screen the button stays near the name of the device. */
const WIDEST = 620;
const ICONS = { phone: Handset, tv: Television, pc: Computer };

/** One press, and the songs are the same on all devices of the user. */
export default function SyncScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { contentPadding } = useDock();
  const keyboard = useKeyboardHeight();
  const { linked, stages } = useSync();
  const isMoving = linked.some(({ id }) => /library|songs/.test(stages[id]?.stage ?? ''));

  useEffect(() => {
    void HolyPlayer.syncOpen(true);
    return () => void HolyPlayer.syncOpen(false);
  }, []);

  const start = () => {
    // It is not switched off meanwhile: on a television the focus would jump to another button.
    if (isMoving) return;
    if (linked.some(({ isNear }) => isNear)) syncNow();
    else showToast({ key: 'sync.nobody' });
  };
  return (
    <Screen over={<TopBar title={t('sync.title')} isScrolled={false} />}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + BELOW_BAR + 12,
            paddingBottom: Math.max(contentPadding, insets.bottom + keyboard + 24),
          },
        ]}
      >
        <View style={styles.heading}>
          <Text variant="display" accessibilityRole="header">
            {t('sync.title')}
          </Text>
          <Text tone="secondary">{t('sync.about')}</Text>
        </View>
        {linked.length > 0 && (
          <View style={styles.card}>
            <Glass />
            <Text variant="heading">{t('sync.mine')}</Text>
            {linked.map((peer) => (
              <Linked key={peer.id} peer={peer} isNear={peer.isNear} stage={stages[peer.id]} />
            ))}
            <Button
              kind="primary"
              icon={Sync}
              title={t('sync.start')}
              nativeID={FIRST}
              onPress={start}
              style={styles.start}
            />
          </View>
        )}
        {isPhone ? <NewDevice /> : <NewPhone isKnown={linked.length > 0} />}
      </ScrollView>
    </Screen>
  );
}

function wordsOf(stage: Stage | undefined, isNear: boolean, t: Translate): string {
  switch (stage?.stage) {
    case 'library':
      return t('sync.library');
    case 'songs':
      return t('sync.songs', { done: stage.done, total: stage.total });
    case 'done':
      return stage.songs > 0 ? t('sync.added', { count: stage.songs }) : t('sync.same');
    case 'full':
      return t('sync.full');
    case 'failed':
      return t('sync.failed');
    case undefined:
      return t(isNear ? 'sync.near' : 'sync.away');
  }
}

function Linked({ peer, isNear, stage }: { peer: Peer; isNear: boolean; stage: Stage | undefined }) {
  const t = useT();
  const Icon = ICONS[peer.kind];
  const unlink = () =>
    openSheet({
      kind: 'question',
      title: t('sync.unlinkQuestion', { name: peer.name }),
      note: t('sync.unlinkNote'),
      action: t('sync.unlink'),
      onAgree: () => void HolyPlayer.syncUnlink(peer.id),
    });
  return (
    <View style={styles.row}>
      <Icon size={26} color={isNear ? color.text : color.tertiary} />
      <View style={styles.names}>
        <Text numberOfLines={1}>{peer.name}</Text>
        <Text variant="caption" tone="secondary" numberOfLines={2} accessibilityLiveRegion="polite">
          {wordsOf(stage, isNear, t)}
        </Text>
        {stage?.stage === 'songs' && (
          <View style={styles.rail}>
            <View style={[styles.fill, { width: `${(stage.done / stage.total) * 100}%` }]} />
          </View>
        )}
      </View>
      <IconButton
        icon={Trash}
        iconSize={20}
        tint={color.secondary}
        label={t('sync.unlink')}
        onPress={unlink}
      />
    </View>
  );
}

/** On a phone: a television or a computer is chosen, and then the code from its screen typed. */
function NewDevice() {
  const t = useT();
  const found = useSync((state) => state.found);
  const [chosen, setChosen] = useState<Peer | null>(null);
  const [isReady, setReady] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const field = useRef<ComponentRef<typeof TextInput>>(null);

  const call = async (peer: Peer) => {
    setChosen(peer);
    setReady(false);
    setCode('');
    const isThere = await HolyPlayer.syncLink(peer.id);
    if (!isThere) {
      setChosen(null);
      return showToast({ key: 'sync.silent' });
    }
    setReady(true);
    field.current?.focus();
  };
  const confirm = async (typed: string) => {
    if (!chosen || isBusy) return;
    setBusy(true);
    const isRight = await HolyPlayer.syncConfirm(typed).catch(() => false);
    setBusy(false);
    if (isRight) {
      Keyboard.dismiss();
      setChosen(null);
      return showToast({ key: 'sync.linked' });
    }
    showToast({ key: 'sync.wrong' });
    await call(chosen);
  };
  const type = (text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, DIGITS);
    setCode(digits);
    if (digits.length === DIGITS && isReady) void confirm(digits);
  };

  if (chosen) {
    const Icon = ICONS[chosen.kind];
    return (
      <View style={styles.card}>
        <Glass />
        <View style={styles.row}>
          <Icon size={26} />
          <View style={styles.names}>
            <Text numberOfLines={1}>{chosen.name}</Text>
            <Text variant="caption" tone="secondary">
              {t('sync.code')}
            </Text>
          </View>
          {(!isReady || isBusy) && <Spinner size={22} />}
        </View>
        <TextInput
          ref={field}
          value={code}
          onChangeText={type}
          keyboardType="number-pad"
          maxLength={DIGITS}
          selectionColor={color.text}
          accessibilityLabel={t('sync.code')}
          style={[sheetStyles.input, styles.code]}
        />
        <Button
          title={t('common.cancel')}
          onPress={() => {
            setChosen(null);
            void HolyPlayer.syncForget();
          }}
        />
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Glass />
      <Text variant="heading">{t('sync.add')}</Text>
      <Text variant="caption" tone="secondary">
        {t('sync.addHint')}
      </Text>
      {found.map((peer) => {
        const Icon = ICONS[peer.kind];
        return (
          <View key={peer.id} style={styles.row}>
            <Icon size={26} />
            <Text numberOfLines={1} style={styles.names}>
              {peer.name}
            </Text>
            <Button title={t('sync.connect')} onPress={() => void call(peer)} style={styles.connect} />
          </View>
        );
      })}
      {found.length === 0 && (
        <View style={styles.row}>
          <Spinner size={22} />
          <Text tone="secondary">{t('sync.searching')}</Text>
        </View>
      )}
    </View>
  );
}

/** On a television or a computer: the phone does it, and here is the code for it. */
function NewPhone({ isKnown }: { isKnown: boolean }) {
  const t = useT();
  const code = useSync((state) => state.code);
  if (code) {
    return (
      <View style={styles.card}>
        <Glass />
        <Text variant="heading" align="center">
          {t('sync.phoneCode')}
        </Text>
        <Text style={styles.shown} align="center" accessibilityLabel={[...code].join(' ')}>
          {code}
        </Text>
      </View>
    );
  }
  if (isKnown) return null;
  return (
    <View style={styles.card}>
      <Glass />
      <Text variant="heading">{t('sync.phone')}</Text>
      <Text variant="caption" tone="secondary">
        {t('sync.phoneHint', { name: t(device.isTv ? 'sync.thisTv' : 'sync.thisPc') })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: GUTTER - 6, gap: 16 },
  heading: { maxWidth: WIDEST, paddingHorizontal: 6, paddingBottom: 8, gap: 8 },
  card: { maxWidth: WIDEST, gap: 12, padding: 18, borderRadius: radius.card, overflow: 'hidden' },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 14 },
  names: { flex: 1, gap: 2 },
  start: { marginTop: 4 },
  connect: { minHeight: 40 },
  rail: { height: 4, marginTop: 6, borderRadius: 2, overflow: 'hidden', backgroundColor: color.faint },
  fill: { height: '100%', backgroundColor: color.text },
  code: {
    height: 64,
    paddingLeft: 28,
    fontSize: 30,
    fontWeight: semibold,
    letterSpacing: 14,
    textAlign: 'center',
  },
  shown: { fontSize: 64, lineHeight: 78, fontWeight: semibold, letterSpacing: 12 },
});
