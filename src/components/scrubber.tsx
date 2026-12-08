import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '@/components/text';

import { C } from '@/constants/theme';
import type { Segment } from '@/lib/services';
import { fmtTime } from '@/lib/types';

import { tr } from '@/lib/i18n';
/**
 * Horizontal slider maths from screen coordinates. `locationX` is relative to whichever child
 * the finger lands on (the knob, the fill), so sliders that used it jumped to 0.
 */
export function useTrack() {
  const [t] = useState(() => {
    type Node = { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;
    let node: Node = null;
    let x = 0;
    let w = 1;
    return {
      measure: (n?: unknown) => { if (n) node = n as Node; node?.measureInWindow?.((nx, _y, nw) => { x = nx; w = nw || 1; }); },
      frac: (pageX: number) => Math.min(1, Math.max(0, (pageX - x) / w)),
    };
  });
  return t;
}

/** Seek bar with SponsorBlock segment marks. Drag or tap to seek. */
export function Scrubber({ position, duration, segments = [], onSeek, center }: { position: number; duration: number; segments?: Segment[]; onSeek: (s: number) => void; center?: ReactNode }) {
  const t = useTrack();
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? position;
  const pct = duration > 0 ? Math.min(1, Math.max(0, shown / duration)) : 0;
  const at = (x: number) => t.frac(x) * duration;

  return (
    <View>
      <View
        onLayout={(e) => t.measure(e.currentTarget)}
        style={{ height: 28, justifyContent: 'center' }}
        onStartShouldSetResponder={() => duration > 0}
        onMoveShouldSetResponder={() => duration > 0}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => { t.measure(e.currentTarget); setDrag(at(e.nativeEvent.pageX)); }}
        onResponderMove={(e) => setDrag(at(e.nativeEvent.pageX))}
        onResponderRelease={(e) => { onSeek(at(e.nativeEvent.pageX)); setDrag(null); }}
        onResponderTerminate={() => setDrag(null)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={tr('Seek')}
        accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(shown), text: tr('{n} of {n2}', { n: fmtTime(shown), n2: fmtTime(duration) }) }}
        onAccessibilityAction={(e) => onSeek(Math.min(duration, Math.max(0, position + (e.nativeEvent.actionName === 'increment' ? 10 : -10))))}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}>
        <View style={{ height: drag != null ? 8 : 5, borderRadius: 4, backgroundColor: 'rgba(255,255,255,.2)', overflow: 'hidden' }}>
          {segments.map((sg, i) => (
            <View key={i} style={{ position: 'absolute', top: 0, bottom: 0, left: `${(sg.start / duration) * 100}%`, width: `${((sg.end - sg.start) / duration) * 100}%`, backgroundColor: 'rgba(61,220,151,.7)' }} />
          ))}
          <View style={{ height: '100%', width: `${pct * 100}%`, backgroundColor: C.text }} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: C.text2, fontSize: 12, fontVariant: ['tabular-nums'] }}>{fmtTime(shown)}</Text>
        {typeof center === 'string' ? <Text style={{ color: C.text3, fontSize: 11, fontWeight: '600', letterSpacing: 0.4 }}>{center}</Text> : center ?? null}
        <Text style={{ color: C.text2, fontSize: 12, fontVariant: ['tabular-nums'] }}>-{fmtTime(Math.max(0, duration - shown))}</Text>
      </View>
    </View>
  );
}
