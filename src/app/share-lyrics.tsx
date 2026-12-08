import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Share, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Button, IconButton, Loading } from '@/components/ui';
import { C } from '@/constants/theme';
import { useLoad } from '@/lib/hooks';
import { getLyrics } from '@/lib/lyrics';
import { usePlayer } from '@/lib/player';
import { artistNames } from '@/lib/types';

import { tr } from '@/lib/i18n';
const LOOKS = {
  Artwork: { fg: '#fff', colors: ['rgba(0,0,0,.25)', 'rgba(0,0,0,.6)'] as [string, string] },
  Light: { fg: '#111', colors: ['#f4f1ee', '#e9e4df'] as [string, string] },
  Dark: { fg: '#fff', colors: ['#1a1a22', '#0b0b0f'] as [string, string] },
  Rose: { fg: '#fff', colors: ['#ff5c7a', '#b8336a'] as [string, string] },
};
type Look = keyof typeof LOOKS;

/** ShareLyrics.dc.html: pick up to four lines and a background, then share. */
export default function ShareLyrics() {
  const insets = useSafeAreaInsets();
  const cur = usePlayer((s) => s.current);
  const { data, loading } = useLoad(() => (cur ? getLyrics(cur) : Promise.resolve(null)), [cur?.id]);
  const lines = (data?.lines ?? []).map((l) => l.text).filter((t) => t.trim());
  const [pick, setPick] = useState<number[]>([]);
  const [look, setLook] = useState<Look>('Artwork');
  const chosen = (pick.length ? pick : [0, 1]).filter((i) => i < lines.length).sort((a, b) => a - b);
  const L = LOOKS[look];

  const toggle = (i: number) => setPick((p) => (p.includes(i) ? p.filter((x) => x !== i) : p.length >= 4 ? p : [...p, i]));
  const share = () =>
    cur && Share.share({ message: `“${chosen.map((i) => lines[i]).join('\n')}”\n— ${cur.title}, ${artistNames(cur.artists)}\nhttps://music.youtube.com/watch?v=${cur.id}` });

  return (
    <View style={{ flex: 1, backgroundColor: C.ink, paddingTop: insets.top + 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
        <IconButton name="xmark" label={tr('Close')} onPress={() => router.back()} />
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20, fontWeight: '800', flex: 1 }}>{tr('Share lyrics')}</Text>
      </View>
      {!cur || loading ? (
        <Loading />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 40, gap: 18 }}>
          <View style={{ borderRadius: 26, overflow: 'hidden', aspectRatio: 0.9 }}>
            {look === 'Artwork' ? <Image source={{ uri: cur.thumb }} blurRadius={30} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} contentFit="cover" /> : null}
            <LinearGradient colors={L.colors} style={{ flex: 1, padding: 22, justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                <Image source={{ uri: cur.thumb }} style={{ width: 48, height: 48, borderRadius: 8 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: L.fg, fontSize: 16, fontWeight: '800' }} numberOfLines={1}>{cur.title}</Text>
                  <Text style={{ color: L.fg, opacity: 0.75, fontSize: 14 }} numberOfLines={1}>{artistNames(cur.artists)}</Text>
                </View>
              </View>
              <View style={{ gap: 6 }}>
                {chosen.map((i) => <Text key={i} style={{ color: L.fg, fontSize: 24, fontWeight: '800', lineHeight: 30 }}>{lines[i]}</Text>)}
              </View>
              <Text style={{ color: L.fg, opacity: 0.7, fontSize: 13, fontWeight: '700' }}>KokilaMusic</Text>
            </LinearGradient>
          </View>

          <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', letterSpacing: 0.8 }}>{tr('BACKGROUND')}</Text>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            {(Object.keys(LOOKS) as Look[]).map((k) => (
              <Pressable key={k} onPress={() => setLook(k)} accessibilityRole="radio" accessibilityState={{ checked: look === k }} style={{ alignItems: 'center', gap: 6 }}>
                <LinearGradient colors={LOOKS[k].colors} style={{ width: 52, height: 52, borderRadius: 16, borderWidth: look === k ? 3 : 1, borderColor: look === k ? C.rose : 'rgba(255,255,255,.25)' }} />
                <Text style={{ color: look === k ? C.text : C.text2, fontSize: 12 }}>{k}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', letterSpacing: 0.8 }}>{tr('LINES · UP TO 4')}</Text>
          {lines.map((l, i) => (
            <Pressable key={i} onPress={() => toggle(i)} accessibilityRole="checkbox" accessibilityState={{ checked: pick.includes(i) }}>
              <Text style={{ color: pick.includes(i) ? C.rose : C.text, fontSize: 17, fontWeight: pick.includes(i) ? '800' : '500' }}>{l}</Text>
            </Pressable>
          ))}
          <Button label={tr('Share')} icon="square.and.arrow.up" onPress={share} disabled={!lines.length} />
        </ScrollView>
      )}
    </View>
  );
}
