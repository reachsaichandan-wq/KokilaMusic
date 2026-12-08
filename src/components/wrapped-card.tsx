import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import type { ComponentRef, RefObject } from 'react';
import { Platform, Share, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { Text } from '@/components/text';
import type { Stats } from '@/lib/db';
import { artistNames } from '@/lib/types';

import { tr } from '@/lib/i18n';
export type CardRef = RefObject<ComponentRef<typeof View> | null>;

/** Story size (9:16). Laid out at 360×640 and captured at 1080×1920. */
export const CARD_W = 360;
export const CARD_H = 640;

const hours = (ms: number) => (ms >= 3_600_000 ? `${Math.round(ms / 3_600_000)}` : `${Math.round(ms / 60_000)}`);
const hoursUnit = (ms: number) => (ms >= 3_600_000 ? tr('hours') : tr('minutes'));

/**
 * The image a Wrapped is shared as: top artist, top five songs and the year's numbers on one card,
 * sized for stories. Rendered off screen and turned into a PNG only when sharing.
 */
export function WrappedCard({ cardRef, s, year, onReady }: { cardRef: CardRef; s: Stats; year: number; onReady?: () => void }) {
  const top = s.topArtists[0];
  const songs = s.topSongs.slice(0, 5);
  const hero = top?.thumb || songs[0]?.thumb;
  return (
    // Off screen, but laid out at full size so it can be captured.
    <View pointerEvents="none" style={{ position: 'absolute', left: -CARD_W * 4, top: 0, width: CARD_W, height: CARD_H }}>
      <View ref={cardRef} collapsable={false} style={{ width: CARD_W, height: CARD_H, overflow: 'hidden', backgroundColor: '#0b0610' }}>
        <LinearGradient colors={['#5b2a86', '#c0396b', '#1a0a14']} locations={[0, 0.55, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
        <View style={{ padding: 24, flex: 1 }}>
          <Text style={{ color: 'rgba(255,255,255,.85)', fontSize: 12, fontWeight: '800', letterSpacing: 3 }}>{tr('MY {year} WRAPPED', { year: year })}</Text>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 18 }}>
            {hero ? <Image source={{ uri: hero }} onLoad={onReady} style={{ width: 96, height: 96, borderRadius: top?.thumb ? 48 : 10 }} contentFit="cover" /> : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: 'rgba(255,255,255,.75)', fontSize: 12, fontWeight: '700', letterSpacing: 1 }}>{tr('TOP ARTIST')}</Text>
              <Text style={{ color: '#fff', fontSize: 26, fontWeight: '900', letterSpacing: -0.5 }} numberOfLines={2}>{top?.name ?? '—'}</Text>
            </View>
          </View>

          <Text style={{ color: 'rgba(255,255,255,.75)', fontSize: 12, fontWeight: '700', letterSpacing: 1, marginTop: 24, marginBottom: 6 }}>{tr('TOP SONGS')}</Text>
          {songs.map((x, i) => (
            <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 50 }}>
              <Text style={{ color: '#fff', fontSize: 18, fontWeight: '900', width: 20 }}>{i + 1}</Text>
              <Image source={{ uri: x.thumb }} style={{ width: 40, height: 40, borderRadius: 4 }} contentFit="cover" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }} numberOfLines={1}>{x.title}</Text>
                <Text style={{ color: 'rgba(255,255,255,.7)', fontSize: 12 }} numberOfLines={1}>{artistNames(x.artists)}</Text>
              </View>
            </View>
          ))}

          <View style={{ flex: 1 }} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Num big={hours(s.totalMs)} label={hoursUnit(s.totalMs)} />
            <Num big={String(s.plays)} label={tr('plays')} />
            <Num big={String(s.days)} label={tr('days')} />
          </View>
          <Text style={{ color: 'rgba(255,255,255,.6)', fontSize: 11, fontWeight: '700', letterSpacing: 2, textAlign: 'center', marginTop: 18 }}>{tr('KOKILAMUSIC')}</Text>
        </View>
      </View>
    </View>
  );
}

function Num({ big, label }: { big: string; label: string }) {
  return (
    <View style={{ flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center', backgroundColor: 'rgba(0,0,0,.28)' }}>
      <Text style={{ color: '#fff', fontSize: 28, fontWeight: '900' }} numberOfLines={1} adjustsFontSizeToFit>{big}</Text>
      <Text style={{ color: 'rgba(255,255,255,.75)', fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

/** Captures the card and opens the share sheet with the image (and the text, where the platform allows). */
export async function shareCard(cardRef: CardRef, message: string, covers: string[]) {
  // The covers must be loaded before the capture, or they come out blank.
  await Promise.race([Image.prefetch(covers.filter(Boolean)), new Promise((r) => setTimeout(r, 2500))]).catch(() => {});
  await new Promise((r) => setTimeout(r, 250));
  await shareImage(cardRef, message, { width: CARD_W * 3, height: CARD_H * 3 });
}

/** Turns any on-screen view into a PNG and shares it. */
export async function shareImage(ref: CardRef, message: string, size?: { width: number; height: number }) {
  const uri = await captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile', ...size });
  if (Platform.OS === 'ios') {
    // iOS's sheet takes the picture and the caption together (Messages, Instagram Stories, Save Image…).
    await Share.share({ url: uri, message });
  } else if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share', UTI: 'public.png' });
  } else {
    await Share.share({ message });
  }
}
