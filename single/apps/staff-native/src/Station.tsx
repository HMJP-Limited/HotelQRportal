import React, { useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Text } from './locale';
import { s, Button, Tabs, Field, useFeed, useWork, red } from './ui';

export const station = (id: string) => '/staff/mobile/station/' + id;
type Entry = {
  id: string;
  targetId: string;
  operator: string;
  createdAt: string;
  after: {
    type: string;
    status?: string;
    note?: string;
    score?: number;
    opening?: boolean;
    due?: number;
  };
};
export function Station() {
  const { client, o, online, refresh } = useWork();
  const path = station(o.id);
  const { data, status } = useFeed(online ? path : '', 15000);
  const [note, write] = useState(''),
    [number, enter] = useState(''),
    [search, find] = useState(''),
    [history, toggle] = useState(false);
  const [filter, select] = useState('all');
  const timeline = useFeed(
    data?.lead && search ? path + '/timeline/' + encodeURIComponent(search) : '',
  );
  const rows: Entry[] = (data?.rows ?? []).filter((r: Entry) => r.after.type !== 'stocktake');
  const open = rows.filter(
    (r, i) =>
      rows.findIndex((x) => x.targetId === r.targetId && x.after.type === r.after.type) === i &&
      r.after.status &&
      r.after.status !== 'resolved',
  );
  const overdue = open.filter((r) => r.after.due && r.after.due < Date.now());
  const submit = async (status: string, r?: Entry) => {
    await client.api(path, {
      type: r?.after.type ?? 'incident',
      note,
      status,
      id: r?.targetId ?? Crypto.randomUUID(),
      previous: r?.id ?? null,
    });
    write('');
    refresh();
  };
  const disabled = !online || note.trim().length < 3;
  return (
    <View style={s.card}>
      <Text style={s.h}>Team tasks</Text>
      {status}
      {!online && <Text style={s.small}>Reconnect to review shared work.</Text>}
      <Field label="Incident or follow-up note" value={note} onChangeText={write} maxLength={280} />
      <Text style={s.small}>
        Leave out guest and payment details. Use this note to report a fault or update a task below.
      </Text>
      <Button
        title="Report equipment incident"
        disabled={disabled}
        onPress={() => submit('open')}
      />
      <Button
        light
        title={history ? 'Open tasks' : 'Station history'}
        onPress={() => {
          select('all');
          toggle(!history);
        }}
      />
      <Tabs
        value={filter}
        set={select}
        items={{
          all: 'All tasks',
          incident: 'Equipment',
          settlement: 'Settlements',
          ...(!history ? { due: 'Overdue · ' + overdue.length } : {}),
        }}
      />
      {(history ? rows : open)
        .filter(
          (r) =>
            filter === 'all' ||
            r.after.type === filter ||
            (!history && filter === 'due' && overdue.includes(r)),
        )
        .map((r) => (
          <View key={r.id} style={s.card}>
            <Text style={s.h}>
              {r.after.type} ·{' '}
              {r.after.status ??
                (r.after.score !== undefined
                  ? r.after.score + '/5'
                  : r.after.opening
                    ? 'Opening'
                    : 'Handover')}
            </Text>
            <Text verbatim style={s.small}>
              {r.operator} · {new Date(r.createdAt).toLocaleString()} · #{r.targetId.slice(-8)}
            </Text>
            {!!r.after.note && (
              <Text verbatim style={s.text}>
                {r.after.note}
              </Text>
            )}
            {!history && !!r.after.due && (
              <Text style={[s.small, Date.now() > r.after.due && { color: red }]}>
                Due · {new Date(r.after.due).toLocaleString()}
              </Text>
            )}
            {!history && data.lead && (
              <View style={s.row}>
                <Button
                  small
                  light
                  title="Take responsibility"
                  disabled={disabled}
                  onPress={() => submit('assigned', r)}
                />
                <Button
                  small
                  title="Resolve with note"
                  disabled={disabled}
                  onPress={() => submit('resolved', r)}
                />
              </View>
            )}
          </View>
        ))}
      {!history && !open.length && data && <Text style={s.small}>No open tasks</Text>}
      {data?.lead && (
        <>
          <Field label="Order number" value={number} maxLength={80} onChangeText={enter} />
          <Button
            title="Order activity timeline"
            disabled={!number.trim()}
            onPress={() => find(number.trim().replace(/^#/, ''))}
          />
          {timeline.status}
          {timeline.data?.map((row: any, i: number) => (
            <Text key={i} style={s.text}>
              {new Date(row.at).toLocaleString()} · {row.event} · {row.by ?? ''}
            </Text>
          ))}
        </>
      )}
    </View>
  );
}
