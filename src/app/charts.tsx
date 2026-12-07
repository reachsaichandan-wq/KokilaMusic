import { ShelfPage } from '@/components/shelf-page';
import { charts } from '@/lib/yt/client';

export default function Charts() {
  return <ShelfPage title="Charts" load={charts} />;
}
