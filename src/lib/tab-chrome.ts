import { requireOptionalNativeModule } from 'expo';
import { router, useSegments, type Href } from 'expo-router';
import { createContext, useEffect, useRef, type RefObject } from 'react';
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

/** True inside a tab's stack, where the tab bar already shows the mini player. */
export const InTabContext = createContext(false);

type Scrollable = { scrollTo: (o: { y: number; animated?: boolean }) => void };
const scrollers = new Map<string, () => void>();

/** Lets a second tap on the tab scroll this screen back to the top. */
export function useScrollToTopOnRetap(tab: string, ref: RefObject<Scrollable | null>) {
  useEffect(() => {
    scrollers.set(tab, () => ref.current?.scrollTo({ y: 0, animated: !reduceMotion }));
    return () => void scrollers.delete(tab);
  }, [tab, ref]);
}

// ── where the user is ────────────────────────────────────────────────────────
// Each tab is a route group with its own stack: (home), (mixes), (library), (search).

export type TabName = 'index' | 'mixes' | 'library' | 'search';
const GROUP: Record<TabName, string> = { index: '(home)', mixes: '(mixes)', library: '(library)', search: '(search)' };
const TAB_OF: Record<string, TabName> = { '(home)': 'index', '(mixes)': 'mixes', '(library)': 'library', '(search)': 'search' };

function tabOf(segments: string[]): { tab: TabName; root: boolean } | null {
  if (segments[0] !== '(tabs)') return null;
  const tab = TAB_OF[segments[1] ?? '(home)'] ?? 'index';
  const rest = segments.slice(2);
  return { tab, root: rest.length === 0 || (rest.length === 1 && (rest[0] === tab || rest[0] === 'index')) };
}

let segmentsNow: string[] = [];
let lastTab: TabName = 'index';
/** Root layout: keeps the current route segments for code outside React (openPage). */
export function useTrackSegments() {
  const segments = useSegments() as string[];
  useEffect(() => {
    segmentsNow = segments;
    const t = tabOf(segments);
    if (t) lastTab = t.tab;
  }, [segments]);
}

/** The selected tab, and whether it shows its first screen; null when a page sits over the tabs. */
export function useCurrentTab(): { tab: TabName; root: boolean } | null {
  return tabOf(useSegments() as string[]);
}

type Page = string | { pathname: string; params?: Record<string, string | number | undefined> };

/**
 * Opens a browse page (album, artist, playlist, downloads…) in a tab's own stack: the tab given,
 * else the one in use. From a screen over the tabs (the player, a sheet) it first closes back
 * down to the tabs, so the page opens in the tab the user came from.
 */
export function openPage(page: Page, tab?: TabName) {
  const group = GROUP[tab ?? tabOf(segmentsNow)?.tab ?? lastTab];
  const target = (typeof page === 'string'
    ? `/${group}${page}`
    : { pathname: `/${group}${page.pathname}`, params: page.params }) as Href;
  if (tabOf(segmentsNow) || !router.canDismiss()) {
    router.push(target);
    return;
  }
  router.dismissAll();
  setTimeout(() => router.push(target), 0);
}

/** Called when the tab that is already selected is tapped again: back to its first screen, then to the top. */
export function retapTab(tab: string) {
  const at = tabOf(segmentsNow);
  if (at && !at.root && router.canDismiss()) router.dismissAll();
  else scrollers.get(tab)?.();
  lastY = 0;
  setTabBarHidden(false);
}

/** Light selection tick whenever the selected tab changes; also brings the bar back. */
export function useTabHaptics() {
  const at = useCurrentTab();
  const tab = at?.tab ?? null;
  const root = at?.root ?? false;
  const prev = useRef(tab);
  // Opening or closing a page inside a tab, or a screen over the tabs: the bar shows again.
  useEffect(() => {
    lastY = 0;
    setTabBarHidden(false);
  }, [tab, root]);
  useEffect(() => {
    if (!tab || prev.current === tab) return;
    const first = prev.current == null;
    prev.current = tab;
    lastY = 0;
    setTabBarHidden(false);
    if (!first) Haptics?.selectionAsync().catch(() => {});
  }, [tab]);
}
