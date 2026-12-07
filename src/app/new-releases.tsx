import { ShelfPage } from '@/components/shelf-page';
import { newReleases } from '@/lib/yt/client';

export default function NewReleases() {
  return <ShelfPage title="New releases" load={newReleases} />;
}
