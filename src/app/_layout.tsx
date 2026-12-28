import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, Stack, ThemeProvider, useRouter, type ErrorBoundaryProps } from 'expo-router';
import * as Linking from 'expo-linking';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import HolyPlayer, { GlassTargetView } from 'holy-player';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, TurboModuleRegistry, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { guarded } from '@/components/Boundary';
import { ChoiceBar } from '@/components/choice/ChoiceBar';
import { Dock, useIsAlone } from '@/components/dock/Dock';
import { PlayerOverlay } from '@/components/player/PlayerOverlay';
import { SheetHost } from '@/components/sheets/SheetHost';
import { Failure } from '@/components/ui/Failure';
import { ToastHost } from '@/components/ui/ToastHost';
import { prepareDatabase } from '@/db/client';
import { useDock } from '@/hooks/useDock';
import { device } from '@/lib/device';
import { queryClient } from '@/lib/queryClient';
import { showApp } from '@/lib/showApp';
import { stayAlive } from '@/lib/stayAlive';
import { whenFree } from '@/lib/whenFree';
import { followConnection } from '@/services/connection';
import { refreshDownloads } from '@/services/downloads';
import { readHome } from '@/services/home';
import { isMusicLink, queryIn } from '@/services/import/links';
import { openText } from '@/services/openText';
import { followArtwork } from '@/services/player/look';
import { watchSmoothness } from '@/services/smoothness';
import { followSync } from '@/services/sync';
import { watchMixes } from '@/services/taste/schedule';
import { watchForUpdates } from '@/services/updates';
import { stopChoosing } from '@/store/choice';
import { useDownloads } from '@/store/downloads';
import { closePlayer, openness, usePlayerView } from '@/store/playerView';
import { closeSheet, useSheet } from '@/store/sheet';
import { color } from '@/theme';

void SplashScreen.preventAutoHideAsync();

// Modules load on first use (see metro.config.js), but the root view of gestures needs its
// native module already loaded when it appears.
TurboModuleRegistry.getEnforcing('RNGestureHandlerModule');

/** A page opened by a link has the home page under it, so there is always a way back. */
export const unstable_settings = { anchor: '(tabs)' };

/** Some televisions cut off the edges of the picture, and nobody sits close to them. */
const TV_EDGES = { top: 24, right: 30, bottom: 22, left: 24 };

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: color.background, card: color.background, text: color.text },
};

export default function RootLayout() {
  const [isReady, setReady] = useState(false);
  const isPlayerOpen = usePlayerView((state) => state.isOpen);
  const hasSheet = useSheet((state) => state.content !== null && !state.isClosing);

  useEffect(() => {
    stayAlive();
    // Even without the database music plays, so a failure must not leave the user on the splash.
    prepareDatabase()
      .then(readHome)
      .catch(() => undefined)
      .finally(() => setReady(true));
    const unfollow = followArtwork();
    // Unfinished downloads continue; if there are none, the native player need not wake up.
    const hasDownloads = Object.keys(useDownloads.getState().items).length > 0;
    const forget = hasDownloads ? whenFree(() => void refreshDownloads()) : undefined;
    const stops = [unfollow, followConnection(), watchForUpdates(), followSync(), watchSmoothness()];
    return () => {
      forget?.();
      stops.forEach((stop) => stop());
    };
  }, []);

  useEffect(() => {
    if (!isReady) return;
    showApp();
    return watchMixes();
  }, [isReady]);

  // Nothing is drawn under the fully open player: half the work for the graphics chip.
  const screens = useAnimatedStyle(() => ({ opacity: openness.get() > 0.995 ? 0 : 1 }));

  if (!isReady) return null;
  return (
    <GestureHandlerRootView style={styles.root}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider value={theme}>
          <StatusBar style="light" />
          <Edges>
            {/* The dock is glass over the pages; sheets and toasts are glass over all of this. */}
            <GlassTargetView isShut={hasSheet} style={styles.fill}>
              <GlassTargetView isShut={isPlayerOpen} style={styles.fill}>
                <Animated.View
                  style={[styles.fill, screens]}
                  importantForAccessibility={isPlayerOpen ? 'no-hide-descendants' : 'auto'}
                >
                  <Beside>
                    <Stack
                      screenLayout={guarded}
                      screenOptions={{
                        headerShown: false,
                        animation: 'ios_from_right',
                        contentStyle: { backgroundColor: color.background },
                      }}
                    />
                  </Beside>
                </Animated.View>
              </GlassTargetView>
              <Dock />
              <ChoiceBar />
              <PlayerOverlay />
            </GlassTargetView>
            <Links />
            <SheetHost />
            <ToastHost />
          </Edges>
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

/** What lies over the pages has broken. The music plays on, and everything can be put together anew. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(showApp, []);
  return (
    <View style={[styles.root, styles.broken]}>
      <Failure
        error={error}
        onRetry={() => {
          shutAll();
          void retry();
        }}
      />
    </View>
  );
}

/** What was open when it broke must not break it again. */
function shutAll() {
  useSheet.setState(useSheet.getInitialState());
  usePlayerView.setState(usePlayerView.getInitialState());
  openness.set(0);
  stopChoosing();
}

function Edges({ children }: { children: ReactNode }) {
  if (!device.isTv) return children;
  return <SafeAreaInsetsContext.Provider value={TV_EDGES}>{children}</SafeAreaInsetsContext.Provider>;
}

/** Pages get the screen without the side where the dock stands. */
function Beside({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { beside } = useDock();
  const isAlone = useIsAlone();
  const room = { ...insets, left: insets.left + (isAlone ? 0 : beside) };
  return <SafeAreaInsetsContext.Provider value={room}>{children}</SafeAreaInsetsContext.Provider>;
}

/**
 * "Share → Holy" in Spotify, YouTube or any other app opens the same thing here, and a line
 * selected in a chat becomes a search: it may be the words of a song.
 */
function Links() {
  const router = useRouter();
  useEffect(() => {
    const open = (text: string | null) => {
      if (!text) return;
      closeSheet();
      const q = isMusicLink(text) ? '' : queryIn(text);
      if (!q) return void openText(text, router);
      closePlayer();
      router.dismissTo({ pathname: '/search', params: { q } });
    };
    open(HolyPlayer.takeSharedText());
    const shared = HolyPlayer.addListener('onSharedText', ({ text }) => open(text));
    // A shortcut of the launcher opens a screen, and nothing must cover it.
    const address = Linking.addEventListener('url', ({ url }) => {
      closeSheet();
      if (!url.includes('://player') && usePlayerView.getState().isOpen) closePlayer();
    });
    return () => {
      shared.remove();
      address.remove();
    };
  }, [router]);
  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.background },
  broken: { justifyContent: 'center' },
  fill: { flex: 1 },
});
