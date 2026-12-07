import { Redirect, useLocalSearchParams } from 'expo-router';

/** Deep link target: kokilamusic://listen-together?code=ABC123 */
export default function ListenTogetherLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  return <Redirect href={{ pathname: '/together', params: code ? { code } : {} }} />;
}
