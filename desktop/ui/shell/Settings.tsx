import { useQuery } from '@tanstack/react-query';

import { LinkRow, SettingGroup, SwitchRow } from '@/components/ui/SettingRow';
import { queryClient } from '@/lib/queryClient';

import { holy } from '../bridge';
import { togglePanel } from './state';
import { useWords } from './words';

interface Choices {
  tray: boolean;
  keys: boolean;
  start: boolean;
  discord?: boolean;
}

const CHOICES = ['computer', 'choices'];

/** Settings that only a computer has. */
export function ComputerSettings() {
  const words = useWords();
  const { data: choices } = useQuery({
    queryKey: CHOICES,
    queryFn: () => holy.ask<Choices>('system:choices'),
  });
  const choose = (name: keyof Choices) => (value: boolean) =>
    void holy
      .ask<Choices>('system:choose', name, value)
      .then((next) => queryClient.setQueryData(CHOICES, next));
  return (
    <SettingGroup title={words.computer}>
      <SwitchRow
        title={words.tray}
        hint={words.trayHint}
        value={choices?.tray ?? true}
        onChange={choose('tray')}
      />
      <SwitchRow title={words.start} value={choices?.start ?? false} onChange={choose('start')} />
      <SwitchRow
        title={words.keys}
        hint={words.keysHint}
        value={choices?.keys ?? true}
        onChange={choose('keys')}
      />
      {choices?.discord !== undefined && (
        <SwitchRow
          title={words.discord}
          hint={words.discordHint}
          value={choices.discord}
          onChange={choose('discord')}
        />
      )}
      <LinkRow title={words.list} onPress={() => togglePanel('keys')} />
    </SettingGroup>
  );
}
