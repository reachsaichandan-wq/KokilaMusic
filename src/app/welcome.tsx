import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { BlurContent, BlurScope, Floating, Glass, Icon } from '@/components/ui';
import { C } from '@/constants/theme';
import { useLoad } from '@/lib/hooks';
import { useSettings } from '@/lib/settings';
import { newReleases } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
// Album-art style tiles for the drifting mosaic (the design's gradient covers).
const ART: [string, string][] = [
  ['#1E3A8A', '#38BDF8'], ['#7C3AED', '#F472B6'], ['#F97316', '#FDE047'], ['#0F766E', '#5EEAD4'], ['#BE123C', '#FB7185'],
  ['#334155', '#CBD5E1'], ['#0EA5E9', '#A78BFA'], ['#166534', '#86EFAC'], ['#1F2937', '#6366F1'], ['#9333EA', '#FDBA74'],
  ['#DC2626', '#FACC15'], ['#0891B2', '#22D3EE'], ['#4C1D95', '#C084FC'], ['#EA580C', '#F43F5E'], ['#065F46', '#FBBF24'],
  ['#1D4ED8', '#F0ABFC'], ['#78350F', '#FCD34D'], ['#E11D48', '#6366F1'], ['#1E3A8A', '#38BDF8'], ['#7C3AED', '#F472B6'],
];
const OFFSETS = [0, -46, -18, -64];
const FEATS = [
  { t: 'No ads, ever', icon: 'nosign' },
  { t: 'Play offline', icon: 'arrow.down.circle' },
  { t: 'Live lyrics', icon: 'quote.bubble' },
];

const done = () => useSettings.getState().set('onboarded', true);

/** Welcome.dc.html: drifting art mosaic, headline, three highlights, sign-in or continue. */
export default function Welcome() {
  const insets = useSafeAreaInsets();
  // Real covers for the mosaic: this week's new albums (works signed out). The gradients show
  // underneath while they load, and stay if there is no connection.
  const { data: covers } = useLoad(
    () =>
      newReleases()
        .then((shelves) => [...new Set(shelves.flatMap((sh) => sh.items.map((i) => i.thumb)).filter(Boolean))].slice(0, 20))
        .catch(() => [] as string[]),
    [],
  );
  // The sign-in screen closes to Home (replace) when there is nothing behind it.
  const signIn = (paste?: boolean) => {
    done();
    router.replace(paste ? '/sign-in?mode=paste' : '/sign-in');
  };
  const skip = () => {
    done();
    router.replace('/');
  };

  return (
    <BlurScope>
      <View style={{ flex: 1, backgroundColor: C.ink }}>
        <BlurContent>
          <View pointerEvents="none" style={st.mosaic}>
            {[0, 1, 2, 3].map((k) => (
              <Column key={k} k={k} covers={covers ?? []} />
            ))}
          </View>
          <LinearGradient pointerEvents="none" colors={['rgba(6,6,10,.35)', 'rgba(6,6,10,.55)', C.ink]} locations={[0, 0.45, 1]} style={st.fade} />
        </BlurContent>

        <Floating>
          <View style={[st.body, { bottom: Math.max(34, insets.bottom + 16) }]}>
            <Animated.View entering={FadeInDown.duration(600)}>
              <Image source={require('@/assets/images/icon.png')} style={st.appIcon} />
            </Animated.View>
            <Animated.View entering={FadeInDown.duration(600).delay(80)}>
              <Text accessibilityRole="header" style={st.h1}>{tr('Your music. Without the noise.')}</Text>
            </Animated.View>
            <Animated.View entering={FadeInDown.duration(600).delay(160)}>
              <Text style={st.lead}>{tr('All of YouTube Music with no ads, free and open source.')}</Text>
            </Animated.View>
            <Animated.View entering={FadeInDown.duration(600).delay(240)} style={st.feats} accessibilityLabel={tr('Highlights')}>
              {FEATS.map((f) => (
                <Glass key={f.t} style={st.feat}>
                  <Icon name={f.icon} size={20} />
                  <Text style={{ color: C.text, fontSize: 13, fontWeight: '700', lineHeight: 16 }}>{tr(f.t)}</Text>
                </Glass>
              ))}
            </Animated.View>

            <Pressable onPress={() => signIn()} accessibilityRole="button" style={({ pressed }) => [st.primary, pressed && { opacity: 0.85 }]}>
              <Icon name="play.rectangle.fill" size={22} color={C.ink} />
              <Text style={{ color: C.ink, fontSize: 17, fontWeight: '700' }}>{tr('Continue with YouTube')}</Text>
            </Pressable>
            <Pressable onPress={skip} accessibilityRole="button" style={{ marginTop: 10 }}>
              <Glass style={st.secondary}>
                <Text style={{ color: C.text, fontSize: 17, fontWeight: '600' }}>{tr('Use without an account')}</Text>
              </Glass>
            </Pressable>
            <View style={st.foot}>
              <Pressable onPress={() => signIn(true)} accessibilityRole="button" style={st.desktop}>
                <Icon name="desktopcomputer" size={16} color="rgba(255,255,255,.75)" />
                <Text style={{ color: 'rgba(255,255,255,.75)', fontSize: 13, fontWeight: '600' }}>{tr('Sign in from desktop')}</Text>
              </Pressable>
              <Text style={{ color: 'rgba(255,255,255,.5)', fontSize: 12 }}>{tr('Terms · Privacy')}</Text>
            </View>
          </View>
        </Floating>
      </View>
    </BlurScope>
  );
}

function Column({ k, covers }: { k: number; covers: string[] }) {
  const y = useSharedValue(0);
  useEffect(() => {
    y.set(withRepeat(withTiming(1, { duration: (22 + k * 3) * 1000, easing: Easing.linear }), -1, true));
  }, [k, y]);
  const sty = useAnimatedStyle(() => ({ transform: [{ translateY: (k % 2 ? 1 : -1) * y.value * 90 }] }));
  return (
    <Animated.View style={[{ flex: 1, gap: 10, marginTop: OFFSETS[k] }, sty]}>
      {ART.slice(k * 5, k * 5 + 5).map((c, i) => {
        const uri = covers[k * 5 + i];
        return (
          <LinearGradient key={i} colors={c} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: '100%', aspectRatio: 1, borderRadius: 18, overflow: 'hidden' }}>
            {uri ? <Image source={{ uri: hiRes(uri) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={400} /> : null}
          </LinearGradient>
        );
      })}
    </Animated.View>
  );
}

const st = StyleSheet.create({
  mosaic: { position: 'absolute', left: -14, right: -14, top: -30, height: 520, flexDirection: 'row', gap: 10, overflow: 'hidden' },
  fade: { position: 'absolute', left: 0, right: 0, top: 0, height: 530 },
  body: { position: 'absolute', left: 24, right: 24 },
  appIcon: { width: 64, height: 64, borderRadius: 15 },
  h1: { marginTop: 20, fontSize: 34, lineHeight: 37, fontWeight: '800', letterSpacing: -1, color: C.text },
  lead: { marginTop: 10, fontSize: 16, lineHeight: 23, color: 'rgba(255,255,255,.68)' },
  feats: { marginTop: 22, flexDirection: 'row', gap: 8 },
  feat: { flex: 1, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 10, gap: 8 },
  primary: { marginTop: 26, height: 54, borderRadius: 27, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  secondary: { height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  foot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 },
  desktop: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
});

/** YouTube thumbnails carry their size in the URL (=w120-h120…); ask for one sharp at tile size. */
const hiRes = (u: string) => u.replace(/=w\d+-h\d+/, '=w360-h360');
