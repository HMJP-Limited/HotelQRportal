import React, { useEffect, useState, useRef } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { Text, Alert } from './locale';
import { Button, Field, Choice, s, useWork, useFeed, pretty } from './ui';
import { Action } from './Action';
import { type SplitTicket } from './pilot31';
import { playTone, toneFor } from './tones';
const next: Record<string, string> = { waiting: 'accept', accepted: 'prepare', preparing: 'ready' };
export function useReceiver() {
  const { client, o, online, refresh, access } = useWork();
  const root = '/staff/pos-operations/' + o.propertyId + '/tickets';
  const feed = useFeed(
    online &&
      (access.task('split.food', 'split.drinks') ||
        access.has(
          'manager',
          'kitchen',
          'bar',
          'property_admin',
          'waiter',
          'cashier',
          'runner',
          'front_desk',
        ))
      ? root + '?receiver=' + o.id
      : '',
    10000,
  );
  const list: SplitTicket[] = (feed.data?.tickets || []).filter(
    (t: SplitTicket) => t.destination === o.id || t.source === o.id,
  );
  const [auto, set] = useState(!!client.read(o, 'auto-split'));
  const [warning, warn] = useState('');
  const prev = useRef<Set<string> | null>(null),
    attempted = useRef(new Set<string>());
  useEffect(() => {
    if (!feed.data?.enabled || !online) return;
    const key = (t: SplitTicket) => t.id + ':' + t.revision;
    const active = list.filter((t) => t.destination === o.id && t.work);
    if (prev.current && active.some((t) => t.stage === 'waiting' && !prev.current?.has(key(t))))
      playTone(toneFor(client.user.id), client.user.id);
    prev.current = new Set(active.map(key));
    if (!auto) return;
    let stop = false;
    void (async () => {
      for (const t of active) {
        if (stop) return;
        if (!t.auto || t.print_state !== 'pending' || attempted.current.has(key(t))) continue;
        attempted.current.add(key(t));
        try {
          await client.print(o, () => client.splitPrint(o, t, true));
          refresh();
        } catch {
          if (!stop) warn('Check ticket ' + t.number + ' and printer before retrying.');
        }
      }
    })();
    return () => {
      stop = true;
    };
  }, [feed.data, online, auto, client, o.id]);
  return {
    root,
    list,
    enabled: !!feed.data?.enabled,
    status: feed.status,
    auto,
    warning,
    change: () => {
      client.save(o, 'auto-split', !auto);
      set(!auto);
    },
  };
}
export function SplitBoard({ board: b }: { board: ReturnType<typeof useReceiver> }) {
  const { o, client, refresh } = useWork(),
    { width } = useWindowDimensions(),
    [query, find] = useState(''),
    [day, date] = useState(''),
    [direction, choose] = useState('all'),
    [stage, filter] = useState(''),
    [grid, set] = useState(client.read(o, 'split-grid') !== false);
  const past = useFeed(
    /^\d{4}-\d\d-\d\d$/.test(day) ? b.root + '?receiver=' + o.id + '&day=' + day : '',
  );
  const tickets: SplitTicket[] = day ? (past.data?.tickets ?? []) : b.list;
  return (
    <>
      <Text style={s.h}>Receiver · {o.nameI18n.en}</Text>
      {b.status}
      <Button
        light
        title={b.auto ? 'Disable automatic tickets' : 'Enable automatic tickets'}
        onPress={b.change}
      />
      <Text style={s.small}>
        Automatic printing requires an assigned silent printer. Keep the station open.
      </Text>
      {!!b.warning && <Text style={s.text}>{b.warning}</Text>}
      <Field label="History · YYYY-MM-DD · blank for live" value={day} onChangeText={date} />
      {day ? (
        <>
          <Text style={s.small}>History is read only. Automatic printing follows live orders.</Text>
          {past.status}
        </>
      ) : null}
      <Choice
        label="Direction"
        value={direction}
        set={choose}
        items={['all', 'incoming', 'outgoing'].map((id) => ({ id, name: pretty(id) }))}
      />
      <Field label="Find ticket, item or destination" value={query} onChangeText={find} />
      <Choice
        label="Stage"
        value={stage}
        set={filter}
        items={['', 'waiting', 'accepted', 'preparing', 'ready', 'issue', 'cancelled'].map(
          (id) => ({ id, name: id ? pretty(id) : 'All stages' }),
        )}
      />
      <Button
        light
        small
        title={grid ? 'Use list' : 'Use grid'}
        onPress={() => {
          set(!grid);
          client.save(o, 'split-grid', !grid);
        }}
      />
      <View style={s.row}>
        {tickets
          .filter((t) =>
            direction === 'incoming'
              ? t.destination === o.id
              : direction === 'outgoing'
                ? t.source === o.id
                : t.source === o.id || t.destination === o.id,
          )
          .filter(
            (t) =>
              (!stage || stage === t.stage) &&
              [
                t.number,
                t.dailyNumber,
                t.location,
                t.origin,
                t.receiving,
                ...t.lines.map((l) => l.name),
              ]
                .join(' ')
                .toLowerCase()
                .includes(query.toLowerCase()),
          )
          .map((t) => (
            <Ticket
              key={t.id + ':' + t.revision}
              t={day ? { ...t, work: false } : t}
              root={b.root}
              grid={grid && width >= 540}
              done={refresh}
            />
          ))}
      </View>
    </>
  );
}
function Ticket({
  t,
  root,
  grid,
  done,
}: {
  t: SplitTicket;
  root: string;
  grid: boolean;
  done: () => void;
}) {
  const { client, o } = useWork(),
    [reason, enter] = useState(''),
    copy = t.print_state !== 'pending',
    path = root + '/' + t.id;
  const action = (op: string, need = false) => (
    <Action
      title={pretty(op)}
      path={path}
      fields={need ? ['reason'] : []}
      body={{ action: op, revision: t.revision }}
    />
  );
  return (
    <View style={[s.card, { width: grid ? '47%' : '100%' }]}>
      <Text style={s.h}>
        {t.number} · {t.dailyNumber} · v{t.revision}
      </Text>
      <Text style={s.text}>
        {t.origin} → {t.receiving} · {t.location}
      </Text>
      <Text style={s.h}>
        {pretty(t.section)} · {pretty(t.stage)}
      </Text>
      {t.delta?.map((d, i) => (
        <Text key={i} style={s.h}>
          {d}
        </Text>
      ))}
      {t.lines.map((l, i) => (
        <Text key={i} style={s.text}>
          {[
            l.qty + ' × ' + l.name,
            ...l.options,
            l.notes,
            ...l.allergens.map((a) => 'Allergy · ' + a),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      ))}
      <Text style={s.small}>
        {t.issue} · Print {pretty(t.print_state)}
      </Text>
      {t.work && o.id === t.destination && (
        <>
          {next[t.stage] && (
            <View style={s.row}>
              {action(next[t.stage]!)}
              {action('issue', true)}
            </View>
          )}
          {t.manage && t.stage === 'issue' && action('reset', true)}
          {copy && (
            <Field
              label="Check output first · reason for reprint"
              value={reason}
              onChangeText={enter}
            />
          )}
          <Button
            title={copy ? 'Print marked copy' : 'Print ticket'}
            onPress={async () => {
              try {
                await client.print(o, () => client.splitPrint(o, t, false, reason));
                Alert.alert('Submitted · check paper');
              } finally {
                done();
              }
            }}
          />
        </>
      )}
    </View>
  );
}
