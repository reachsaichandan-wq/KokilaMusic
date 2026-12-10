import '@/lib/yt/polyfills';
import { installLogCapture } from '@/lib/log';

import { DarkTheme, Stack, ThemeProvider, usePathname } from 'expo-router';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, Inter_900Black, useFonts } from '@expo-google-fonts/inter';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { LaunchSplash } from '@/components/launch-splash';
import { TrackActionsHost } from '@/components/media';
import { UpdateBanner } from '@/components/update-banner';
import { VideoOverlay } from '@/components/video-overlay';
import { TogetherBridge } from '@/components/together-bridge';
import { C } from '@/constants/theme';
import { loadAccount } from '@/lib/account';
import { analyticsScreen, startAnalytics } from '@/lib/analytics';
import { getDb } from '@/lib/db';
import { initPlayer } from '@/lib/player';
import { startWatchBridge } from '@/lib/watch';
import { syncDirection } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { EvaluatorHost } from '@/lib/yt/evaluator';

installLogCapture();
SplashScreen.preventAutoHideAsync();

const edgeSwipeOnly = { fullScreenGestureEnabled: false } as const;

const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: C.ink, card: C.ink, primary: C.rose, text: C.text } };

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold, Inter_900Black });
  const show = ready && (fontsLoaded || !!fontError);
  const path = usePathname();
  useEffect(() => {
    if (ready) analyticsScreen(path || '/');
  }, [ready, path]);

  useEffect(() => {
    (async () => {
      getDb();
      useSettings.getState().hydrate();
      syncDirection();
      startAnalytics();
      await loadAccount();
      await initPlayer();
      startWatchBridge();
      setReady(true);
    })();
  }, []);

  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: C.ink }}>
        <EvaluatorHost />
        {show ? (
          <>
            {/* iOS: swipe back from anywhere on a pushed page, not just the left edge. Pages with
                sideways-scrolling rows keep the edge swipe, so the two gestures don't compete. */}
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.ink }, fullScreenGestureEnabled: true }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="album/[id]" options={edgeSwipeOnly} />
              <Stack.Screen name="artist/[id]" options={edgeSwipeOnly} />
              <Stack.Screen name="discography" options={edgeSwipeOnly} />
              <Stack.Screen name="charts" options={edgeSwipeOnly} />
              <Stack.Screen name="explore" options={edgeSwipeOnly} />
              <Stack.Screen name="settings/app-log" options={edgeSwipeOnly} />
              <Stack.Screen name="welcome" options={{ animation: 'fade', gestureEnabled: false }} />
              <Stack.Screen name="player" options={{ ...edgeSwipeOnly, presentation: 'transparentModal', animation: 'slide_from_bottom', contentStyle: { backgroundColor: 'transparent' } }} />
              <Stack.Screen name="queue" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.6, 1], sheetGrabberVisible: true }} />
              <Stack.Screen name="lyrics-editor" options={{ presentation: 'fullScreenModal' }} />
              <Stack.Screen name="share-lyrics" options={{ presentation: 'modal' }} />
              <Stack.Screen name="radio" options={{ presentation: 'modal' }} />
              <Stack.Screen name="comments" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.7, 1], sheetGrabberVisible: true }} />
              <Stack.Screen name="lyrics" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
              <Stack.Screen name="sign-in" options={{ presentation: 'fullScreenModal' }} />
              <Stack.Screen name="new-playlist" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.5], sheetGrabberVisible: true }} />
              <Stack.Screen name="create" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.5], sheetGrabberVisible: true }} />
              <Stack.Screen name="sleep" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.5], sheetGrabberVisible: true }} />
              <Stack.Screen name="wrapped" options={{ presentation: 'fullScreenModal' }} />
            </Stack>
            <VideoOverlay />
            <TrackActionsHost />
            <TogetherBridge />
            <UpdateBanner />
          </>
        ) : null}
        <LaunchSplash ready={show} />
      </View>
    </ThemeProvider>
  );
}
