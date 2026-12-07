import { ShelfPage } from '@/components/shelf-page';
import { moodsAndGenres } from '@/lib/yt/client';

export default function Explore() {
  return <ShelfPage title="Moods & genres" load={moodsAndGenres} />;
}
