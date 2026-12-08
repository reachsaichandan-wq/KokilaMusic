import { ShelfPage } from '@/components/shelf-page';
import { charts } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
export default function Charts() {
  return <ShelfPage title={tr('Charts')} load={charts} />;
}
