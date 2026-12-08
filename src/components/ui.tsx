import { BlurTargetView, BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { createContext, useContext, useRef, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Switch, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Text, TextInput } from '@/components/text';

import { C, R, Type } from '@/constants/theme';

import { MATERIAL } from './icon-map';
import { artistNames, fmtTime, type Item, type Track } from '@/lib/types';

import { tr } from '@/lib/i18n';
// ── primitives ────────────────────────────────────────────────────────────

export function Icon({ name, size = 22, color = C.text, style }: { name: string; size?: number; color?: string; style?: StyleProp<ViewStyle> }) {
  const android = MATERIAL[name] ?? 'circle';
  return (
    <SymbolView
      name={{ ios: name as any, android: android as any, web: android as any }}
      size={size}
      tintColor={color}
      style={[{ width: size, height: size }, style]}
      fallback={<View style={{ width: size, height: size }} />}
    />
  );
}

const glassOK = isLiquidGlassAvailable();

// ── glass ─────────────────────────────────────────────────────────────────
// iOS 26+: real Liquid Glass. Elsewhere the design's CSS glass is rebuilt:
// blur + translucent fill + 1px light border + top highlight.
// Android blur needs a BlurTargetView behind the glass, so floating chrome
// (tab bar, mini player, top buttons) sits outside a <BlurContent> inside a <BlurScope>.

type ViewRef = ComponentRef<typeof View>;
const BlurCtx = createContext<RefObject<ViewRef | null> | null>(null);

export function BlurScope({ children }: { children: ReactNode }) {
  const ref = useRef<ViewRef | null>(null);
  return <BlurCtx.Provider value={ref}>{children}</BlurCtx.Provider>;
}

const FloatCtx = createContext(false);
/** Glass inside this sits above a <BlurContent> and blurs it (tab bar, top buttons, mini player). */
export const Floating = ({ children }: { children: ReactNode }) => <FloatCtx.Provider value>{children}</FloatCtx.Provider>;

/** The content that floating glass blurs. */
export function BlurContent({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const ref = useContext(BlurCtx);
  if (Platform.OS !== 'android' || !ref) return <View style={[{ flex: 1 }, style]}>{children}</View>;
  return <BlurTargetView ref={ref} style={[{ flex: 1 }, style]}>{children}</BlurTargetView>;
}

export function Glass({ children, style, interactive, tint, float: floatProp }: { children?: ReactNode; style?: StyleProp<ViewStyle>; interactive?: boolean; tint?: string; float?: boolean }) {
  const target = useContext(BlurCtx);
  const inFloating = useContext(FloatCtx);
  const float = floatProp ?? inFloating;
  if (glassOK) {
    return (
      <GlassView style={style} isInteractive={interactive} tintColor={tint} glassEffectStyle="regular">
        {children}
      </GlassView>
    );
  }
  const radius = Number((StyleSheet.flatten(style) as ViewStyle | undefined)?.borderRadius ?? 0);
  const blur = Platform.OS === 'ios' || (float && !!target);
  return (
    <View style={[st.glass, float && st.glassFloat, style]}>
      {blur ? (
        <BlurView
          intensity={float ? 70 : 40}
          tint="dark"
          blurMethod="dimezisBlurViewSdk31Plus"
          blurTarget={Platform.OS === 'android' ? (target ?? undefined) : undefined}
          blurReductionFactor={3}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint ?? (float ? 'rgba(40,40,48,.55)' : 'rgba(255,255,255,.09)') }]} />
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: radius * 0.6, right: radius * 0.6, height: 1, backgroundColor: 'rgba(255,255,255,.22)' }} />
      {children}
    </View>
  );
}

const st = StyleSheet.create({
  glass: { overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,.15)' },
  glassFloat: { borderColor: 'rgba(255,255,255,.16)' },
});

export function IconButton({ name, onPress, size = 20, color = C.text, glass = true, float, label, style }: { name: string; onPress?: () => void; size?: number; color?: string; glass?: boolean; float?: boolean; label: string; style?: StyleProp<ViewStyle> }) {
  const inner = <Icon name={name} size={size} color={color} />;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => [{ opacity: pressed ? 0.6 : 1 }, style]}>
      {glass ? <Glass interactive float={float} style={s.iconBtn}>{inner}</Glass> : <View style={s.iconBtn}>{inner}</View>}
    </Pressable>
  );
}

export function Art({ uri, size, radius = 10, style, round }: { uri?: string; size: number; radius?: number; style?: StyleProp<any>; round?: boolean }) {
  return (
    <Image
      source={uri ? { uri } : undefined}
      style={[{ width: size, height: size, borderRadius: round ? size / 2 : radius, backgroundColor: '#1a1a22' }, style]}
      contentFit="cover"
      transition={150}
      recyclingKey={uri}
    />
  );
}

export const T = ({ children, style, lines, v = 'body' }: { children: ReactNode; style?: StyleProp<TextStyle>; lines?: number; v?: keyof typeof Type }) => (
  <Text numberOfLines={lines} style={[Type[v], style]}>{children}</Text>
);

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: !!active }} onPress={onPress}>
      {active ? (
        <View style={[s.chip, { backgroundColor: C.text }]}><Text style={[s.chipText, { color: C.ink }]}>{label}</Text></View>
      ) : (
        <Glass interactive style={s.chip}><Text style={s.chipText}>{label}</Text></Glass>
      )}
    </Pressable>
  );
}

export function ChipRow({ items, active, onSelect }: { items: string[]; active?: string; onSelect: (v: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
      {items.map((x) => <Chip key={x} label={tr(x)} active={x === active} onPress={() => onSelect(x)} />)}
    </ScrollView>
  );
}

export function Button({ label, onPress, icon, kind = 'primary', style, disabled }: { label: string; onPress?: () => void; icon?: string; kind?: 'primary' | 'glass' | 'danger' | 'rose'; style?: StyleProp<ViewStyle>; disabled?: boolean }) {
  const fg = kind === 'primary' ? C.ink : kind === 'danger' ? C.danger : kind === 'rose' ? '#1a0610' : C.text;
  const content = (
    <View style={s.btnRow}>
      {icon ? <Icon name={icon} size={16} color={fg} /> : null}
      <Text style={[s.btnText, { color: fg }]}>{label}</Text>
    </View>
  );
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [{ opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }, style]}>
      {kind === 'glass' ? (
        <Glass interactive style={s.btn}>{content}</Glass>
      ) : (
        <View style={[s.btn, { backgroundColor: kind === 'primary' ? C.text : kind === 'rose' ? C.rose : 'rgba(255,107,129,.15)' }]}>{content}</View>
      )}
    </Pressable>
  );
}

export const Loading = ({ label }: { label?: string }) => (
  <View style={{ padding: 40, alignItems: 'center', gap: 10 }}>
    <ActivityIndicator color={C.roseSoft} />
    {label ? <T v="sub">{label}</T> : null}
  </View>
);

export const Empty = ({ icon = 'music.note', title, body, action }: { icon?: string; title: string; body?: string; action?: ReactNode }) => (
  <View style={{ padding: 32, alignItems: 'center', gap: 10 }}>
    <Glass style={{ width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={30} /></Glass>
    <T v="headline" style={{ textAlign: 'center' }}>{title}</T>
    {body ? <T v="sub" style={{ textAlign: 'center' }}>{body}</T> : null}
    {action}
  </View>
);

export const ErrorView = ({ error, retry }: { error: unknown; retry?: () => void }) => (
  <Empty icon="wifi.exclamationmark" title={tr('Can\'t connect')} body={error instanceof Error ? error.message : String(error)} action={retry ? <Button label={tr('Try again')} onPress={retry} /> : null} />
);

export const SectionTitle = ({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) => (
  <View style={s.sectionHead}>
    <T v="title" style={{ flex: 1 }} lines={1}>{title}</T>
    {action ? <Pressable onPress={onAction} hitSlop={8}><Text style={{ color: C.roseSoft, fontWeight: '600', fontSize: 15 }}>{action}</Text></Pressable> : null}
  </View>
);

// ── grouped settings rows ────────────────────────────────────────────────

export const Group = ({ title, children }: { title?: string; children: ReactNode }) => (
  <View style={{ marginTop: 22 }}>
    {title ? <Text style={s.groupTitle}>{title}</Text> : null}
    <View style={s.group}>{children}</View>
  </View>
);

export function Row({ title, sub, value, onPress, icon, lead, danger, right, first }: { title: string; sub?: string; value?: string; onPress?: () => void; icon?: string; lead?: ReactNode; danger?: boolean; right?: ReactNode; first?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress && !right} style={({ pressed }) => [s.row, !first && s.rowBorder, pressed && onPress ? { backgroundColor: 'rgba(255,255,255,.04)' } : null]}>
      {lead ?? (icon ? <Icon name={icon} size={20} color={danger ? C.danger : C.text} /> : null)}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 16, fontWeight: '600', color: danger ? C.danger : C.text }}>{title}</Text>
        {sub ? <Text style={{ fontSize: 13, color: C.text2, marginTop: 2 }}>{sub}</Text> : null}
      </View>
      {value ? <Text style={{ color: C.text2, fontSize: 14 }}>{value}</Text> : null}
      {right}
      {onPress && !right ? <Icon name="chevron.right" size={13} color={C.text3} /> : null}
    </Pressable>
  );
}

export const SwitchRow = ({ title, sub, value, onChange, first }: { title: string; sub?: string; value: boolean; onChange: (v: boolean) => void; first?: boolean }) => (
  <Row first={first} title={title} sub={sub} right={<Switch value={value} onValueChange={onChange} trackColor={{ true: C.rose }} accessibilityLabel={title} />} />
);

export const FieldRow = ({ title, value, onChange, placeholder, secure, first }: { title: string; value: string; onChange: (v: string) => void; placeholder?: string; secure?: boolean; first?: boolean }) => (
  <View style={[s.row, !first && s.rowBorder, { flexDirection: 'column', alignItems: 'stretch', gap: 6 }]}>
    <Text style={{ fontSize: 13, color: C.text2, fontWeight: '600' }}>{title}</Text>
    <TextInput value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={C.text3} secureTextEntry={secure} autoCapitalize="none" autoCorrect={false} style={{ color: C.text, fontSize: 16, paddingVertical: 4 }} accessibilityLabel={title} />
  </View>
);

// ── media rows and cards ──────────────────────────────────────────────────

export const subtitleOf = (i: Item) => i.subtitle || artistNames(i.artists) || i.album?.name || '';

export function openItem(i: Item) {
  switch (i.kind) {
    case 'album': return router.push({ pathname: '/album/[id]', params: { id: i.id } });
    case 'artist': return router.push({ pathname: '/artist/[id]', params: { id: i.id } });
    case 'podcast': return i.id.startsWith('MPSP') ? router.push({ pathname: '/podcast/[id]', params: { id: i.id } }) : router.push({ pathname: '/playlist/[id]', params: { id: i.id } });
    case 'playlist': return i.id.startsWith('MPSP') ? router.push({ pathname: '/podcast/[id]', params: { id: i.id } }) : router.push({ pathname: '/playlist/[id]', params: { id: i.id } });
    case 'mood': return router.push({ pathname: '/mood', params: { id: i.id, params: i.params ?? '', title: i.title } });
    default: return undefined;
  }
}

export function SongRow({ track, index, onPress, onMore, right, active, subtitle }: { track: Track; index?: number; onPress?: () => void; onMore?: () => void; right?: ReactNode; active?: boolean; subtitle?: string }) {
  return (
    <Pressable onPress={onPress} onLongPress={onMore} style={({ pressed }) => [s.songRow, pressed && { opacity: 0.7 }]} accessibilityRole="button" accessibilityLabel={`${track.title}, ${artistNames(track.artists)}`}>
      {index != null ? <Text style={s.index}>{index}</Text> : <Art uri={track.thumb} size={48} radius={8} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '600', color: active ? C.rose : C.text }}>{track.title}</Text>
        <Text numberOfLines={1} style={{ fontSize: 13, color: C.text2, marginTop: 2 }}>{subtitle ?? [artistNames(track.artists), track.duration ? fmtTime(track.duration) : ''].filter(Boolean).join(' · ')}</Text>
      </View>
      {right}
      {onMore ? <IconButton glass={false} name="ellipsis" size={18} color={C.text2} label={tr('More')} onPress={onMore} /> : null}
    </Pressable>
  );
}

export function Card({ item, size = 150, onPress, onLongPress }: { item: Item; size?: number; onPress?: () => void; onLongPress?: () => void }) {
  const round = item.kind === 'artist';
  return (
    <Pressable onPress={onPress ?? (() => openItem(item))} onLongPress={onLongPress} style={({ pressed }) => [{ width: size, opacity: pressed ? 0.75 : 1 }]} accessibilityRole="button" accessibilityLabel={item.title}>
      <Art uri={item.thumb} size={size} radius={14} round={round} />
      <Text numberOfLines={1} style={{ color: C.text, fontSize: 14, fontWeight: '600', marginTop: 6, textAlign: round ? 'center' : 'left' }}>{item.title}</Text>
      <Text numberOfLines={2} style={{ color: C.text2, fontSize: 12, marginTop: 1, textAlign: round ? 'center' : 'left' }}>{subtitleOf(item)}</Text>
    </Pressable>
  );
}

export function MoodTile({ item, color, onPress, width }: { item: Item; color: string; onPress?: () => void; width?: number }) {
  return (
    <Pressable onPress={onPress ?? (() => openItem(item))} style={[s.mood, { backgroundColor: item.color ?? color, width }]} accessibilityRole="button">
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(6,6,10,.28)', borderRadius: 12 }]} />
      <Text numberOfLines={2} style={{ color: C.text, fontWeight: '800', fontSize: 15 }}>{item.title}</Text>
    </Pressable>
  );
}

export const s = StyleSheet.create({
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  chipText: { color: C.text, fontSize: 14, fontWeight: '650' as any },
  btn: { height: 48, borderRadius: 24, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btnText: { fontSize: 16, fontWeight: '700' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, marginTop: 26, marginBottom: 10 },
  groupTitle: { marginLeft: 16, marginBottom: 8, fontSize: 13, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', color: C.roseSoft },
  group: { borderRadius: R.l, backgroundColor: C.card, borderWidth: StyleSheet.hairlineWidth, borderColor: C.cardBorder, overflow: 'hidden' },
  row: { minHeight: 56, paddingVertical: 10, paddingLeft: 16, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.hairline },
  songRow: { height: 62, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  index: { width: 28, textAlign: 'center', color: C.text2, fontSize: 15, fontVariant: ['tabular-nums'] },
  mood: { height: 64, borderRadius: 12, padding: 12, justifyContent: 'flex-end', overflow: 'hidden' },
});
