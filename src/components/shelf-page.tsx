import { View } from 'react-native';
import { Text } from '@/components/text';

import { C } from '@/constants/theme';
import { useLoad } from '@/lib/hooks';
import type { Shelf } from '@/lib/types';

import { DetailScreen } from './detail';
import { ShelfView } from './media';
import { Empty, ErrorView, Loading } from './ui';

import { tr } from '@/lib/i18n';
import { openPage } from '@/lib/tab-chrome';
/** A pushed page made of shelves (charts, new releases, moods, podcasts, explore). */
export function ShelfPage({ title, load, deps = [] }: { title: string; load: () => Promise<Shelf[]>; deps?: unknown[] }) {
  const { data: shelves, error: err, reload: run } = useLoad<Shelf[]>(load, deps);

  return (
    <DetailScreen>
      <Text style={{ color: C.text, fontSize: 32, fontWeight: '800', paddingHorizontal: 16 }}>{title}</Text>
      {err ? <ErrorView error={err} retry={run} /> : !shelves ? <Loading /> : !shelves.length ? <Empty title={tr('Nothing here')} /> : null}
      <View>
        {shelves?.map((sh, i) => (
          <ShelfView key={sh.title + i} shelf={sh} onMore={sh.browseId ? () => openPage({ pathname: '/mood', params: { id: sh.browseId!, params: sh.params ?? '', title: sh.title } }) : undefined} />
        ))}
      </View>
    </DetailScreen>
  );
}
