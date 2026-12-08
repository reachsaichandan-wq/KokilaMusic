import { router } from 'expo-router';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, Share, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/text';
import { Button, Empty, IconButton } from '@/components/ui';
import { shareImage } from '@/components/wrapped-card';
import { C, Font } from '@/constants/theme';
import { mostPlayed, stats } from '@/lib/db';
import { useNow } from '@/lib/hooks';

import { tr } from '@/lib/i18n';
const MONO = Font.mono;

/** Receipt.dc.html: this month's top songs as a printed receipt. */
export default function Receipt() {
  const insets = useSafeAreaInsets();
  const now = useNow(3_600_000);
  const { items, total, peak, label } = useMemo(() => {
    const d = new Date(now);
    const from = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    const st = stats(from, now);
    const top = mostPlayed(from, 10);
    const pk = st.byHour.indexOf(Math.max(...st.byHour));
    return {
      items: top.map((t, i) => ({ n: String(i + 1).padStart(2, '0'), t: t.title.toUpperCase(), m: Math.max(1, Math.round(t.ms / 60000)) })),
      total: Math.round(st.totalMs / 60000),
      peak: st.plays ? `${pk % 12 || 12} ${pk < 12 ? 'AM' : 'PM'}` : '–',
      label: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')} · ${d.toLocaleString(undefined, { month: 'long' }).toUpperCase()}`,
    };
  }, [now]);

  const paper = useRef<ComponentRef<typeof View>>(null);
  const [sharing, setSharing] = useState(false);
  const share = () => {
    if (sharing) return;
    const message = [`KOKILAMUSIC · ${label}`, ...items.map((i) => `${i.n} ${i.t} — ${i.m} min`), `TOTAL ${total} min · PEAK ${peak}`].join('\n');
    setSharing(true);
    shareImage(paper, `My listening receipt · ${label}`)
      .catch(() => Share.share({ message }))
      .finally(() => setSharing(false));
  };

  const line = <Text style={{ color: '#333', fontFamily: MONO, fontSize: 12, marginVertical: 8 }} numberOfLines={1}>{'-'.repeat(60)}</Text>;

  return (
    <View style={{ flex: 1, backgroundColor: C.ink, paddingTop: insets.top + 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 8 }}>
        <IconButton name="chevron.left" label={tr('Back')} onPress={() => router.back()} />
        <Text accessibilityRole="header" style={{ color: C.text, fontSize: 20, fontWeight: '800', flex: 1 }}>{tr('Listening receipt')}</Text>
      </View>
      {!items.length ? (
        <Empty icon="music.note" title={tr('Nothing played this month')} body={tr('Your receipt prints itself as you listen.')} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 24, paddingBottom: insets.bottom + 40 }}>
          {/* The receipt sits on a dark frame so the shared image keeps a margin around the paper. */}
          <View ref={paper} collapsable={false} style={{ backgroundColor: C.ink, padding: 14 }}>
          <View style={{ backgroundColor: '#F4F1EA', borderRadius: 6, paddingHorizontal: 20, paddingVertical: 24, transform: [{ rotate: '-1deg' }] }}>
            <Text style={{ color: '#111', fontFamily: MONO, fontSize: 22, fontWeight: '800', textAlign: 'center', letterSpacing: 4 }}>{tr('KOKILAMUSIC')}</Text>
            <Text style={{ color: '#444', fontFamily: MONO, fontSize: 11, textAlign: 'center', marginTop: 6 }}>{tr('ORDER #{label}', { label: label })}</Text>
            {line}
            <View style={{ flexDirection: 'row' }}>
              <Text style={{ color: '#111', fontFamily: MONO, fontSize: 12, width: 36 }}>{tr('QTY')}</Text>
              <Text style={{ color: '#111', fontFamily: MONO, fontSize: 12, flex: 1 }}>{tr('ITEM')}</Text>
              <Text style={{ color: '#111', fontFamily: MONO, fontSize: 12 }}>{tr('MIN')}</Text>
            </View>
            {line}
            {items.map((i) => (
              <View key={i.n} style={{ flexDirection: 'row', marginVertical: 3 }}>
                <Text style={{ color: '#111', fontFamily: MONO, fontSize: 13, width: 36 }}>{i.n}</Text>
                <Text style={{ color: '#111', fontFamily: MONO, fontSize: 13, flex: 1 }} numberOfLines={1}>{i.t}</Text>
                <Text style={{ color: '#111', fontFamily: MONO, fontSize: 13 }}>{i.m}</Text>
              </View>
            ))}
            {line}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: '#111', fontFamily: MONO, fontSize: 16, fontWeight: '800' }}>{tr('TOTAL')}</Text>
              <Text style={{ color: '#111', fontFamily: MONO, fontSize: 16, fontWeight: '800' }}>{total.toLocaleString()}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
              <Text style={{ color: '#444', fontFamily: MONO, fontSize: 12 }}>{tr('PEAK HOUR')}</Text>
              <Text style={{ color: '#444', fontFamily: MONO, fontSize: 12 }}>{peak}</Text>
            </View>
            {line}
            <Text style={{ color: '#111', fontFamily: MONO, fontSize: 12, textAlign: 'center' }}>{tr('THANK YOU FOR LISTENING')}</Text>
          </View>
          </View>
          <View style={{ marginTop: 24 }}>
            <Button label={sharing ? tr('Preparing image…') : tr('Share receipt')} icon="square.and.arrow.up" onPress={share} disabled={sharing} />
          </View>
        </ScrollView>
      )}
    </View>
  );
}
