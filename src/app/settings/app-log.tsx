import { Share, View } from 'react-native';
import { useState } from 'react';

import { SettingsPage } from '@/components/settings-page';
import { Text } from '@/components/text';
import { ChipRow, Empty, IconButton } from '@/components/ui';
import { C, Font } from '@/constants/theme';
import { clearLog, useLog, type Level } from '@/lib/log';

import { tr } from '@/lib/i18n';
const COLOR: Record<Level, string> = { I: C.mint, W: '#FFD27A', E: C.danger };
const FILTERS = ['All', 'Warnings', 'Errors'];
const t = (ms: number) => new Date(ms).toTimeString().slice(0, 8);

/** AppLog.dc.html: this session's warnings and errors, kept in memory only. */
export default function AppLog() {
  const entries = useLog((s) => s.entries);
  const [f, setF] = useState('All');
  const shown = entries.filter((e) => f === 'All' || (f === 'Warnings' ? e.level === 'W' : e.level === 'E'));
  const share = () => Share.share({ message: entries.map((e) => `${t(e.at)} ${e.level} ${e.tag}: ${e.msg}`).join('\n') || tr('Empty log') });

  return (
    <SettingsPage
      title={tr('App log')}
      right={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <IconButton name="square.and.arrow.up" label={tr('Share log')} onPress={share} />
          <IconButton name="trash" label={tr('Clear log')} onPress={clearLog} />
        </View>
      }>
      <View style={{ marginHorizontal: -16, marginTop: 12 }}>
        <ChipRow items={FILTERS} active={f} onSelect={setF} />
      </View>
      {shown.length ? (
        shown.map((e, i) => (
          <View key={i} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.hairline, gap: 3 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Text style={{ color: C.text3, fontSize: 12, fontFamily: Font.mono }}>{t(e.at)}</Text>
              <Text style={{ color: COLOR[e.level], fontSize: 12, fontWeight: '800', fontFamily: Font.mono }}>{e.level}</Text>
              <Text style={{ color: C.text2, fontSize: 12, fontWeight: '700' }}>{e.tag}</Text>
            </View>
            <Text style={{ color: C.text, fontSize: 13, fontFamily: Font.mono }} selectable>{e.msg}</Text>
          </View>
        ))
      ) : (
        <Empty icon="checkmark.circle.fill" title={tr('Nothing logged')} body={tr('Warnings and errors from this session appear here. Nothing is uploaded.')} />
      )}
    </SettingsPage>
  );
}
