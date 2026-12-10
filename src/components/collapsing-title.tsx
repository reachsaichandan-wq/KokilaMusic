import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { C } from '@/constants/theme';

/**
 * Slim bar with a small centred title that fades in once a screen's large title has scrolled up
 * under the status bar. Pair it with a 34pt title at the top of the scroll content and pass the
 * same `scrollY`. Only opacity changes, so it needs no Reduce Motion variant. Taps go through it.
 */
export function CollapsingTitle({ title, scrollY }: { title: string; scrollY: Animated.Value }) {
  const insets = useSafeAreaInsets();
  const bar = scrollY.interpolate({ inputRange: [0, 40], outputRange: [0, 1], extrapolate: 'clamp' });
  const text = scrollY.interpolate({ inputRange: [36, 60], outputRange: [0, 1], extrapolate: 'clamp' });
  return (
    // Decorative: the screen's large title is the heading screen readers use.
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[st.wrap, { height: insets.top + 44, paddingTop: insets.top, opacity: bar }]}>
      <View style={[StyleSheet.absoluteFill, st.fill]} />
      <Animated.View style={[st.center, { opacity: text }]}>
        <Text numberOfLines={1} style={st.title}>{title}</Text>
      </Animated.View>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, top: 0 },
  fill: { backgroundColor: 'rgba(6,6,10,.94)', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,.12)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 60 },
  title: { color: C.text, fontSize: 17, fontWeight: '700' },
});
