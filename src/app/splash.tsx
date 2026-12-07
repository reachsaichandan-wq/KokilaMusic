import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';

import { Text } from '@/components/text';
import { C } from '@/constants/theme';

const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

/** Splash.dc.html: logo pops in, ring pulses, loader fills, then Welcome. Tap the logo for a bounce and an equalizer. */
export default function Splash() {
  const [eq, setEq] = useState(false);
  const glow = useSharedValue(0.6);
  const ring = useSharedValue(0);
  const load = useSharedValue(0);
  const bounce = useSharedValue(1);

  useEffect(() => {
    glow.set(withRepeat(withTiming(1, { duration: 2000, easing: Easing.inOut(Easing.ease) }), -1, true));
    ring.set(withDelay(600, withTiming(1, { duration: 1400, easing: Easing.out(Easing.ease) })));
    load.set(withDelay(300, withTiming(1, { duration: 2400, easing: EASE })));
    const t = setTimeout(() => router.replace('/welcome'), 2900);
    return () => clearTimeout(t);
  }, [glow, ring, load]);

  const glowSt = useAnimatedStyle(() => ({ opacity: glow.value, transform: [{ scale: 0.92 + glow.value * 0.08 }] }));
  const ringSt = useAnimatedStyle(() => ({ opacity: 1 - ring.value, transform: [{ scale: 1 + ring.value * 0.45 }] }));
  const loadSt = useAnimatedStyle(() => ({ width: `${load.value * 100}%` }));
  const logoSt = useAnimatedStyle(() => ({ transform: [{ scale: bounce.value }] }));

  const tap = () => {
    bounce.set(withSequence(withTiming(0.86, { duration: 120 }), withTiming(1.08, { duration: 180 }), withTiming(1, { duration: 200 })));
    ring.set(0);
    ring.set(withTiming(1, { duration: 900, easing: Easing.out(Easing.ease) }));
    setEq((v) => !v);
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <Animated.View pointerEvents="none" style={[st.glow, glowSt]}>
        <View style={[st.glowRing, { width: 520, height: 520, backgroundColor: 'rgba(140,170,255,.05)' }]} />
        <View style={[st.glowRing, { width: 360, height: 360, backgroundColor: 'rgba(140,170,255,.06)' }]} />
        <View style={[st.glowRing, { width: 220, height: 220, backgroundColor: 'rgba(255,170,90,.05)' }]} />
      </Animated.View>

      <View style={st.center}>
        <View style={{ width: 120, height: 120 }}>
          <Animated.View pointerEvents="none" style={[st.ring, ringSt]} />
          <Animated.View entering={ZoomIn.duration(900).delay(150).easing(EASE)} style={[StyleSheet.absoluteFill, logoSt]}>
            <Pressable onPress={tap} accessibilityRole="button" accessibilityLabel="KokilaMusic logo. Tap to play" style={st.logo}>
              <Image source={require('@/assets/images/icon.png')} style={{ width: '100%', height: '100%' }} contentFit="cover" />
            </Pressable>
          </Animated.View>
        </View>
        <Animated.View entering={FadeInUp.duration(700).delay(700).easing(EASE)}>
          <Text style={{ marginTop: 24, fontSize: 28, fontWeight: '700', letterSpacing: -0.5, color: C.text, textAlign: 'center' }}>KokilaMusic</Text>
        </Animated.View>
        <Animated.View entering={FadeInUp.duration(700).delay(900).easing(EASE)}>
          <Text style={{ marginTop: 4, fontSize: 15, fontWeight: '500', color: 'rgba(255,255,255,.6)', textAlign: 'center' }}>Listen without limits</Text>
        </Animated.View>
        <View style={{ height: 24, marginTop: 20, flexDirection: 'row', gap: 4, alignItems: 'center', opacity: eq ? 1 : 0 }}>
          {[10, 18, 24, 16, 8].map((h, i) => (
            <EqBar key={i} h={h} i={i} on={eq} />
          ))}
        </View>
      </View>

      <Animated.View entering={FadeIn.duration(300)} style={st.loadWrap} accessibilityRole="progressbar" accessibilityLabel="Loading your library">
        <View style={st.track}>
          <Animated.View style={[st.fill, loadSt]} />
        </View>
      </Animated.View>
    </View>
  );
}

function EqBar({ h, i, on }: { h: number; i: number; on: boolean }) {
  const v = useSharedValue(1);
  useEffect(() => {
    v.set(on ? withDelay(i * 80, withRepeat(withTiming(0.35, { duration: 300 + i * 65 }), -1, true)) : 1);
  }, [on, i, v]);
  const sty = useAnimatedStyle(() => ({ transform: [{ scaleY: v.value }] }));
  return <Animated.View style={[{ width: 4, height: h, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.85)' }, sty]} />;
}

const st = StyleSheet.create({
  glow: { position: 'absolute', left: 0, right: 0, top: 70, height: 520, alignItems: 'center', justifyContent: 'center' },
  glowRing: { position: 'absolute', borderRadius: 999 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 40 },
  ring: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 27, borderWidth: 1.5, borderColor: 'rgba(255,255,255,.5)' },
  logo: { flex: 1, borderRadius: 27, overflow: 'hidden', boxShadow: '0 18px 40px rgba(0,0,0,.55)' },
  loadWrap: { position: 'absolute', left: 130, right: 130, bottom: 110 },
  track: { height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.12)', overflow: 'hidden' },
  fill: { height: 3, borderRadius: 2, backgroundColor: '#fff' },
});
