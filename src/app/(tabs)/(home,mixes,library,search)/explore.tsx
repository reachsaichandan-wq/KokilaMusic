import { ShelfPage } from '@/components/shelf-page';
import { moodsAndGenres } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
export default function Explore() {
  return <ShelfPage title={tr('Moods & genres')} load={moodsAndGenres} />;
}
