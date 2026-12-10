import { useLocalSearchParams } from 'expo-router';

import { ShelfPage } from '@/components/shelf-page';
import { moodPage } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
export default function Mood() {
  const { id, params, title } = useLocalSearchParams<{ id: string; params?: string; title?: string }>();
  return <ShelfPage title={title || tr('Mood')} load={async () => (await moodPage(id, params || undefined)).shelves} deps={[id, params]} />;
}
