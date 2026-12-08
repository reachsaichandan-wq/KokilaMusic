import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HEAD_L, HEAD_R, hasSvg, NOTE_BODY } from './splash-note-shape';

import { tr } from '@/lib/i18n';
type SvgLib = typeof import('react-native-svg');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when the native module exists
const Svg: SvgLib | null = hasSvg ? (require('react-native-svg') as SvgLib) : null;

/**
 * Animated launch splash, drawn from plain views (no image). The rose screen shows the white note
 * exactly where the native splash put it; the note "taps to the beat" (rocks, each head pops in turn),
 * then the whole rose screen collapses into a circle that flies to the avatar in the Home header and
 * fades there, revealing the app.
 *
 * The note is fitted to the app icon's note (splash-note-shape.ts, drawn with SVG) in a 120×120 box;
 * assets/images/splash-note.png is rendered from the same model so the native splash and this view
 * line up. Builds without react-native-svg draw the older approximation from plain views.
 */
export const NOTE = 120;
/** Deep crimson, same as the native splash backgroundColor in app.json. */
export const SPLASH_BG = '#B0103A';
const PARTS = {
  beam: { cx: 69, cy: 28, w: 56, h: 17, rot: -14, r: 5 },
  stemL: { cx: 45.5, cy: 60, w: 9, h: 52, rot: 0, r: 3 },
  stemR: { cx: 92.5, cy: 48.5, w: 9, h: 53, rot: 0, r: 3 },
  headL: { cx: 33, cy: 88, w: 31, h: 24, rot: -22, r: 99 },
  headR: { cx: 80, cy: 77, w: 31, h: 24, rot: -22, r: 99 },
} as const;
type Part = (typeof PARTS)[keyof typeof PARTS];

const HOLD = 420; // first look at the logo
const BEAT = 760; // rock + pops
const EXIT = 640; // collapse into the avatar
const FADE = 180;
const inOut = Easing.bezier(0.65, 0, 0.35, 1);

export function LaunchSplash({ ready }: { ready: boolean }) {
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [beatDone, setBeatDone] = useState(false);
  const [gone, setGone] = useState(false);

  const rock = useSharedValue(0); // degrees
  const squash = useSharedValue(1);
  const popL = useSharedValue(1);
  const popR = useSharedValue(1);
  const exit = useSharedValue(0); // 0 full screen → 1 at the avatar
  const fade = useSharedValue(1);

  useEffect(() => {
    const e = Easing.out(Easing.quad);
    rock.set(withDelay(HOLD, withSequence(withTiming(-10, { duration: 170, easing: e }), withTiming(8, { duration: 230, easing: inOut }), withTiming(0, { duration: 260, easing: inOut }))));
    squash.set(withDelay(HOLD, withSequence(withTiming(0.9, { duration: 110, easing: e }), withTiming(1.06, { duration: 180, easing: e }), withTiming(1, { duration: 220, easing: inOut }))));
    popL.set(withDelay(HOLD + 60, withSequence(withTiming(1.22, { duration: 150, easing: e }), withTiming(1, { duration: 200, easing: inOut }))));
    popR.set(withDelay(HOLD + 260, withSequence(withTiming(1.22, { duration: 150, easing: e }), withTiming(1, { duration: 200, easing: inOut }))));
    const t = setTimeout(() => setBeatDone(true), HOLD + BEAT);
    return () => clearTimeout(t);
  }, [rock, squash, popL, popR]);

  useEffect(() => {
    if (!ready || !beatDone) return;
    exit.set(withTiming(1, { duration: EXIT, easing: inOut }));
    fade.set(withDelay(EXIT - 40, withTiming(0, { duration: FADE })));
    const t = setTimeout(() => setGone(true), EXIT + FADE);
    return () => clearTimeout(t);
  }, [ready, beatDone, exit, fade]);

  // The circle starts big enough to cover the screen from its centre and ends on the 40 pt avatar.
  const D = Math.hypot(W, H) + 4;
  const from = { x: W / 2, y: H / 2 };
  const to = { x: 16 + 20, y: insets.top + 6 + 23 };
  const END = 40;

  const circleSt = useAnimatedStyle(() => {
    const p = exit.value;
    const s = 1 + (END / D - 1) * p;
    return {
      opacity: fade.value,
      transform: [{ translateX: from.x + (to.x - from.x) * p - D / 2 }, { translateY: from.y + (to.y - from.y) * p - D / 2 }, { scale: s }],
    };
  });
  // The note shrinks more slowly than the circle at first, as if it is being carried along.
  const carrySt = useAnimatedStyle(() => {
    const p = exit.value;
    return {
      opacity: fade.value,
      transform: [{ translateX: from.x + (to.x - from.x) * p - NOTE / 2 }, { translateY: from.y + (to.y - from.y) * p - NOTE / 2 }, { scale: 1 + (0.2 - 1) * Math.pow(p, 0.8) }],
    };
  });
  // The beat: rocks and squashes about a point near its base.
  const beatSt = useAnimatedStyle(() => ({ transform: [{ rotate: `${rock.value}deg` }, { scaleY: squash.value }, { scaleX: 2 - squash.value }] }));

  if (gone) return null;
  return (
    <View
      pointerEvents={ready && beatDone ? 'none' : 'auto'}
      onLayout={() => SplashScreen.hideAsync().catch(() => {})}
      style={[StyleSheet.absoluteFill, { zIndex: 2000 }]}
      accessible
      accessibilityLabel={tr('KokilaMusic is starting')}
    >
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: D, height: D, borderRadius: D / 2, backgroundColor: SPLASH_BG }, circleSt]} />
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: NOTE, height: NOTE }, carrySt]}>
        <Animated.View style={[{ width: NOTE, height: NOTE, transformOrigin: '50% 85%' }, beatSt]}>
          {Svg ? (
            <>
              <Svg.default width={NOTE} height={NOTE} style={StyleSheet.absoluteFill}>
                <Svg.Path d={NOTE_BODY} fill="#fff" />
              </Svg.default>
              <Head h={HEAD_L} pop={popL} lib={Svg} />
              <Head h={HEAD_R} pop={popR} lib={Svg} />
            </>
          ) : (
            <>
              <Shape p={PARTS.beam} />
              <Shape p={PARTS.stemL} />
              <Shape p={PARTS.stemR} />
              <Shape p={PARTS.headL} pop={popL} />
              <Shape p={PARTS.headR} pop={popR} />
            </>
          )}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

function Shape({ p, pop }: { p: Part; pop?: SharedValue<number> }) {
  const st = useAnimatedStyle(() => ({ transform: [{ rotate: `${p.rot}deg` }, { scale: pop ? pop.value : 1 }] }));
  return (
    <Animated.View
      style={[
        { position: 'absolute', left: p.cx - p.w / 2, top: p.cy - p.h / 2, width: p.w, height: p.h, borderRadius: Math.min(p.r, p.w / 2, p.h / 2), backgroundColor: '#fff' },
        st,
      ]}
    />
  );
}

/** One note head, popping about its own centre. */
function Head({ h, pop, lib }: { h: typeof HEAD_L; pop: SharedValue<number>; lib: SvgLib }) {
  const st = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: `${(h.cx / NOTE) * 100}% ${(h.cy / NOTE) * 100}%` }, st]}>
      <lib.default width={NOTE} height={NOTE}>
        <lib.Ellipse cx={h.cx} cy={h.cy} rx={h.rx} ry={h.ry} rotation={h.rot} origin={`${h.cx}, ${h.cy}`} fill="#fff" />
      </lib.default>
    </Animated.View>
  );
}
