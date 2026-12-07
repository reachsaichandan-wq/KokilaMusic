import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Glass, Icon } from '@/components/ui';
import { C } from '@/constants/theme';
import { applyAppUpdate, dismissAppUpdate, startUpdateChecks, useAppUpdate } from '@/lib/app-updates';

/** "New update available" card at the top of the app, shown once an update has downloaded. */
export function UpdateBanner() {
  const insets = useSafeAreaInsets();
  const { phase, message, dismissed } = useAppUpdate();
  useEffect(() => {
    startUpdateChecks();
  }, []);
  if (phase !== 'ready' || dismissed) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + 6, left: 12, right: 12, zIndex: 1000 }}>
      <Glass style={{ borderRadius: 20, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(20,14,24,.92)' }}>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.rose, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="arrow.down.circle" size={20} color="#fff" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }} accessible accessibilityRole="alert" accessibilityLabel={`New update available. ${message ?? ''}`}>
          <Text style={{ color: C.text, fontSize: 15, fontWeight: '700' }}>New update available</Text>
          <Text style={{ color: C.text2, fontSize: 13 }} numberOfLines={2}>{message ?? 'Restart to get the latest fixes and features.'}</Text>
        </View>
        <Pressable onPress={dismissAppUpdate} hitSlop={8} accessibilityRole="button" accessibilityLabel="Later" style={{ paddingHorizontal: 6, height: 36, justifyContent: 'center' }}>
          <Text style={{ color: C.text2, fontWeight: '600' }}>Later</Text>
        </Pressable>
        <Pressable onPress={applyAppUpdate} accessibilityRole="button" accessibilityLabel="Restart to update" style={({ pressed }) => ({ paddingHorizontal: 14, height: 36, borderRadius: 18, justifyContent: 'center', backgroundColor: C.text, opacity: pressed ? 0.8 : 1 })}>
          <Text style={{ color: C.ink, fontWeight: '800' }}>Restart</Text>
        </Pressable>
      </Glass>
    </View>
  );
}
