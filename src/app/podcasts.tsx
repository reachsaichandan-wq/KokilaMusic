import { ShelfPage } from '@/components/shelf-page';
import { podcasts } from '@/lib/yt/client';

export default function Podcasts() {
  return <ShelfPage title="Podcasts" load={podcasts} />;
}
