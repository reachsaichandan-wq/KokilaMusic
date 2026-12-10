import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Modal, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Reanimated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useVideo } from '@/lib/video';
import { TabList, TabSlot, TabTrigger, Tabs, useTabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';

import { C } from '@/constants/theme';
import { useDownloads } from '@/lib/downloads';
import { tr } from '@/lib/i18n';
import { next, togglePlay, usePlayer } from '@/lib/player';
import { Haptics, openPage, pinTabBar, retapTab, tabBarHidden, useCurrentTab, useTabBarHidden, type TabName } from '@/lib/tab-chrome';
import { artistNames } from '@/lib/types';

import { Text } from './text';
import { Art, BlurContent, BlurScope, Glass, Icon } from './ui';

/** A long-press shortcut: a browse page (opened in `tab`'s stack) or a screen over the tabs. */
type Shortcut = { label: string; page: string; tab?: TabName };
const go = (s: Shortcut) => (s.tab ? openPage(s.page, s.tab) : router.push(s.page as never));

/**
 * The design's floating glass tab bar (TabBar.dc.html), used where native
 * Liquid Glass tabs are unavailable (Android): mini player pill on top,
 * a 3-tab pill and a round search button below, over a dark fade.
 *
 * It slides away while a tab screen scrolls down (the mini player drops into its place) and comes
 * back on the way up; tapping the selected tab scrolls to the top; holding a tab opens shortcuts.
 */
export function GlassTabs() {
  return (
    <BlurScope>
      <Tabs style={{ flex: 1, backgroundColor: C.ink }}>
        <BlurContent>
          <TabSlot />
        </BlurContent>
        <TabList style={{ display: 'none' }}>
          <TabTrigger name="(home)" href="/" />
          <TabTrigger name="(mixes)" href="/mixes" />
          <TabTrigger name="(library)" href="/library" />
          <TabTrigger name="(search)" href="/search" />
        </TabList>
        <Bar />
      </Tabs>
    </BlurScope>
  );
}

const NAV_H = 64;
const GAP = 10;

function Bar() {
  const insets = useSafeAreaInsets();
  // Android back on the first screen of Mixes, Library or Search goes to Home (keeping whatever Home
  // had open); on Home it leaves the app as usual. Deeper in a tab, back goes up that tab's stack.
  const at = useCurrentTab();
  const tab = at?.root ? at.tab : null;
  const { switchTab } = useTabTrigger({ name: '(home)' });
  useEffect(() => {
    if (!tab || tab === 'index') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      switchTab('(home)', {});
      return true;
    });
    return () => sub.remove();
  }, [tab, switchTab]);

  const cur = usePlayer((s) => s.current);
  const video = useVideo((s) => !!s.id);
  const hidden = useTabBarHidden((s) => s.hidden);
  const unseen = useDownloads((s) => s.unseen);
  // The video mini player is drawn by VideoOverlay at a fixed spot, so the bar stays put under it.
  useEffect(() => pinTabBar(video), [video]);
  // The whole bar moves down by the pill's height, so the mini player lands where the pill was.
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: tabBarHidden.value * (NAV_H + GAP) }] }));
  const fade = useAnimatedStyle(() => ({ opacity: 1 - tabBarHidden.value }));
  return (
    <Reanimated.View pointerEvents="box-none" style={[st.wrap, { paddingBottom: Math.max(18, insets.bottom + 6) }, slide]}>
      <LinearGradient pointerEvents="none" colors={['rgba(6,6,10,0)', 'rgba(6,6,10,.78)', 'rgba(6,6,10,.94)']} locations={[0, 0.38, 1]} style={StyleSheet.absoluteFill} />
      {/* An open video docks its own mini player in this slot. */}
      {video ? <View style={{ height: 58 }} /> : cur ? <Mini /> : null}
      <Reanimated.View pointerEvents={hidden ? 'none' : 'box-none'} importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'} style={[{ flexDirection: 'row', gap: GAP, alignItems: 'center' }, fade]}>
        <Glass float style={st.nav}>
          <TabTrigger name="(home)" asChild><TabButton tab="index" icon="house.fill" label={tr('Home')} /></TabTrigger>
          <TabTrigger name="(mixes)" asChild>
            <TabButton tab="mixes" icon="music.note" label={tr('Mixes')} shortcuts={[{ label: tr('Build a radio'), page: '/radio' }, { label: tr('Moods & genres'), page: '/explore', tab: 'mixes' }]} />
          </TabTrigger>
          <TabTrigger name="(library)" asChild>
            <TabButton tab="library" icon="books.vertical.fill" label={tr('Library')} badge={unseen > 0} shortcuts={[{ label: tr('Downloads'), page: '/downloads', tab: 'library' }, { label: tr('History'), page: '/history', tab: 'library' }]} />
          </TabTrigger>
        </Glass>
        <TabTrigger name="(search)" asChild>
          <SearchButton shortcuts={[{ label: tr('Charts'), page: '/charts', tab: 'search' }, { label: tr('Moods & genres'), page: '/explore', tab: 'search' }]} />
        </TabTrigger>
      </Reanimated.View>
    </Reanimated.View>
  );
}

/** Tab press: switch tabs, or scroll to the top when the tab is already selected. Pops the icon. */
function useTabPress(tab: string, isFocused: boolean | undefined, onPress: TabTriggerSlotProps['onPress']) {
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const press = (e: GestureResponderEvent) => {
    if (isFocused) retapTab(tab);
    else onPress?.(e);
    if (!reduce) scale.set(withSequence(withTiming(0.86, { duration: 90 }), withSpring(1, { duration: 220, dampingRatio: 0.7 })));
  };
  return { press, pop };
}

/** Long press opens the shortcut menu (instead of switching tabs); also offered as accessibility actions. */
function useShortcuts(shortcuts: Shortcut[] | undefined) {
  const [open, setOpen] = useState(false);
  const props = shortcuts?.length
    ? {
        onLongPress: () => {
          Haptics?.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
          setOpen(true);
        },
        accessibilityActions: shortcuts.map((s) => ({ name: s.label, label: s.label })),
        onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
          const s = shortcuts.find((x) => x.label === e.nativeEvent.actionName);
          if (s) go(s);
        },
      }
    : {};
  const menu = open && shortcuts ? <ShortcutMenu items={shortcuts} onClose={() => setOpen(false)} /> : null;
  return { props, menu };
}

function TabButton({ tab, icon, label, badge, shortcuts, isFocused, onPress, onLongPress: _ignored, ...rest }: TabTriggerSlotProps & { tab: string; icon: string; label: string; badge?: boolean; shortcuts?: Shortcut[] }) {
  const color = isFocused ? C.rose : 'rgba(255,255,255,.78)';
  const { press, pop } = useTabPress(tab, isFocused, onPress);
  const { props, menu } = useShortcuts(shortcuts);
  return (
    <>
      <Pressable
        {...(rest as object)}
        {...props}
        onPress={press}
        accessibilityRole="tab"
        accessibilityState={{ selected: !!isFocused }}
        accessibilityLabel={badge ? tr('{label}, new downloads', { label }) : label}
        style={[st.tab, isFocused && { backgroundColor: 'rgba(255,255,255,.12)' }]}>
        <Reanimated.View style={pop}>
          <Icon name={icon} size={22} color={color} />
          {badge ? <View style={st.dot} /> : null}
        </Reanimated.View>
        <Text style={{ fontSize: 11, fontWeight: '600', color }} numberOfLines={1}>{label}</Text>
      </Pressable>
      {menu}
    </>
  );
}

function SearchButton({ isFocused, onPress, onLongPress: _ignored, shortcuts, ...rest }: TabTriggerSlotProps & { shortcuts?: Shortcut[] }) {
  const { press, pop } = useTabPress('search', isFocused, onPress);
  const { props, menu } = useShortcuts(shortcuts);
  return (
    <>
      <Pressable {...(rest as object)} {...props} onPress={press} accessibilityRole="tab" accessibilityLabel={tr('Search')} accessibilityState={{ selected: !!isFocused }}>
        <Glass float style={st.search}>
          <Reanimated.View style={pop}>
            <Icon name="magnifyingglass" size={24} color={isFocused ? C.rose : C.text} />
          </Reanimated.View>
        </Glass>
      </Pressable>
      {menu}
    </>
  );
}

/** Small glass card above the tab bar; closes on a tap outside or Android back. */
function ShortcutMenu({ items, onClose }: { items: Shortcut[]; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,.35)' }]} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('Close')} />
      <View pointerEvents="box-none" style={[st.menuWrap, { bottom: Math.max(18, insets.bottom + 6) + NAV_H + 12 }]}>
        <Glass float style={st.menu}>
          {items.map((it, i) => (
            <Pressable
              key={it.label}
              onPress={() => {
                onClose();
                go(it);
              }}
              accessibilityRole="menuitem"
              style={({ pressed }) => [st.menuRow, i > 0 && st.menuSep, pressed && { backgroundColor: 'rgba(255,255,255,.08)' }]}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{it.label}</Text>
            </Pressable>
          ))}
        </Glass>
      </View>
    </Modal>
  );
}

/** The tab bar's mini player; the full player also draws it while being dragged down into it. */
export function Mini() {
  const cur = usePlayer((s) => s.current)!;
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const pos = usePlayer((s) => s.position);
  const dur = usePlayer((s) => s.duration);
  return (
    <Pressable onPress={() => router.push('/player')} accessibilityRole="button" accessibilityLabel={tr('Open Now Playing: {title} by {artistNames}', { title: cur.title, artistNames: artistNames(cur.artists) })}>
      <Glass float style={st.mini}>
        <Art uri={cur.thumb} size={44} round />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{cur.title}</Text>
          <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,.66)', fontSize: 13 }}>{artistNames(cur.artists)}</Text>
        </View>
        <Pressable onPress={togglePlay} hitSlop={6} style={st.miniBtn} accessibilityLabel={playing ? tr('Pause') : tr('Play')}>
          <Icon name={buffering ? 'hourglass' : playing ? 'pause.fill' : 'play.fill'} size={24} />
        </Pressable>
        <Pressable onPress={next} hitSlop={6} style={st.miniBtn} accessibilityLabel={tr('Next')}>
          <Icon name="forward.fill" size={24} />
        </Pressable>
        {dur > 0 ? <View pointerEvents="none" style={[st.prog, { width: `${Math.min(100, (pos / dur) * 100)}%` }]} /> : null}
      </Glass>
    </Pressable>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12, paddingTop: 40, gap: 10 },
  nav: { flex: 1, height: NAV_H, borderRadius: 32, flexDirection: 'row', alignItems: 'center', padding: 4, gap: 2 },
  tab: { flex: 1, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', gap: 2 },
  search: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  mini: { height: 58, borderRadius: 29, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 7, paddingRight: 6 },
  miniBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  prog: { position: 'absolute', left: 0, bottom: 0, height: 2, backgroundColor: C.rose },
  dot: { position: 'absolute', top: -2, right: -6, width: 9, height: 9, borderRadius: 5, backgroundColor: C.rose, borderWidth: 1.5, borderColor: C.ink },
  menuWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  menu: { minWidth: 220, borderRadius: 22, overflow: 'hidden', paddingVertical: 4 },
  menuRow: { paddingHorizontal: 20, paddingVertical: 14 },
  menuSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,.12)' },
});
