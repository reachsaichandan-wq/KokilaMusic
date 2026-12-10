import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useContext, type ReactNode } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Text, TextInput } from '@/components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C } from '@/constants/theme';

import { FloatingMini } from './media';
import { PosterFade } from './player-poster';
import { Art, BlurContent, BlurScope, Floating, Glass, Icon, IconButton } from './ui';

import { tr } from '@/lib/i18n';
import { InTabContext } from '@/lib/tab-chrome';

/** Room under the last row: the mini player, plus the tab bar inside a tab. */
function useBottomRoom() {
  const insets = useSafeAreaInsets();
  return (useContext(InTabContext) ? 170 : 150) + insets.bottom;
}
/** Shared frame for pushed pages: blurred art backdrop, back button, floating mini player. */
export function DetailScreen({ children, thumb, right }: { children: ReactNode; thumb?: string; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const bottomRoom = useBottomRoom();
  return (
    <BlurScope>
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <BlurContent>
      <ScrollView contentContainerStyle={{ paddingBottom: bottomRoom }}>
        {thumb ? (
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 520 }}>
            <Image source={{ uri: thumb }} blurRadius={50} style={{ width: '100%', height: '100%', opacity: 0.6 }} contentFit="cover" />
            <LinearGradient colors={['rgba(6,6,10,.1)', C.ink]} style={{ position: 'absolute', inset: 0 } as any} />
          </View>
        ) : null}
        <View style={{ height: insets.top + 56 }} />
        {children}
      </ScrollView>
      </BlurContent>
      <Floating>
        <View style={{ position: 'absolute', top: insets.top + 4, left: 16, right: 16, flexDirection: 'row', gap: 8 }}>
          <IconButton name="chevron.left" label={tr('Back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <View style={{ flex: 1 }} />
          {right}
        </View>
        <FloatingMini />
      </Floating>
    </View>
    </BlurScope>
  );
}

export function Hero({ thumb, title, subtitle, meta, round }: { thumb?: string; title: string; subtitle?: string; meta?: string; round?: boolean }) {
  const { width } = useWindowDimensions();
  const size = Math.min(width * 0.62, 260);
  return (
    <View style={{ alignItems: 'center', paddingHorizontal: 24 }}>
      <Art uri={thumb} size={size} radius={18} round={round} />
      <Text style={{ color: C.text, fontSize: 26, fontWeight: '800', textAlign: 'center', marginTop: 18 }} numberOfLines={2}>{title}</Text>
      {subtitle ? <Text style={{ color: C.text2, fontSize: 15, textAlign: 'center', marginTop: 4 }} numberOfLines={2}>{subtitle}</Text> : null}
      {meta ? <Text style={{ color: C.text3, fontSize: 13, textAlign: 'center', marginTop: 4 }} numberOfLines={1}>{meta}</Text> : null}
    </View>
  );
}

export function Description({ text }: { text?: string }) {
  if (!text) return null;
  return <Text style={{ color: C.text2, fontSize: 14, lineHeight: 20, paddingHorizontal: 16, marginTop: 16 }} numberOfLines={5}>{text}</Text>;
}

/**
 * Poster page (playlist, album, artist): the artwork fills the top edge to edge and melts into a
 * blurred, darkened copy of itself that tints the page. Back button and a glass action capsule float
 * on top; the mini player floats at the bottom.
 */
export function PosterDetail({ thumb, hero: heroProp, overlap = 0, actions, children }: { thumb?: string; hero?: number; overlap?: number; actions?: ReactNode; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const bottomRoom = useBottomRoom();
  const { width, height } = useWindowDimensions();
  const hero = heroProp ?? width;
  const bgH = hero + height * 0.7;
  const fade = Math.round(hero * 0.4);
  const big = posterUrl(thumb);
  return (
    <BlurScope>
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <BlurContent>
      <ScrollView contentContainerStyle={{ paddingBottom: bottomRoom }}>
        {thumb ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width, height: bgH, overflow: 'hidden' }}>
            <Image source={{ uri: thumb }} blurRadius={45} cachePolicy="memory-disk" style={{ position: 'absolute', left: 0, top: 0, width, height: bgH }} contentFit="cover" />
            <View style={{ position: 'absolute', left: 0, top: 0, width, height: bgH, backgroundColor: 'rgba(0,0,0,.45)' }} />
            <Image source={{ uri: big }} placeholder={{ uri: thumb }} style={{ position: 'absolute', left: 0, top: 0, width, height: hero }} contentFit="cover" transition={250} />
            <PosterFade uri={thumb} top={hero - fade} fade={fade} width={width} height={bgH} dim={0.45} />
            <LinearGradient colors={['rgba(0,0,0,.35)', 'rgba(0,0,0,0)']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: insets.top + 80 }} />
            <LinearGradient colors={['rgba(6,6,10,0)', C.ink]} style={{ position: 'absolute', left: 0, right: 0, top: bgH - 280, height: 280 }} />
          </View>
        ) : null}
        <View style={{ height: thumb ? hero - overlap : insets.top + 56 }} />
        {children}
      </ScrollView>
      </BlurContent>
      <Floating>
        <View style={{ position: 'absolute', top: insets.top + 4, left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <IconButton name="chevron.left" label={tr('Back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <View style={{ flex: 1 }} />
          {actions ? <Glass style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 24, height: 48, paddingHorizontal: 4 }}>{actions}</Glass> : null}
        </View>
        <FloatingMini />
      </Floating>
    </View>
    </BlurScope>
  );
}

/** Asks Google's image CDN for a big square (artwork) or the largest artist banner. */
const posterUrl = (u?: string) => (!u ? u : /=w\d+-h\d+/.test(u) ? u.replace(/=w\d+-h\d+[^&?]*/, '=w1200-h1200-l90-rj') : u);

/** Centered title block under the poster. */
export function PosterTitle({ title, subtitle, meta }: { title: string; subtitle?: string; meta?: string }) {
  return (
    <View style={{ alignItems: 'center', paddingHorizontal: 24 }}>
      <Text accessibilityRole="header" style={{ color: C.text, fontSize: 30, fontWeight: '900', letterSpacing: -0.6, textAlign: 'center' }} numberOfLines={2}>{title}</Text>
      {subtitle ? <Text style={{ color: C.text, fontSize: 15, fontWeight: '700', textAlign: 'center', marginTop: 6 }} numberOfLines={1}>{subtitle}</Text> : null}
      {meta ? <Text style={{ color: C.text2, fontSize: 14, textAlign: 'center', marginTop: 3 }} numberOfLines={1}>{meta}</Text> : null}
    </View>
  );
}

/** Shuffle · white Play pill · download, centered. */
export function PosterPlayRow({ onPlay, onShuffle, onDownload, disabled }: { onPlay: () => void; onShuffle: () => void; onDownload?: () => void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, marginTop: 18 }}>
      <IconButton name="shuffle" label={tr('Shuffle')} onPress={disabled ? undefined : onShuffle} />
      <Pressable onPress={disabled ? undefined : onPlay} accessibilityRole="button" accessibilityLabel={tr('Play')} accessibilityState={{ disabled }} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 50, paddingHorizontal: 34, borderRadius: 25, backgroundColor: '#fff', opacity: disabled ? 0.5 : 1 }, pressed && { transform: [{ scale: 0.95 }] }]}>
        <Icon name="play.fill" size={18} color="#111" />
        <Text style={{ color: '#111', fontSize: 16, fontWeight: '800' }}>{tr('Play')}</Text>
      </Pressable>
      {onDownload ? <IconButton name="arrow.down.circle" label={tr('Download all')} onPress={onDownload} /> : <View style={{ width: 44 }} />}
    </View>
  );
}

/** Search field that filters a track list, shown when the capsule's search is on. */
export function TrackFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ marginHorizontal: 16, marginTop: 14, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,.1)', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 }}>
      <Icon name="magnifyingglass" size={16} color={C.text2} />
      <TextInput autoFocus value={value} onChangeText={onChange} placeholder={tr('Find in list')} placeholderTextColor={C.text3} style={{ flex: 1, color: C.text, fontSize: 15 }} accessibilityLabel={tr('Find in list')} returnKeyType="search" />
    </View>
  );
}

export const matches = (q: string, t: { title: string; artists: { name: string }[] }) => {
  const s = q.trim().toLowerCase();
  return !s || t.title.toLowerCase().includes(s) || t.artists.some((a) => a.name.toLowerCase().includes(s));
};
