import { Stack } from 'expo-router';
import { Platform } from 'react-native';

import { C } from '@/constants/theme';

export default function SearchLayout() {
  return (
    <Stack
      screenOptions={{
        // iOS: transparent large-title bar over content. Android: solid bar (no content inset adjustment there).
        headerTransparent: Platform.OS === 'ios',
        headerStyle: Platform.OS === 'ios' ? undefined : { backgroundColor: C.ink },
        headerShadowVisible: false,
        headerLargeTitle: true,
        headerTintColor: C.text,
        headerLargeTitleStyle: { color: C.text },
        contentStyle: { backgroundColor: C.ink },
      }}
    />
  );
}
