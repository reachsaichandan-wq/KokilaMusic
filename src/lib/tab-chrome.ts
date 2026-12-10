import { requireOptionalNativeModule } from 'expo';
import { useSegments } from 'expo-router';
import { useEffect, useRef, type RefObject } from 'react';
import { AccessibilityInfo, Platform, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { makeMutable, withTiming } from 'react-native-reanimated';
import { create } from 'zustand';

// Haptics only when the installed build has the native module (a missing one would throw on import).
type HapticsApi = typeof import('expo-haptics');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when the native module exists
export const Haptics: HapticsApi | undefined = requireOptionalNativeModule('ExpoHaptics') ? (require('expo-haptics') as HapticsApi) : undefined;

// Behaviour shared by the tab bar and the tab screens: the Android floating bar hiding while you
// scroll down, tapping the current tab to scroll back to the top, and a light tick on tab change.
// iOS uses the system tab bar, which minimizes and scrolls to top by itself.

/** 0 = Android tab bar shown, 1 = hidden (animated). */
export const tabBarHidden = makeMutable(0);
/** The same as a plain flag, for things that can't read the animated value (touch handling). */
export const useTabBarHidden = create<{ hidden: boolean }>(() => ({ hidden: false }));

let reduceMotion = false;
let screenReader = false;
let pinned = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => (reduceMotion = v)).catch(() => {});
AccessibilityInfo.isScreenReaderEnabled().then((v) => (screenReader = v)).catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => (reduceMotion = v));
AccessibilityInfo.addEventListener('screenReaderChanged', (v) => {
  screenReader = v;
  if (v) setTabBarHidden(false);
});

export const prefersReducedMotion = () => reduceMotion;

export function setTabBarHidden(hidden: boolean) {
  const to = hidden && !screenReader && !pinned ? 1 : 0; // never hidden from TalkBack users, or while pinned
  if (useTabBarHidden.getState().hidden === !!to) return; // already there or on its way
  useTabBarHidden.setState({ hidden: !!to });
  tabBarHidden.value = reduceMotion ? to : withTiming(to, { duration: 250 });
}

/** Keeps the bar showing while something is docked to it (the video mini player). */
export function pinTabBar(on: boolean) {
  pinned = on;
  if (on) setTabBarHidden(false);
}

let lastY = 0;
/** Scroll listener for tab screens: hides the bar on the way down, shows it on the way up. */
export function onTabScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
  if (Platform.OS === 'ios') return;
  const y = e.nativeEvent.contentOffset.y;
  const dy = y - lastY;
  lastY = y;
  if (y < 24) setTabBarHidden(false);
  else if (dy > 8) setTabBarHidden(true);
  else if (dy < -8) setTabBarHidden(false);
}

type Scrollable = { scrollTo: (o: { y: number; animated?: boolean }) => void };
const scrollers = new Map<string, () => void>();

/** Lets a second tap on the tab scroll this screen back to the top. */
export function useScrollToTopOnRetap(tab: string, ref: RefObject<Scrollable | null>) {
  useEffect(() => {
    scrollers.set(tab, () => ref.current?.scrollTo({ y: 0, animated: !reduceMotion }));
    return () => void scrollers.delete(tab);
  }, [tab, ref]);
}

/** Called when the tab that is already selected is tapped again. */
export function retapTab(tab: string) {
  scrollers.get(tab)?.();
  lastY = 0;
  setTabBarHidden(false);
}

/** The selected tab's route name ('index', 'mixes', 'library', 'search'), or null off the tabs. */
export function useCurrentTab(): string | null {
  const segments = useSegments() as string[];
  if (segments[0] !== '(tabs)') return null;
  return segments[1] ?? 'index';
}

/** Light selection tick whenever the selected tab changes; also brings the bar back. */
export function useTabHaptics() {
  const tab = useCurrentTab();
  const prev = useRef(tab);
  useEffect(() => {
    if (!tab) {
      // A page was pushed over the tabs: have the bar showing again when the user comes back.
      lastY = 0;
      setTabBarHidden(false);
      return;
    }
    if (prev.current === tab) return;
    const first = prev.current == null;
    prev.current = tab;
    lastY = 0;
    setTabBarHidden(false);
    if (!first) Haptics?.selectionAsync().catch(() => {});
  }, [tab]);
}
