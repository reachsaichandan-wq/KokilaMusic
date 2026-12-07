import { router } from 'expo-router';

import { Cap, Note, SettingsPage } from '@/components/settings-page';
import { FieldRow, Group, Row, SwitchRow } from '@/components/ui';
import { DEFAULTS, useSettings } from '@/lib/settings';

/** TogetherSettings.dc.html */
export default function TogetherSettings() {
  const s = useSettings();
  const set = s.set;
  return (
    <SettingsPage title="Listen Together">
      <Group>
        <SwitchRow first title="Enable Listen Together" sub="Connects to the relay only while you are in a room" value={s.togetherEnabled} onChange={(v) => set('togetherEnabled', v)} />
        <Row title="Open rooms" sub="Create a room or join with a code" onPress={() => router.push('/together')} />
      </Group>
      <Cap>YOU</Cap>
      <Group>
        <FieldRow first title="Shown to others as" value={s.togetherName} onChange={(v) => set('togetherName', v)} placeholder="Listener" />
      </Group>
      <Cap>CONNECTION</Cap>
      <Group>
        <FieldRow first title="Server" value={s.togetherServer} onChange={(v) => set('togetherServer', v)} placeholder={DEFAULTS.togetherServer} />
        <Row title="Reset to default server" onPress={() => set('togetherServer', DEFAULTS.togetherServer)} />
      </Group>
      <Note>The relay sees your display name and what the room plays. It is a community server, not run by this app.</Note>
    </SettingsPage>
  );
}
