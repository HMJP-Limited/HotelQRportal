import { Text } from './locale';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLanguage } from './locale';
import { Button, Choice, name, s, useWork, useFeed } from './ui';
import { type Alerts } from './alerts';
export function Supervisor({ alerts, settings = false }: { alerts: Alerts; settings?: boolean }) {
  const { o, online } = useWork();
  const { t } = useLanguage();
  const [expanded, show] = useState(false);
  const history = useFeed(
    expanded && alerts.supervisor ? '/staff/mobile/inbox/history/' + o.id : '',
    15000,
  );
  const state = alerts.supervision;
  const [value, set] = useState('');
  useEffect(() => set(''), [o.id, state?.minutes]);
  if (!alerts.supervisor) return null;
  if (online && alerts.supervisionFailed)
    return (
      <View style={s.card}>
        <Text style={s.small}>Could not load supervisor alerts</Text>
        <Button small light title="Retry" disabled={alerts.busy} onPress={alerts.refresh} />
      </View>
    );
  if (!state || !online)
    return (
      <Text style={s.small}>
        {t(online ? 'Checking supervisor alerts…' : 'Connect to review supervisor alerts')}
      </Text>
    );
  const labels = {
    placed: 'Unaccepted orders',
    ready: 'Waiting for collection',
    payment: 'Payments awaiting review',
  };

  return (
    <View style={s.card}>
      <Text style={s.h}>{t('Supervisor alerts')}</Text>
      <Text verbatim style={s.small}>
        {name(o)}
      </Text>
      {settings ? (
        <>
          <Choice
            label="Escalate unread work after"
            items={[
              { id: '0', name: t('Off') },
              ...[2, 5, 10, 15].map((n) => ({ id: String(n), name: n + ' ' + t('min') })),
            ]}
            value={value || String(state.minutes)}
            set={set}
          />
          <Text style={s.small}>
            {t(
              'Applies to this outlet for all supervisors. Enable alerts on each phone to receive push notifications.',
            )}
          </Text>
          <Button
            title="Save outlet alert settings"
            disabled={!value || Number(value) === state.minutes}
            onPress={async () => {
              await alerts.updateReview({ minutes: Number(value) });
              set('');
            }}
          />
        </>
      ) : (
        <>
          {state.help?.map((item) => (
            <View key={item.id} style={s.card}>
              <Text style={s.h}>Assistance requested</Text>
              <Text verbatim style={s.text}>
                {item.name} · {new Date(item.createdAt).toLocaleTimeString()}
              </Text>
              <Button
                small
                title="Acknowledge for team"
                onPress={() => alerts.updateReview({ ack: item.id })}
              />
            </View>
          ))}
          <Button
            light
            small
            title={expanded ? 'Hide details' : 'Escalation history'}
            onPress={() => show(!expanded)}
          />
          {expanded && history.status}
          {expanded &&
            history.data?.map((row: any) => (
              <Text key={row.id} style={s.small}>
                {new Date(row.createdAt).toLocaleString()} ·{' '}
                {t(
                  row.action === 'mobile.help'
                    ? 'Assistance requested'
                    : row.action === 'mobile.help.ack'
                      ? 'Acknowledged'
                      : row.action === 'mobile.supervisor.policy'
                        ? 'Alert settings'
                        : 'Reviewed',
                )}{' '}
                {row.after?.kind ? t(labels[row.after.kind as keyof typeof labels]) : ''}
              </Text>
            ))}
          {state.counts.map((row) => (
            <View key={row.kind} style={s.row}>
              <Text style={[s.text, s.fill]}>
                {t(labels[row.kind])} · {row.count}
              </Text>
              <Button
                small
                light
                title="Reviewed"
                onPress={() => alerts.updateReview({ kind: row.kind, through: row.through })}
              />
            </View>
          ))}
          <Text style={s.small}>
            {t('Review clears your reminder only. It does not change orders or payments.')}
          </Text>
        </>
      )}
    </View>
  );
}
