import { router } from 'expo-router';

import { Cap, Note, SettingsPage } from '@/components/settings-page';
import { FieldRow, Group, Row, SwitchRow } from '@/components/ui';
import { DEFAULTS, useSettings } from '@/lib/settings';

import { tr } from '@/lib/i18n';
/** TogetherSettings.dc.html */
export default function TogetherSettings() {
  const s = useSettings();
  const set = s.set;
  return (
    <SettingsPage title={tr('Listen Together')}>
      <Group>
        <SwitchRow first title={tr('Enable Listen Together')} sub={tr('Connects to the relay only while you are in a room')} value={s.togetherEnabled} onChange={(v) => set('togetherEnabled', v)} />
        <Row title={tr('Open rooms')} sub={tr('Create a room or join with a code')} onPress={() => router.push('/together')} />
      </Group>
      <Cap>{tr('YOU')}</Cap>
      <Group>
        <FieldRow first title={tr('Shown to others as')} value={s.togetherName} onChange={(v) => set('togetherName', v)} placeholder={tr('Listener')} />
      </Group>
      <Cap>{tr('CONNECTION')}</Cap>
      <Group>
        <FieldRow first title={tr('Server')} value={s.togetherServer} onChange={(v) => set('togetherServer', v)} placeholder={DEFAULTS.togetherServer} />
        <Row title={tr('Reset to default server')} onPress={() => set('togetherServer', DEFAULTS.togetherServer)} />
      </Group>
      <Note>{tr('The relay sees your display name and what the room plays. It is a community server, not run by this app.')}</Note>
    </SettingsPage>
  );
}
