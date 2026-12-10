import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { C } from '@/constants/theme';
import { InTabContext } from '@/lib/tab-chrome';

// Each tab has its own stack (Expo Router shared routes): album, artist, playlist and the other
// browse pages open inside the tab you are in, so the tab bar stays and each tab keeps its own
// back history. `segment` says which tab this copy of the layout belongs to.

export const unstable_settings = {
  anchor: 'index',
  mixes: { anchor: 'mixes' },
  library: { anchor: 'library' },
  search: { anchor: 'search' },
};

/** Pages with sideways-scrolling rows keep the edge swipe, so the two gestures don't compete. */
const edgeSwipeOnly = { fullScreenGestureEnabled: false } as const;

export default function TabStack({ segment }: { segment: string }) {
  return (
    <InTabContext.Provider value>
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: C.ink },
        // iOS: swipe back from anywhere on the page, not just the left edge.
        fullScreenGestureEnabled: true,
      }}>
      {segment === '(search)' ? (
        <Stack.Screen
          name="search"
          options={{
            // iOS: transparent large-title bar over content. Android: the page draws its own header.
            headerShown: true,
            headerTransparent: Platform.OS === 'ios',
            headerStyle: Platform.OS === 'ios' ? undefined : { backgroundColor: C.ink },
            headerShadowVisible: false,
            headerLargeTitle: true,
            headerTintColor: C.text,
            headerLargeTitleStyle: { color: C.text },
          }}
        />
      ) : null}
      <Stack.Screen name="album/[id]" options={edgeSwipeOnly} />
      <Stack.Screen name="artist/[id]" options={edgeSwipeOnly} />
      <Stack.Screen name="discography" options={edgeSwipeOnly} />
      <Stack.Screen name="charts" options={edgeSwipeOnly} />
      <Stack.Screen name="explore" options={edgeSwipeOnly} />
    </Stack>
    </InTabContext.Provider>
  );
}
