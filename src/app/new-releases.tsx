import { ShelfPage } from '@/components/shelf-page';
import { newReleases } from '@/lib/yt/client';

import { tr } from '@/lib/i18n';
export default function NewReleases() {
  return <ShelfPage title={tr('New releases')} load={newReleases} />;
}
