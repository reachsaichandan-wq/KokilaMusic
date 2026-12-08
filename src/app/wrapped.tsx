import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, Share, View, useWindowDimensions } from 'react-native';
import { Text } from '@/components/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Art, Button, ChipRow, Icon, IconButton } from '@/components/ui';
import { shareCard, WrappedCard } from '@/components/wrapped-card';
import { C } from '@/constants/theme';
import { mostPlayed, stats } from '@/lib/db';
import { useNow } from '@/lib/hooks';
import { useSettings } from '@/lib/settings';
import { artistNames } from '@/lib/types';

import { tr } from '@/lib/i18n';
const DAY = 86_400_000;
const RANGES = { 'This week': 7, 'This month': 30, 'This year': 365, 'All time': 0 } as const;
type Range = keyof typeof RANGES;

const hours = (ms: number) => (ms >= 3_600_000 ? `${(ms / 3_600_000).toFixed(1)} h` : `${Math.round(ms / 60_000)} min`);

const SLIDE_MS = 6500;
const BG: [string, string][] = [
  ['#10121c', '#06060a'],
  ['#2b1055', '#7597de'],
  ['#3a0d2e', '#c0396b'],
  ['#0f2027', '#2c5364'],
  ['#42275a', '#734b6d'],
  ['#1d2b64', '#5b2a86'],
  ['#134e5e', '#2b7a5a'],
  ['#232526', '#414345'],
  ['#5b2a86', '#c0396b'],
];

/** Wrapped: a story of your year, tap through like Instagram. Built only from this phone's history. */
export default function Wrapped() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const now = useNow(3_600_000);
  const year = new Date(now).getFullYear();
  const from = new Date(year, 0, 1).getTime();
  const yearDays = Math.round((new Date(year + 1, 0, 1).getTime() - from) / DAY);
  const s = useMemo(() => stats(from, now), [from, now]);
  const covers = useMemo(() => {
    const t = mostPlayed(from, 16).map((x) => x.thumb).filter(Boolean);
    return t.length ? Array.from({ length: 16 }, (_, i) => t[i % t.length]) : [];
  }, [from]);
  const [idx, setIdx] = useState(0);
  const [details, setDetails] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  const card = useRef<ComponentRef<typeof View>>(null);
  const [sharing, setSharing] = useState(false);

  const peakHour = s.byHour.indexOf(Math.max(...s.byHour));
  const slides: { key: string; render: () => React.ReactNode }[] = [];
  const top = s.topArtists[0];
  const song = s.topSongs[0];
  slides.push({ key: 'intro', render: () => null });
  slides.push({
    key: 'time',
    render: () => (
      <Center>
        <Eyebrow>{tr('THIS YEAR YOU LISTENED FOR')}</Eyebrow>
        <Huge>{hours(s.totalMs)}</Huge>
        <Body>{tr('{plays} plays across {days} days. That’s about {max} minutes on a day you listened.', { plays: s.plays, days: s.days, max: Math.max(1, Math.round(s.totalMs / 60_000 / Math.max(1, s.days))) })}</Body>
      </Center>
    ),
  });
  if (top) {
    slides.push({
      key: 'artist',
      render: () => (
        <Center>
          <Eyebrow>{tr('YOUR TOP ARTIST')}</Eyebrow>
          <Image source={{ uri: top.thumb }} style={{ width: width * 0.62, height: width * 0.62, borderRadius: width * 0.31, marginVertical: 22 }} contentFit="cover" />
          <Text style={{ color: '#fff', fontSize: 40, fontWeight: '900', textAlign: 'center' }} numberOfLines={2} adjustsFontSizeToFit>{top.name}</Text>
          <Body>{tr('{hours} together · {plays} plays', { hours: hours(top.ms), plays: top.plays })}</Body>
        </Center>
      ),
    });
    slides.push({ key: 'artists', render: () => <Ranked title={tr('Your top artists')} rows={s.topArtists.map((a) => ({ key: a.name, thumb: a.thumb, title: a.name, sub: tr('{hours} · {plays} plays', { hours: hours(a.ms), plays: a.plays }), round: true }))} /> });
  }
  if (song) {
    slides.push({
      key: 'song',
      render: () => (
        <Center>
          <Eyebrow>{tr('YOUR SONG OF THE YEAR')}</Eyebrow>
          <Art uri={song.thumb} size={width * 0.66} radius={16} style={{ marginVertical: 22 }} />
          <Text style={{ color: '#fff', fontSize: 34, fontWeight: '900', textAlign: 'center' }} numberOfLines={2} adjustsFontSizeToFit>{song.title}</Text>
          <Body>{tr('{artistNames} · played {plays} times', { artistNames: artistNames(song.artists), plays: song.plays })}</Body>
        </Center>
      ),
    });
    slides.push({ key: 'songs', render: () => <Ranked title={tr('Your top songs')} rows={s.topSongs.map((t) => ({ key: t.id, thumb: t.thumb, title: t.title, sub: tr('{artistNames} · {plays} plays', { artistNames: artistNames(t.artists), plays: t.plays }) }))} /> });
  }
  if (s.topAlbums.length) slides.push({ key: 'albums', render: () => <Ranked title={tr('Albums on repeat')} rows={s.topAlbums.map((a) => ({ key: a.name, thumb: a.thumb, title: a.name, sub: tr('{artist} · {plays} plays', { artist: a.artist, plays: a.plays }) }))} /> });
  slides.push({
    key: 'clock',
    render: () => {
      const peak = Math.max(1, ...s.byHour);
      return (
        <Center>
          <Eyebrow>{tr('YOUR PRIME TIME')}</Eyebrow>
          <Huge>{`${peakHour}:00`}</Huge>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 3, alignSelf: 'stretch', marginTop: 18 }} accessibilityLabel={tr('Most listening around {peakHour}:00', { peakHour: peakHour })}>
            {s.byHour.map((v, h) => <View key={h} style={{ flex: 1, height: Math.max(3, (v / peak) * 120), borderRadius: 3, backgroundColor: h === peakHour ? '#fff' : 'rgba(255,255,255,.3)' }} />)}
          </View>
          <Body>{tr('{round}% of the artists you played were new to you.', { round: Math.round(s.newArtistShare * 100) })}</Body>
        </Center>
      );
    },
  });
  slides.push({
    key: 'outro',
    render: () => (
      <Center>
        <Eyebrow>{tr('WRAPPED {year}', { year: year })}</Eyebrow>
        <Text style={{ color: '#fff', fontSize: 38, fontWeight: '900', textAlign: 'center', marginTop: 10 }}>{tr('That’s your year so far.')}</Text>
        <Body>{tr('{hours} · {plays} plays · {days} days', { hours: hours(s.totalMs), plays: s.plays, days: s.days })}{top ? ' · ' + tr('top artist {name}', { name: top.name }) : ''}</Body>
        <View style={{ gap: 10, alignSelf: 'stretch', marginTop: 26 }}>
          <Button label={sharing ? tr('Preparing image…') : tr('Share my Wrapped')} icon="square.and.arrow.up" onPress={share} disabled={sharing} />
          <Button kind="glass" label={tr('All stats')} icon="chart.bar" onPress={() => setDetails(true)} />
          <Button kind="glass" label={tr('Listening receipt')} icon="doc.text" onPress={() => router.push('/receipt')} />
        </View>
      </Center>
    ),
  });
  const last = slides.length - 1;

  useEffect(() => {
    progress.setValue(0);
    if (idx === 0 || idx === last || details) return;
    const run = Animated.timing(progress, { toValue: 1, duration: SLIDE_MS, useNativeDriver: false });
    run.start(({ finished }) => finished && setIdx((i) => Math.min(i + 1, last)));
    return () => run.stop();
  }, [idx, last, details, progress]);

  function share() {
    if (sharing) return;
    const message = `My ${year} in music: ${hours(s.totalMs)}, ${s.plays} plays on ${s.days} days.${top ? ` Top artist: ${top.name}.` : ''}${song ? ` Song of the year: ${song.title} – ${artistNames(song.artists)}.` : ''}`;
    setSharing(true);
    shareCard(card, message, [top?.thumb ?? '', ...s.topSongs.map((x) => x.thumb)])
      // No image (capture failed): still share the words.
      .catch(() => Share.share({ message }))
      .finally(() => setSharing(false));
  }

  if (details) return <StatsDetail onClose={() => setDetails(false)} />;
  if (!s.plays) {
    return (
      <View style={{ flex: 1, backgroundColor: C.ink, paddingTop: insets.top + 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16 }}>
          <IconButton name="xmark" label={tr('Close')} onPress={() => router.back()} />
        </View>
        <Growing now={now} />
      </View>
    );
  }

  const tap = (x: number) => setIdx((i) => (x < width * 0.3 ? Math.max(0, i - 1) : Math.min(last, i + 1)));
  const [c0, c1] = BG[idx % BG.length];

  return (
    <View style={{ flex: 1, backgroundColor: '#06060a' }}>
      <WrappedCard cardRef={card} s={s} year={year} />
      <LinearGradient colors={[c0, c1]} style={{ position: 'absolute', inset: 0 } as any} />
      {idx === 0 ? <Collage covers={covers} width={width} /> : null}

      <Pressable style={{ flex: 1 }} onPress={(e) => tap(e.nativeEvent.locationX)} accessibilityRole="button" accessibilityLabel={idx === last ? tr('Last page') : tr('Next page. Tap the left edge to go back')}>
        <View style={{ flex: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16, paddingHorizontal: 20 }}>
          {/* progress */}
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {slides.map((sl, i) => (
              <View key={sl.key} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.3)', overflow: 'hidden' }}>
                {i < idx ? <View style={{ flex: 1, backgroundColor: '#fff' }} /> : i === idx ? <Animated.View style={{ height: '100%', backgroundColor: '#fff', width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} /> : null}
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 14 }}>
            <Text style={{ flex: 1, color: 'rgba(255,255,255,.85)', fontSize: 13, fontWeight: '800', letterSpacing: 2.5 }}>{tr('WRAPPED {year}', { year: year })}</Text>
            <IconButton name="xmark" label={tr('Close')} onPress={() => router.back()} />
          </View>

          {idx === 0 ? (
            <View style={{ flex: 1, justifyContent: 'flex-end' }}>
              <Text style={{ color: 'rgba(255,255,255,.8)', fontSize: 14, fontWeight: '800', letterSpacing: 3 }}>{tr('YOUR YEAR IN MUSIC')}</Text>
              <Text style={{ color: '#fff', fontSize: 130, fontWeight: '900', letterSpacing: -6, lineHeight: 140 }} numberOfLines={1} adjustsFontSizeToFit>{year}</Text>
              <Text style={{ color: 'rgba(255,255,255,.85)', fontSize: 15, lineHeight: 22, marginTop: 6 }}>
                {tr('You listened on {days} of {yearDays} days.', { days: s.days, yearDays })}{'\n'}
                {tr('{plays} tracks went past.', { plays: s.plays })}
</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 22 }}>
                <Text style={{ flex: 1, color: 'rgba(255,255,255,.7)', fontSize: 13 }}>{tr('Tap to begin')}</Text>
                <Pressable onPress={share} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 18, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,.5)', backgroundColor: 'rgba(0,0,0,.25)' }, pressed && { opacity: 0.7 }]}>
                  {sharing ? <ActivityIndicator size="small" color="#fff" /> : <Icon name="square.and.arrow.up" size={16} color="#fff" />}
                  <Text style={{ color: '#fff', fontWeight: '700' }}>{tr('Share')}</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={{ flex: 1 }}>{slides[idx].render()}</View>
          )}
        </View>
      </Pressable>
    </View>
  );
}

/** Dimmed wall of this year's most-played covers behind the intro. */
function Collage({ covers, width }: { covers: string[]; width: number }) {
  const cell = width / 4;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', inset: 0 } as any}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 90 }}>
        {covers.map((u, i) => <Image key={i} source={{ uri: u }} style={{ width: cell, height: cell }} contentFit="cover" />)}
      </View>
      <LinearGradient colors={['rgba(6,6,10,.55)', 'rgba(6,6,10,.35)', 'rgba(6,6,10,.85)', '#06060a']} locations={[0, 0.3, 0.62, 0.85]} style={{ position: 'absolute', inset: 0 } as any} />
    </View>
  );
}

const Center = ({ children }: { children: React.ReactNode }) => <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 30 }}>{children}</View>;
const Eyebrow = ({ children }: { children: string }) => <Text style={{ color: 'rgba(255,255,255,.8)', fontSize: 13, fontWeight: '800', letterSpacing: 2.5, textAlign: 'center' }}>{children}</Text>;
const Huge = ({ children }: { children: string }) => <Text style={{ color: '#fff', fontSize: 88, fontWeight: '900', letterSpacing: -3, textAlign: 'center', marginTop: 8 }} numberOfLines={1} adjustsFontSizeToFit>{children}</Text>;
const Body = ({ children }: { children: React.ReactNode }) => <Text style={{ color: 'rgba(255,255,255,.85)', fontSize: 16, lineHeight: 23, textAlign: 'center', marginTop: 12 }}>{children}</Text>;

function Ranked({ title, rows }: { title: string; rows: { key: string; thumb: string; title: string; sub: string; round?: boolean }[] }) {
  return (
    <View style={{ flex: 1, justifyContent: 'center' }}>
      <Text style={{ color: '#fff', fontSize: 34, fontWeight: '900', marginBottom: 18 }}>{title}</Text>
      {rows.map((r, i) => (
        <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 }}>
          <Text style={{ color: '#fff', fontWeight: '900', width: 28, fontSize: 24 }}>{i + 1}</Text>
          <Art uri={r.thumb} size={58} radius={r.round ? 29 : 8} round={r.round} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: '#fff', fontWeight: '800', fontSize: 17 }} numberOfLines={1}>{r.title}</Text>
            <Text style={{ color: 'rgba(255,255,255,.75)', fontSize: 13 }} numberOfLines={1}>{r.sub}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** Detailed listening stats by range, from the play history on this phone. */
function StatsDetail({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [range, setRange] = useState<Range>('This month');
  const now = useNow(3_600_000);
  const s = useMemo(() => {
    const days = RANGES[range];
    return stats(days ? now - days * DAY : 0, now);
  }, [range, now]);
  const peak = Math.max(1, ...s.byHour);
  const peakHour = s.byHour.indexOf(Math.max(...s.byHour));

  return (
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <LinearGradient colors={['#5b2a86', '#c0396b', C.ink]} locations={[0, 0.35, 0.8]} style={{ position: 'absolute', inset: 0 } as any} />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 }}>
          <Text style={{ color: '#fff', fontSize: 30, fontWeight: '900', flex: 1 }}>{tr('Your stats')}</Text>
          <IconButton name="xmark" label={tr('Back to your story')} onPress={onClose} />
        </View>
        <View style={{ marginVertical: 14 }}>
          <ChipRow items={Object.keys(RANGES)} active={range} onSelect={(r) => setRange(r as Range)} />
        </View>

        {!s.plays ? (
          <Growing now={now} />
        ) : (
          <View style={{ paddingHorizontal: 16, gap: 14 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Stat big={hours(s.totalMs)} label={tr('listened')} />
              <Stat big={String(s.plays)} label={tr('plays')} />
              <Stat big={String(s.days)} label={tr('days')} />
            </View>

            <Card title={tr('Top artists')}>
              {s.topArtists.map((a, i) => (
                <View key={a.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 }}>
                  <Text style={{ color: '#fff', fontWeight: '900', width: 22, fontSize: 18 }}>{i + 1}</Text>
                  <Art uri={a.thumb} size={44} round />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }} numberOfLines={1}>{a.name}</Text>
                    <Text style={{ color: 'rgba(255,255,255,.65)', fontSize: 12 }}>{tr('{hours} · {plays} plays', { hours: hours(a.ms), plays: a.plays })}</Text>
                  </View>
                </View>
              ))}
            </Card>

            <Card title={tr('Top songs')}>
              {s.topSongs.map((t, i) => (
                <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 }}>
                  <Text style={{ color: '#fff', fontWeight: '900', width: 22, fontSize: 18 }}>{i + 1}</Text>
                  <Art uri={t.thumb} size={44} radius={8} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 16 }} numberOfLines={1}>{t.title}</Text>
                    <Text style={{ color: 'rgba(255,255,255,.65)', fontSize: 12 }} numberOfLines={1}>{tr('{artistNames} · {plays} plays', { artistNames: artistNames(t.artists), plays: t.plays })}</Text>
                  </View>
                </View>
              ))}
            </Card>

            {s.topAlbums.length ? (
              <Card title={tr('Top albums')}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, marginTop: 10 }}>
                  {s.topAlbums.map((a) => (
                    <View key={a.name} style={{ width: 110 }}>
                      <Art uri={a.thumb} size={110} radius={12} />
                      <Text style={{ color: '#fff', fontWeight: '700', marginTop: 6 }} numberOfLines={1}>{a.name}</Text>
                      <Text style={{ color: 'rgba(255,255,255,.65)', fontSize: 12 }} numberOfLines={1}>{a.artist}</Text>
                    </View>
                  ))}
                </ScrollView>
              </Card>
            ) : null}

            <Card title={tr('When you listen · peak {peakHour}:00', { peakHour: peakHour })}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 90, gap: 2, marginTop: 12 }} accessibilityLabel={tr('Most listening around {peakHour}:00', { peakHour: peakHour })}>
                {s.byHour.map((v, h) => <View key={h} style={{ flex: 1, height: Math.max(2, (v / peak) * 90), borderRadius: 2, backgroundColor: h === peakHour ? '#fff' : 'rgba(255,255,255,.35)' }} />)}
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                {['0', '6', '12', '18', '23'].map((x) => <Text key={x} style={{ color: 'rgba(255,255,255,.6)', fontSize: 11 }}>{x}h</Text>)}
              </View>
            </Card>

            <Pressable onPress={() => router.push('/receipt')} accessibilityRole="button">
              <Card title={tr('Listening receipt')}>
                <Text style={{ color: 'rgba(255,255,255,.75)', fontSize: 13, marginTop: 4 }}>{tr('This month’s top songs, printed like a receipt. Tap to view and share.')}</Text>
              </Card>
            </Pressable>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              {s.biggestDay ? <Stat big={hours(s.biggestDay.ms)} label={tr('biggest day · {day}', { day: s.biggestDay.day })} /> : null}
              <Stat big={`${Math.round(s.newArtistShare * 100)}%`} label={tr('new artists')} />
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const Stat = ({ big, label }: { big: string; label: string }) => (
  <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.25)', borderRadius: 20, padding: 14 }}>
    <Text style={{ color: '#fff', fontSize: 24, fontWeight: '900' }} numberOfLines={1} adjustsFontSizeToFit>{big}</Text>
    <Text style={{ color: 'rgba(255,255,255,.7)', fontSize: 12 }} numberOfLines={2}>{label}</Text>
  </View>
);

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <View style={{ backgroundColor: 'rgba(0,0,0,.25)', borderRadius: 22, padding: 16 }}>
    <Text style={{ color: '#fff', fontSize: 18, fontWeight: '800' }}>{title}</Text>
    {children}
  </View>
);

const NEED = 29;

/** WrappedEmpty.dc.html: progress toward the days of listening Wrapped needs. */
function Growing({ now }: { now: number }) {
  const tracking = useSettings((x) => x.localTracking);
  const days = stats(new Date(new Date(now).getFullYear(), 0, 1).getTime(), now).days;
  const pct = Math.min(1, days / NEED);
  return (
    <View style={{ alignItems: 'center', paddingHorizontal: 28, paddingTop: 30, gap: 14 }}>
      <View style={{ width: 168, height: 168, borderRadius: 84, borderWidth: 10, borderColor: 'rgba(255,255,255,.18)', alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ position: 'absolute', bottom: -10, left: -10, right: -10, height: 168 * pct + 10, borderBottomLeftRadius: 94, borderBottomRightRadius: 94, backgroundColor: 'rgba(255,255,255,.12)' }} />
        <Text style={{ color: '#fff', fontSize: 52, fontWeight: '900' }}>{days}</Text>
        <Text style={{ color: 'rgba(255,255,255,.75)', fontSize: 14, fontWeight: '600' }}>{tr('of {NEED} days', { NEED: NEED })}</Text>
      </View>
      <Text style={{ color: '#fff', fontSize: 26, fontWeight: '900', textAlign: 'center', marginTop: 10 }}>{tr('Your Wrapped is still growing')}</Text>
      <Text style={{ color: 'rgba(255,255,255,.8)', fontSize: 15, lineHeight: 22, textAlign: 'center' }}>
        {tr('Wrapped needs {NEED} days of listening this year. You have {days} so far. Keep playing and it unlocks by itself.', { NEED: NEED, days: days })}</Text>
      <Button label={tr('Keep listening')} onPress={() => router.replace('/')} />
      <Pressable onPress={() => router.push('/settings')}>
        <Text style={{ color: 'rgba(255,255,255,.7)', fontSize: 13 }}>{tracking ? tr('Local tracking is on') : tr('Local tracking is off')} · {tr('Settings')}</Text>
      </Pressable>
    </View>
  );
}
