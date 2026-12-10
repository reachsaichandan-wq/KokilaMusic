import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { DetailScreen } from '@/components/detail';
import { Text } from '@/components/text';
import { Art, Empty, Icon, Loading, openItem } from '@/components/ui';
import { C } from '@/constants/theme';
import { kvGet, kvSet, savedItems } from '@/lib/db';
import { useLoad } from '@/lib/hooks';
import type { Item } from '@/lib/types';
import { artist, newReleases } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
import { openPage } from '@/lib/tab-chrome';
const SEEN = 'notifications.seen';

interface Note { item: Item; from: string; fromThumb?: string; fresh: boolean }

/**
 * Notifications.dc.html: new albums and singles from artists you saved, checked on this phone
 * (there is no server to push them). Anything not seen on an earlier visit is marked new.
 */
async function feed(): Promise<{ notes: Note[]; global: Item[] }> {
  const seen = new Set(kvGet<string[]>(SEEN, []));
  const first = seen.size === 0;
  const year = new Date().getFullYear();
  const artists = savedItems('artist').slice(0, 12);
  const pages = await Promise.all(artists.map((a) => artist(a.id).then((p) => ({ a, p })).catch(() => null)));
  const notes: Note[] = [];
  for (const r of pages) {
    if (!r) continue;
    for (const sh of r.p.shelves) {
      if (!/album|single|ep/i.test(sh.title)) continue;
      for (const item of sh.items.slice(0, 6)) {
        // Only this year's and last year's releases count as news.
        const y = Number(/\b(20\d\d)\b/.exec(item.subtitle ?? '')?.[1] ?? 0);
        if (y && y < year - 1) continue;
        notes.push({ item, from: r.a.title, fromThumb: r.a.thumb, fresh: !first && !seen.has(item.id) });
      }
    }
  }
  const byYear = (n: Note) => Number(/\b(20\d\d)\b/.exec(n.item.subtitle ?? '')?.[1] ?? 0);
  notes.sort((x, y) => Number(y.fresh) - Number(x.fresh) || byYear(y) - byYear(x));
  const global = notes.length ? [] : ((await newReleases().catch(() => []))[0]?.items ?? []).slice(0, 20);
  kvSet(SEEN, [...seen, ...notes.map((n) => n.item.id)].slice(-500));
  return { notes, global };
}

export default function Notifications() {
  const [tick, setTick] = useState(0);
  const { data, loading, error } = useLoad(feed, [tick]);
  const fresh = data?.notes.filter((n) => n.fresh).length ?? 0;
  return (
    <DetailScreen>
      <View style={{ paddingHorizontal: 16, marginBottom: 8 }}>
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 34, fontWeight: '800', letterSpacing: -0.6 }}>{tr('Notifications')}</Text>
        <Text style={{ color: C.text2, fontSize: 14, marginTop: 4 }}>
          {data ? (fresh ? tr('{fresh} new since your last visit', { fresh: fresh }) : tr('New releases from artists you saved')) : tr('Checking your artists…')}
        </Text>
      </View>
      {loading ? <Loading label={tr('Checking new releases')} /> : null}
      {error && !data ? <Empty icon="wifi.slash" title={tr('Couldn’t check')} body={tr('Try again when you’re online.')} /> : null}
      {data && !data.notes.length ? (
        <View>
          <Empty icon="bell" title={tr('No updates from your artists')} body={tr('Save artists to hear about their new albums and singles here.')} />
          {data.global.length ? <Text style={{ color: C.text, fontSize: 20, fontWeight: '800', marginHorizontal: 16, marginTop: 8, marginBottom: 6 }}>{tr('New on YouTube Music')}</Text> : null}
          {data.global.map((i) => <Row key={i.id} item={i} line={i.subtitle ?? ''} />)}
        </View>
      ) : null}
      {data?.notes.map((n) => <Row key={n.item.id + n.from} item={n.item} line={`${n.from} released ${n.item.subtitle ?? 'something new'}`} fresh={n.fresh} />)}
      {data ? (
        <Pressable onPress={() => setTick((t) => t + 1)} style={{ alignSelf: 'center', marginTop: 18, padding: 10 }} accessibilityRole="button">
          <Text style={{ color: C.roseSoft, fontWeight: '600' }}>{tr('Check again')}</Text>
        </Pressable>
      ) : null}
      <Pressable onPress={() => openPage('/new-releases')} style={{ alignSelf: 'center', padding: 10 }} accessibilityRole="button">
        <Text style={{ color: C.text2 }}>{tr('All new releases')}</Text>
      </Pressable>
    </DetailScreen>
  );
}

function Row({ item, line, fresh }: { item: Item; line: string; fresh?: boolean }) {
  return (
    <Pressable onPress={() => openItem(item)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8, opacity: pressed ? 0.7 : 1 })} accessibilityRole="button" accessibilityLabel={`${item.title}. ${line}`}>
      <View style={{ width: 8 }}>{fresh ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.rose }} /> : null}</View>
      <Art uri={item.thumb} size={56} radius={10} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: C.text, fontSize: 16, fontWeight: fresh ? '700' : '600' }}>{item.title}</Text>
        <Text numberOfLines={2} style={{ color: C.text2, fontSize: 13, marginTop: 2 }}>{line}</Text>
      </View>
      <Icon name="chevron.right" size={14} color={C.text3} />
    </Pressable>
  );
}
