import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C } from '@/constants/theme';
import { recentlyPlayed } from '@/lib/db';

/**
 * The tab screens' top backdrop: blurred artwork of your last song, a pink-orange glow, fading into
 * ink. Place it first inside a ScrollView (it scrolls away) or behind one (it stays put); it runs up
 * under the status bar either way.
 */
export function ArtBackdrop({ uri, height = 460 }: { uri?: string; height?: number }) {
  const art = uri ?? recentlyPlayed(1)[0]?.thumb;
  return (
    <>
      <View pointerEvents="none" style={{ position: 'absolute', left: -40, right: -40, top: -40, height }}>
        {art ? <Image source={{ uri: art }} blurRadius={50} style={{ width: '100%', height: '100%', opacity: 0.6 }} contentFit="cover" /> : null}
      </View>
      <LinearGradient pointerEvents="none" colors={['rgba(255,92,122,.5)', 'rgba(255,138,92,.18)', 'rgba(6,6,10,0)']} start={{ x: 0.1, y: 0 }} end={{ x: 0.6, y: 0.9 }} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: height - 100 }} />
      <LinearGradient pointerEvents="none" colors={['rgba(6,6,10,.2)', C.ink]} locations={[0, 0.75]} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: height + 100 }} />
    </>
  );
}

/** A dark band under the status bar that fades in once content scrolls beneath it. */
export function StatusScrim({ scrollY }: { scrollY: Animated.Value }) {
  const insets = useSafeAreaInsets();
  const opacity = scrollY.interpolate({ inputRange: [0, 60], outputRange: [0, 1], extrapolate: 'clamp' });
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: insets.top + 24, opacity }}>
      <LinearGradient colors={['rgba(6,6,10,.96)', 'rgba(6,6,10,.85)', 'rgba(6,6,10,0)']} locations={[0, 0.6, 1]} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
}
