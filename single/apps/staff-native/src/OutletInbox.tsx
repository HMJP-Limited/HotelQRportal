import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Alert, useLanguage } from './locale';
import { Button, name, s, useWork } from './ui';
import { exchangeReads, mergeInbox, sources } from './inbox';

export function OutletInbox({ switchTo }: { switchTo: (id: string) => void }) {
  const { client, o, online } = useWork();
  const { t } = useLanguage();
  const [all, show] = useState(false);
  const [summary, set] = useState<Record<string, number | null>>({});
  const [sending, busy] = useState(false);
  const outlets = client.outlets.filter(
    (x) => x.propertyId === o.propertyId && sources(client.user, x).length,
  );
  const signature = JSON.stringify(outlets.map((v) => [v.id, sources(client.user, v)]));
  useEffect(() => {
    set({});
    if (!online || !all) return;
    let stopped = false;
    async function load() {
      for (const outlet of outlets) {
        if (stopped || client.closed) return;
        try {
          let count = 0;
          for (const feed of sources(client.user, outlet)) {
            if (stopped || client.closed) return;
            const response = await client.api(feed.path);
            const { entries } = mergeInbox([], feed.type, response.orders ?? response, Date.now());
            const seen = await exchangeReads(entries, feed.type, (body) =>
              client.api('/staff/mobile/inbox/' + outlet.id, body),
            );
            count += entries.filter((row) => !seen.has(row.id)).length;
          }
          if (!stopped) set((prev) => ({ ...prev, [outlet.id]: count }));
        } catch {
          if (!stopped) set((prev) => ({ ...prev, [outlet.id]: null }));
        }
      }
    }
    let busy = false;
    const run = () => {
      if (!busy) {
        busy = true;
        void load().finally(() => {
          busy = false;
        });
      }
    };
    run();
    const timer = setInterval(run, 20000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [signature, online, all, client]);
  async function request() {
    busy(true);
    try {
      const response = await client.api('/staff/mobile/inbox/help/' + o.id, {
        requestId: randomUUID(),
      });
      Alert.alert(
        t('Supervisor alerts'),
        t(
          response.duplicate
            ? 'Already requested'
            : response.accepted
              ? 'Request sent. Await confirmation.'
              : 'No push confirmed. Call the supervisor directly.',
        ),
      );
    } catch {
      Alert.alert(t('Supervisor alerts'), t('No push confirmed. Call the supervisor directly.'));
    } finally {
      busy(false);
    }
  }
  return (
    <View style={s.card}>
      {outlets.length > 1 && (
        <Button
          light
          small
          disabled={!online}
          title={all ? 'Hide details' : 'All outlets'}
          onPress={() => show(!all)}
        />
      )}
      {all &&
        online &&
        outlets.map((x) => (
          <Button
            key={x.id}
            light
            small
            title={
              name(x) +
              ' · ' +
              (summary[x.id] === null
                ? t('Refresh failed')
                : summary[x.id] === undefined
                  ? '…'
                  : summary[x.id] + ' ' + t('unread'))
            }
            onPress={() => {
              show(false);
              switchTo(x.id);
            }}
          />
        ))}
      <Button
        disabled={!online || sending}
        small
        light
        title="Request supervisor assistance"
        onPress={() =>
          Alert.alert(
            t('Request supervisor assistance'),
            name(o) + ' · ' + t('For immediate danger, call emergency services.'),
            [{ text: t('Cancel') }, { text: t('Send'), onPress: () => void request() }],
          )
        }
      />
    </View>
  );
}
