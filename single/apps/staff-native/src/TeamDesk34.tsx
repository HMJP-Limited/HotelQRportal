import React, { useState } from 'react';
import { View } from 'react-native';
import { Action, type Input } from './Action';
import { Text } from './locale';
import { Button, Field, s, pretty, useFeed, useWork } from './ui';
import { teamChange } from './teams34';
import type { DeskData, DeskName, DeskRow } from '../../../packages/contracts/src/team-desks';
function fields(r: DeskRow, k: string): Input[] {
  if (k === 'route')
    return [{ key: 'team', items: r.teams?.map((id) => ({ id, name: pretty(id) })) }];
  if (k === 'assign')
    return [
      {
        key: 'assignee',
        items: [{ id: '', name: 'Unassigned' }, ...(r.choices ?? [])],
        initial: r.choices?.some((c) => c.id === r.previous) ? r.previous : '',
        optional: true,
      },
    ];
  if (k === 'escalate') return [];
  return [{ key: 'note', optional: !['comment', 'resolve', 'reopen', 'decline'].includes(k) }];
}
export function TeamDesk({
  id,
  open,
  available,
}: {
  id: DeskName;
  open: (s: string) => void;
  available: (s: string) => boolean;
}) {
  const { o, client, go, access, online } = useWork();
  const [q, search] = useState(''),
    [focus, toggle] = useState(false),
    [limit, more] = useState(20);
  const path = '/staff/desks/' + o.propertyId + '/' + id;
  const feed = useFeed(online ? path : '', 30000);
  const data: DeskData = feed.data;
  if (!online || !data || data.mine !== client.user.id) return feed.status;
  const outlet = o.id;
  const visible = data.outlets.some((v) => v.id === outlet);
  const rows = data.rows.filter(
    (r) =>
      (!r.outletId || r.outletId === outlet) &&
      (!focus || r.urgent || r.status === 'unread') &&
      [r.kind, r.title, r.detail, r.who, r.status]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const unread = rows.filter((r) => r.status === 'unread').map((r) => r.id);
  const products = data.products?.[outlet] ?? [];
  const note = { key: 'note', label: 'Note · at least 3 characters' };
  const request = (v: Record<string, any>) => ({ outlet, request: v.requestId, note: v.note });
  return (
    <>
      {feed.status}
      <Text style={s.cap}>
        {o.nameI18n.en} · {data.zone}
      </Text>
      {visible && id === 'shift-handover' && (
        <Action
          path={path}
          title="Share handover"
          fields={[
            'title',
            note,
            {
              key: 'assignee',
              items: [{ id: '', name: 'Whole team' }, ...(data.people?.[outlet] ?? [])],
              optional: true,
            },
            { key: 'priority', options: ['Normal', 'Urgent'], initial: 'Normal' },
          ]}
          body={(v) => ({
            ...request(v),
            action: 'handover',
            title: v.title,
            assignee: v.assignee || undefined,
            urgent: v.priority === 'Urgent',
          })}
        />
      )}
      {visible &&
        id === 'stock-requests' &&
        (products.length ? (
          <Action
            title="Request supplies"
            path={path}
            fields={[
              { key: 'item', items: products },
              { key: 'qty', label: 'Quantity', initial: '1' },
              note,
            ]}
            body={(v) => ({ ...request(v), action: 'supply', item: v.item, qty: Number(v.qty) })}
          />
        ) : (
          <Text style={s.text}>No tracked products available</Text>
        ))}
      {visible && id === 'my-shifts' && (
        <>
          <Action
            title="Share availability"
            path={path}
            fields={[
              { key: 'mode', options: ['available', 'unavailable'], initial: 'available' },
              { key: 'start', localPicker: true, initial: data.today + ' 08:00' },
              { key: 'end', localPicker: true, initial: data.today + ' 16:00' },
              note,
            ]}
            body={(v) => ({
              ...request(v),
              action: v.mode,
              start: v.start.replace(' ', 'T'),
              end: v.end.replace(' ', 'T'),
            })}
          />
          {data.shifts
            ?.filter((r) => r.outletId === outlet && r.people.length)
            .map((r) => (
              <Action
                key={r.id}
                title={'Request cover · ' + r.name}
                path={path}
                fields={[{ key: 'assignee', items: r.people }, note]}
                body={(v) => ({ ...request(v), action: 'swap', shift: r.id, assignee: v.assignee })}
              />
            ))}
        </>
      )}
      <Field
        label="Search records"
        value={q}
        onChangeText={(v) => {
          search(v);
          more(20);
        }}
      />
      <View style={s.row}>
        <Button
          small
          light={!focus}
          title={id === 'notifications' ? 'Unread' : 'Urgent'}
          onPress={() => toggle(!focus)}
        />
        {id === 'notifications' && !!unread.length && (
          <Action
            title={'Mark as read · ' + Math.min(800, unread.length)}
            path={path}
            body={{ action: 'read', ids: unread.slice(0, 800) }}
          />
        )}
      </View>
      <Text style={s.small}>{rows.length} results</Text>
      {rows.slice(0, limit).map((r) => {
        const route = r.href?.split('?')[0],
          workspace =
            route === '/my-shifts'
              ? 'Availability and cover'
              : route === '/shift-handover'
                ? 'Shift handover'
                : route === '/breakfast'
                  ? 'Breakfast'
                  : route === '/management/stock-documents'
                    ? 'Store & inventory'
                    : undefined;
        return (
          <View key={r.kind + r.id} style={s.card}>
            <Text style={s.cap}>
              {r.kind} · {r.status}
              {r.urgent ? ' · Urgent' : ''}
            </Text>
            <Text style={s.h}>{r.title}</Text>
            <Text style={s.text}>{r.detail}</Text>
            <Text style={s.small}>
              {r.who} · {new Date(r.at).toLocaleString(undefined, { timeZone: data.zone })}
            </Text>
            {r.history?.map((h, i) => (
              <Text style={s.small} key={i}>
                {new Date(h.at).toLocaleString(undefined, { timeZone: data.zone })} · {h.name} ·{' '}
                {pretty(h.action)} · {h.note}
              </Text>
            ))}
            <View style={s.row}>
              {visible &&
                r.outletId === outlet &&
                r.commands?.map((k) => (
                  <Action
                    key={k + ':' + r.revision + ':' + r.previous}
                    path={path}
                    title={pretty(k)}
                    fields={fields(r, k)}
                    warning={r.title}
                    body={(v) => teamChange(r, k, outlet, v)}
                  />
                ))}
              {id === 'notifications' && r.status === 'unread' && (
                <Action title="Mark as read" path={path} body={{ action: 'read', ids: [r.id] }} />
              )}
              {workspace && available(workspace) ? (
                <Button small light title={workspace} onPress={() => open(workspace)} />
              ) : route && access.pages.some((p) => p.to === route) ? (
                <Button
                  small
                  light
                  title="Open workspace"
                  onPress={() => {
                    open('');
                    go(route);
                  }}
                />
              ) : null}
            </View>
          </View>
        );
      })}
      {rows.length > limit && <Button title="Show more" onPress={() => more(limit + 20)} />}
    </>
  );
}
