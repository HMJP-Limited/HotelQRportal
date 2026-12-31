import { turnover, workOptions } from '../../staff/src/lib/turnover';
import React, { useState } from 'react';
import { View } from 'react-native';
import {
  bookingOptions,
  bookingFields,
  type State,
  label,
  options,
  tender,
} from '../../staff/src/lib/hotel-fields';
import { Action, Details, type Input } from './Action';
import { Text, Alert } from './locale';
import { Button, Field, Choice, useWork, useFeed, s } from './ui';

type FromDesk = { action?: { kind: string; booking: string } };
export function HotelControls({ action }: FromDesk) {
  const { o } = useWork();
  const path = '/staff/hotel-controls/' + o.propertyId;
  const [day, pick] = useState(''),
    [date, type] = useState('');
  const { data, status } = useFeed(path + (day ? '?day=' + day : ''), 60000);
  return (
    <>
      <Field label="Review date · YYYY-MM-DD" value={date} onChangeText={type} />
      <View style={s.row}>
        <Button
          small
          title="Review day"
          disabled={!/^\d{4}-\d{2}-\d{2}$/.test(date)}
          onPress={() => pick(date)}
        />
        <Button
          light
          small
          title="Today"
          onPress={() => {
            pick('');
            type('');
          }}
        />
      </View>
      {status}
      {data && <Board action={action} d={data} path={path} key={path + data.day} />}
    </>
  );
}
function Board({ d, path, action }: { d: State; path: string } & FromDesk) {
  const [area, choose] = useState(action ? 'Reservations' : 'Reviews'),
    [kind, select] = useState(action?.kind || ''),
    [limit, more] = useState(15);
  const [floor, setFloor] = useState('');
  const jobs = turnover(d.work, floor);
  const opts = options(d);
  const areas = Array.from(
    new Set([
      'Reviews',
      ...Object.values(d.forms).map((f) => f.area),
      ...(d.work.length ? ['Reservations'] : []),
      'Records',
      'History',
    ]),
  );
  const forms = Object.entries(d.forms).filter(([, x]) => x.area === area);
  const op = forms.some(([k]) => kind === k) ? kind : forms[0]?.[0] || '';
  const f = d.forms[op];
  const reason = { key: 'reason', label: 'Reason for change' };
  function payload(kind: string, values: Record<string, string>, fields: Record<string, string>) {
    const note = values.reason?.trim() || '';
    if (note.length < 5 || note.length > 300) throw Error('Use 5 to 300 characters for the reason');
    return { kind, fields, reason: note, id: values.requestId };
  }
  const fields = f?.fields.split(' ') || [];
  const rows = d.finance?.days[6]?.outlets || [];
  function inputs(key: string): Input[] {
    if (key === 'room' && fields.includes('version'))
      return [{ key, label: 'Room', items: workOptions(d.work, opts.room ?? new Map()) }];
    if (key === 'bookingRevision') return [];
    if (key === 'booking') {
      const items = bookingOptions(d, op);
      const target = action?.kind === op ? action.booking : '';
      const initial = items.some((x) => x.id === target) ? target : '';
      return [
        {
          key,
          label: target && !initial ? 'Booking changed · review current version' : 'Booking',
          items,
          initial,
        },
      ];
    }
    if (key === 'counts')
      return rows.flatMap((x) =>
        tender.map((t) => ({
          key: x.outlet + t,
          label: x.name + ' · ' + label(t) + ' · ' + d.currency,
        })),
      );
    if (key === 'version' || (key === 'day' && op !== 'Attendance')) return [];
    return [
      {
        key,
        label:
          label(key) +
          (['start', 'end', 'day'].includes(key)
            ? ' · YYYY-MM-DD'
            : ['arrival', 'departure'].includes(key)
              ? ' · HH:mm'
              : ''),
        initial: key === 'day' ? d.today : undefined,
        items: opts[key] ? Array.from(opts[key]!, ([id, name]) => ({ id, name })) : undefined,
      },
    ];
  }
  function values(v: Record<string, string>) {
    return Object.fromEntries(
      fields.map((k) => [
        k,
        k === 'counts'
          ? JSON.stringify(
              rows.map((x) => ({
                outlet: x.outlet,
                ...Object.fromEntries(tender.map((t) => [t, v[x.outlet + t]])),
              })),
            )
          : k === 'day' && op !== 'Attendance'
            ? d.day
            : k === 'version'
              ? ''
              : v[k]!,
      ]),
    );
  }
  const records = {
    Staff: d.staff,
    Rooms: d.rooms,
    Housekeeping: d.work,
    Bookings: d.bookings,
    Expenses: d.expenses,
    Controls: d.controls,
    Periods: d.periods,
    Retention: d.retention,
    ...d.finance,
  };
  const selected = Object.keys(records).includes(kind) ? kind : 'Staff';
  const list = records[selected as keyof typeof records];
  const result = (r: { message: string }) => Alert.alert('Hotel controls', r.message);
  return (
    <>
      <Text style={s.cap}>
        {d.day} · {d.currency} · {d.queue.filter((t) => t.canDecide).length} awaiting review
      </Text>
      <Choice
        label="Workspace"
        items={areas.map((id) => ({ id, name: id }))}
        set={(v) => {
          choose(v);
          select('');
          more(15);
        }}
        value={area}
      />
      {area === 'Reservations' && (jobs.floors.length > 0 || !!floor) && (
        <View style={s.card}>
          <Text style={s.h}>Room turnover</Text>
          <Choice
            label="Floor"
            items={[{ id: '', name: 'All floors' }, ...jobs.floors.map((id) => ({ id, name: id }))]}
            set={setFloor}
            value={floor}
          />
          <Text style={s.cap}>{jobs.summary}</Text>
          {jobs.rows.map((w) => (
            <View key={w.room} style={s.card}>
              <Text style={s.h}>
                Room {w.number} · Floor {w.floor} · {w.category}
              </Text>
              <Text style={s.text}>
                {w.state} · {w.age}
              </Text>
              <Text style={s.text}>
                Due in {w.arrival} · {w.setup}
              </Text>
              {!!w.alerts && <Text style={s.cap}>{w.alerts}</Text>}
            </View>
          ))}
        </View>
      )}
      {f && (
        <>
          <Choice
            label="Action"
            items={forms.map(([id, x]) => ({ id, name: x.title }))}
            set={select}
            value={op}
          />
          <Text style={s.text}>{f.hint}</Text>
          <Action
            key={op}
            title={f.title}
            fields={[...fields.flatMap(inputs), reason]}
            path={path}
            body={(v) => payload(op, v, bookingFields(values(v)))}
            after={result}
          />
          <Details data={d.controls.filter((x) => x.kind === op)} currency={d.currency} />
        </>
      )}
      {area === 'Reviews' && (
        <>
          {!d.queue.length && <Text style={s.small}>No pending reviews</Text>}
          {d.queue.slice(0, limit).map((t) => (
            <View key={t.id} style={s.card}>
              <Text style={s.h}>
                {t.kind} · {t.state}
              </Text>
              <Details data={t} currency={d.currency} />
              {(t.canWithdraw ? ['Withdraw'] : t.canDecide ? ['Approve', 'Reject'] : []).map(
                (k) => (
                  <Action
                    key={k}
                    title={k === 'Approve' && t.policy.two === 'yes' && !t.endorser ? 'Endorse' : k}
                    danger={k !== 'Approve'}
                    path={path}
                    fields={[reason]}
                    body={(v) => payload(k, v, { ticket: t.id })}
                    after={result}
                  />
                ),
              )}
            </View>
          ))}
        </>
      )}
      {area === 'Records' && (
        <>
          <Choice
            label="Records"
            items={Object.keys(records).map((id) => ({ id, name: label(id) }))}
            value={selected}
            set={(v) => {
              select(v);
              more(15);
            }}
          />
          <Details data={Array.isArray(list) ? list.slice(0, limit) : list} currency={d.currency} />
        </>
      )}
      {area === 'History' && <Details data={d.evidence.slice(0, limit)} currency={d.currency} />}
      {limit <
        (area === 'Reviews'
          ? d.queue.length
          : area === 'History'
            ? d.evidence.length
            : area === 'Records' && Array.isArray(list)
              ? list.length
              : 0) && <Button light title="Show more" onPress={() => more(limit + 15)} />}
    </>
  );
}
