import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Button, Empty, Glass, IconButton } from '@/components/ui';
import { C } from '@/constants/theme';
import { likedSongs, mostPlayed } from '@/lib/db';
import { playQueue } from '@/lib/player';
import type { Track } from '@/lib/types';
import { upNext } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
type Seed = { key: string; label: string; track: Track };

/** Radio.dc.html: pick artists and songs you know; one station is tuned from all of them. */
export default function Radio() {
  const insets = useSafeAreaInsets();
  const [sel, setSel] = useState<Record<string, Seed>>({});
  const [mode, setMode] = useState<'Familiar' | 'Discover'>('Familiar');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const { artists, songs } = useMemo(() => {
    const top = mostPlayed(0, 40);
    const pool = top.length ? top : likedSongs().slice(0, 40);
    const seenA = new Set<string>();
    const a: Seed[] = [];
    for (const t of pool) {
      const n = t.artists[0]?.name;
      if (n && !seenA.has(n) && a.length < 10) { seenA.add(n); a.push({ key: `a:${n}`, label: n, track: t }); }
    }
    return { artists: a, songs: pool.slice(0, 12).map((t) => ({ key: `s:${t.id}`, label: t.title, track: t })) };
  }, []);

  const toggle = (s: Seed) => setSel((cur) => { const n = { ...cur }; if (n[s.key]) delete n[s.key]; else n[s.key] = s; return n; });
  const seeds = Object.values(sel);

  const start = async () => {
    if (!seeds.length) return;
    setBusy(true);
    setErr('');
    try {
      const lists = await Promise.all(seeds.map((s) => upNext(s.track.id).then((r) => r.tracks).catch(() => [] as Track[])));
      const known = new Set(mostPlayed(0, 500).map((t) => t.id));
      const out: Track[] = [];
      const seen = new Set<string>();
      // Interleave the stations so every seed is heard early.
      for (let i = 0; out.length < 100 && lists.some((l) => i < l.length); i++) {
        for (const l of lists) {
          const t = l[i];
          if (!t || seen.has(t.id)) continue;
          if (mode === 'Discover' && known.has(t.id) && i > 0) continue;
          seen.add(t.id);
          out.push(t);
        }
      }
      if (!out.length) throw new Error('No songs came back for these seeds.');
      await playQueue(out, 0, `${seeds[0].label}${seeds.length > 1 ? ` + ${seeds.length - 1}` : ''} radio`);
      router.replace('/player');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const Pill = ({ s }: { s: Seed }) => {
    const on = !!sel[s.key];
    return (
      <Pressable onPress={() => toggle(s)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={{ height: 40, borderRadius: 20, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: on ? '#fff' : 'rgba(255,255,255,.1)', borderWidth: 1, borderColor: on ? '#fff' : 'rgba(255,255,255,.16)' }}>
        <Text style={{ color: on ? C.ink : C.text, fontSize: 14, fontWeight: '700' }} numberOfLines={1}>{s.label}</Text>
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.ink, paddingTop: insets.top + 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8 }}>
        <IconButton name="xmark" label={tr('Close')} onPress={() => router.back()} />
        <View style={{ flex: 1 }} />
        <Text style={{ color: C.text2, fontSize: 14, fontWeight: '700' }}>{tr('{length} seeds', { length: seeds.length })}</Text>
      </View>
      {!artists.length ? (
        <Empty icon="radio" title={tr('Play a few songs first')} body={tr('Radio seeds come from what you listen to on this phone.')} />
      ) : (
        <>
          <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 140, gap: 12 }}>
            <Text accessibilityRole="header" style={{ color: C.text, fontSize: 32, fontWeight: '800', letterSpacing: -0.8 }}>{tr('Build a radio')}</Text>
            <Text style={{ color: C.text2, fontSize: 15, lineHeight: 21 }}>{tr('Pick artists and songs. We tune one endless station from them.')}</Text>
            <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, marginTop: 14 }}>{tr('ARTISTS')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{artists.map((s) => <Pill key={s.key} s={s} />)}</View>
            <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700', letterSpacing: 0.8, marginTop: 14 }}>{tr('SONGS')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{songs.map((s) => <Pill key={s.key} s={s} />)}</View>
            <Glass style={{ borderRadius: 22, padding: 4, flexDirection: 'row', marginTop: 18 }}>
              {(['Familiar', 'Discover'] as const).map((m) => (
                <Pressable key={m} onPress={() => setMode(m)} accessibilityRole="radio" accessibilityState={{ checked: mode === m }} style={{ flex: 1, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === m ? '#fff' : 'transparent' }}>
                  <Text style={{ color: mode === m ? C.ink : C.text, fontWeight: '700' }}>{m}</Text>
                </Pressable>
              ))}
            </Glass>
            {err ? <Text style={{ color: C.danger }}>{err}</Text> : null}
          </ScrollView>
          <View style={{ position: 'absolute', left: 20, right: 20, bottom: insets.bottom + 20 }}>
            <Button label={busy ? tr('Tuning…') : tr('Start radio')} icon="play.fill" onPress={start} disabled={!seeds.length || busy} />
          </View>
        </>
      )}
    </View>
  );
}
