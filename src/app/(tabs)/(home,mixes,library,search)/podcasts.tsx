import { ShelfPage } from '@/components/shelf-page';
import { podcasts } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
export default function Podcasts() {
  return <ShelfPage title={tr('Podcasts')} load={podcasts} />;
}
