import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';

import { DetailScreen } from '@/components/detail';
import { Text } from '@/components/text';
import { Card, ChipRow, Empty, ErrorView, Loading, openItem } from '@/components/ui';
import { C } from '@/constants/theme';
import { useLoad } from '@/lib/hooks';
import { moreShelf } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
type Tab = { title: string; browseId: string; params?: string };

/** MoreAlbums.dc.html: an artist's full discography, one tab per shelf (Albums, Singles & EPs, …). */
export default function Discography() {
  const { artist, tabs: raw, start } = useLocalSearchParams<{ artist?: string; tabs: string; start?: string }>();
  const tabs: Tab[] = (() => { try { return JSON.parse(raw) as Tab[]; } catch { return []; } })();
  const [cur, setCur] = useState(start || tabs[0]?.title || '');
  const tab = tabs.find((t) => t.title === cur) ?? tabs[0];
  const { width } = useWindowDimensions();
  const size = (width - 16 * 2 - 14) / 2;
  const { data, error, reload } = useLoad(() => (tab ? moreShelf(tab.browseId, tab.params) : Promise.resolve([])), [tab?.browseId, tab?.params]);
  const items = (data ?? []).flatMap((s) => s.items);

  return (
    <DetailScreen>
      {artist ? <Text style={{ color: C.text2, fontSize: 15, fontWeight: '600', paddingHorizontal: 16 }}>{artist}</Text> : null}
      <Text accessibilityRole="header" style={{ color: C.text, fontSize: 32, fontWeight: '800', paddingHorizontal: 16 }}>{tr('Discography')}</Text>
      {tabs.length > 1 ? (
        <View style={{ marginTop: 12 }}>
          <ChipRow items={tabs.map((t) => t.title)} active={tab?.title} onSelect={setCur} />
        </View>
      ) : null}
      {error ? (
        <ErrorView error={error} retry={reload} />
      ) : !data ? (
        <Loading />
      ) : !items.length ? (
        <Empty title={tr('Nothing here')} />
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, paddingHorizontal: 16, marginTop: 16 }}>
          {items.map((i) => <Card key={i.id} item={i} size={size} onPress={() => openItem(i)} />)}
        </View>
      )}
    </DetailScreen>
  );
}
