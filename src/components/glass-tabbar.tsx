import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';

import { useVideo } from '@/lib/video';
import { TabList, TabSlot, TabTrigger, Tabs, type TabTriggerSlotProps } from 'expo-router/ui';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C } from '@/constants/theme';
import { next, togglePlay, usePlayer } from '@/lib/player';
import { artistNames } from '@/lib/types';

import { Text } from './text';
import { Art, BlurContent, BlurScope, Glass, Icon } from './ui';

import { tr } from '@/lib/i18n';
/**
 * The design's floating glass tab bar (TabBar.dc.html), used where native
 * Liquid Glass tabs are unavailable (Android): mini player pill on top,
 * a 3-tab pill and a round search button below, over a dark fade.
 */
export function GlassTabs() {
  return (
    <BlurScope>
      <Tabs style={{ flex: 1, backgroundColor: C.ink }}>
        <BlurContent>
          <TabSlot />
        </BlurContent>
        <TabList style={{ display: 'none' }}>
          <TabTrigger name="index" href="/" />
          <TabTrigger name="mixes" href="/mixes" />
          <TabTrigger name="library" href="/library" />
          <TabTrigger name="search" href="/search" />
        </TabList>
        <Bar />
      </Tabs>
    </BlurScope>
  );
}

function Bar() {
  const insets = useSafeAreaInsets();
  const cur = usePlayer((s) => s.current);
  const video = useVideo((s) => !!s.id);
  return (
    <View pointerEvents="box-none" style={[st.wrap, { paddingBottom: Math.max(18, insets.bottom + 6) }]}>
      <LinearGradient pointerEvents="none" colors={['rgba(6,6,10,0)', 'rgba(6,6,10,.78)', 'rgba(6,6,10,.94)']} locations={[0, 0.38, 1]} style={StyleSheet.absoluteFill} />
      {/* An open video docks its own mini player in this slot. */}
      {video ? <View style={{ height: 58 }} /> : cur ? <Mini /> : null}
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <Glass float style={st.nav}>
          <TabTrigger name="index" asChild><TabButton icon="house.fill" label={tr('Home')} /></TabTrigger>
          <TabTrigger name="mixes" asChild><TabButton icon="music.note" label={tr('Mixes')} /></TabTrigger>
          <TabTrigger name="library" asChild><TabButton icon="books.vertical.fill" label={tr('Library')} /></TabTrigger>
        </Glass>
        <TabTrigger name="search" asChild><SearchButton /></TabTrigger>
      </View>
    </View>
  );
}

function TabButton({ icon, label, isFocused, ...rest }: TabTriggerSlotProps & { icon: string; label: string }) {
  const color = isFocused ? C.rose : 'rgba(255,255,255,.78)';
  return (
    <Pressable {...(rest as object)} accessibilityRole="tab" accessibilityState={{ selected: !!isFocused }} accessibilityLabel={label} style={[st.tab, isFocused && { backgroundColor: 'rgba(255,255,255,.12)' }]}>
      <Icon name={icon} size={22} color={color} />
      <Text style={{ fontSize: 11, fontWeight: '600', color }}>{label}</Text>
    </Pressable>
  );
}

function SearchButton({ isFocused, ...rest }: TabTriggerSlotProps) {
  return (
    <Pressable {...(rest as object)} accessibilityRole="tab" accessibilityLabel={tr('Search')} accessibilityState={{ selected: !!isFocused }}>
      <Glass float style={st.search}>
        <Icon name="magnifyingglass" size={24} color={isFocused ? C.rose : C.text} />
      </Glass>
    </Pressable>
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
  nav: { flex: 1, height: 64, borderRadius: 32, flexDirection: 'row', alignItems: 'center', padding: 4, gap: 2 },
  tab: { flex: 1, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', gap: 2 },
  search: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  mini: { height: 58, borderRadius: 29, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 7, paddingRight: 6 },
  miniBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  prog: { position: 'absolute', left: 0, bottom: 0, height: 2, backgroundColor: C.rose },
});
