import { randomUUID } from 'expo-crypto';
import React, { useState } from 'react';
import { View } from 'react-native';
import { Text, Alert } from './locale';
import { fromByteArray } from 'base64-js';
import { Button, Choice, Field, s, useFeed, useWork, money, pretty } from './ui';
import { Action, type Input } from './Action';

import { paymentNames } from './pilot31';

export function ReportSlip({ lines }: { lines: string[] }) {
  const { o, client } = useWork();
  return (
    <Button
      title="Print summary"
      light
      onPress={() =>
        client.print(o, async () => {
          const result = await client.templateOutput(
            o,
            'receipt',
            'Summary ' + randomUUID(),
            'summary',
            async () =>
              (await import('./templates')).summary(
                lines.filter((l) => l !== o.nameI18n.en && l !== client.user.name),
              ),
          );
          Alert.alert(result, 'Check the paper before printing again.');
        })
      }
    />
  );
}
export function Breakfast() {
  const { o, client, online } = useWork(),
    [day, date] = useState(''),
    [q, search] = useState(''),
    [from, first] = useState(''),
    [through, last] = useState(''),
    [filter, pickFilter] = useState('all'),
    [queue, setQueue] = useState('all'),
    [tab, show] = useState('register'),
    [id, select] = useState('');
  const path = '/staff/breakfast/' + o.propertyId,
    { data: b, status } = useFeed(
      online && (!day || /^\d{4}-\d\d-\d\d$/.test(day)) ? path + (day ? '?day=' + day : '') : '',
      15000,
    );
  if (!b?.rights.view)
    return (
      <>
        <Field label="Service day · blank for today" value={day} onChangeText={date} />
        {status}
      </>
    );
  const a = b.rights,
    p = b.policy,
    past = b.day !== b.today;
  async function report(kind: string, share = false) {
    const end = through || from;
    if (kind && (!/^\d{4}-\d\d-\d\d$/.test(from) || !/^\d{4}-\d\d-\d\d$/.test(end) || end < from))
      throw Error('Enter a valid date range');
    const d = await client.api(
      kind ? path + '/' + kind + '?from=' + from + '&through=' + end : path + '?day=' + b.day,
    );
    const out = client.outlets.find(
      (x) => x.propertyId === o.propertyId && x.id === d.reportOutlet,
    );
    const { breakfastPdf } = await import('../../staff/src/desktop/breakfast-document');
    const pdf = await breakfastPdf({ ...d, title: 'Breakfast report' }, client.user.name);
    const uri = 'data:application/pdf;base64,' + fromByteArray(new Uint8Array(pdf));
    if (share) return client.output(uri, true);
    if (!out) throw Error('Check the assigned breakfast report outlet');
    await client.print(out, async () =>
      Alert.alert(
        await client.stationOutput(
          out,
          'receipt',
          'Breakfast ' + randomUUID(),
          async () => uri,
          false,
          d.paper,
        ),
      ),
    );
  }
  const tabs = [
    'register',
    a.prepare && 'kitchen',
    a.delivery && 'delivery',
    (a.financial || a.payment) && 'receipts',
    a.reports && 'summary',
  ].filter(Boolean) as string[];
  const people = b.rooms.flatMap((room: any) => room.people || []);
  const counts = ['waiting', 'pending', 'requested', 'ready', 'served', 'declined', 'missed'].map(
    (k) => pretty(k) + ' · ' + people.filter((i: any) => i.status === k).length,
  );
  const summary = [b.propertyName, 'BREAKFAST ' + b.day, b.closedAt ? 'Closed' : 'Open', ...counts];
  if (a.financial)
    summary.push(
      'Billed ' +
        money(
          b.bills.reduce(
            (n: number, i: any) =>
              n + (['expired', 'cancelled', 'voided'].includes(i.status) ? 0 : i.total),
            0,
          ),
        ),
      'Outstanding ' +
        money(
          b.bills.reduce(
            (n: number, i: any) =>
              n + (['expired', 'cancelled', 'voided'].includes(i.status) ? 0 : i.due),
            0,
          ),
        ),
    );
  return (
    <>
      <Text style={s.h}>
        {b.day} · {b.closedAt ? 'Closed' : p.start + ' – ' + p.end} · {b.zone}
      </Text>
      <Field
        label="Service day · blank for today"
        value={day}
        onChangeText={(v) => {
          date(v);
          select('');
        }}
      />
      <View style={s.row}>
        {tabs.map((k) => (
          <Button
            small
            light={k !== tab}
            key={k}
            title={pretty(k)}
            onPress={() => {
              show(k);
              select('');
              search('');
            }}
          />
        ))}
      </View>
      {tab === 'register' && b.day < b.today && b.canAmendHistory && a.correct && a.requests && (
        <PastRooms key={b.day + ':' + b.policy.revision} b={b} path={path} />
      )}
      {tab === 'summary' && a.reports ? (
        <View style={s.card}>
          {summary.map((line) => (
            <Text key={line} style={s.text}>
              {line}
            </Text>
          ))}
          <ReportSlip lines={summary} />
          <Field label="From · YYYY-MM-DD" value={from} onChangeText={first} />
          <Field label="Through · YYYY-MM-DD" value={through} onChangeText={last} />
          {['', 'report', 'exceptions'].map((kind) => (
            <View style={s.row} key={kind}>
              <Button
                small
                title={
                  kind === 'exceptions'
                    ? 'Print exception audit'
                    : kind
                      ? 'Print period'
                      : 'Print full day'
                }
                onPress={() => report(kind)}
              />
              <Button small light title="Share PDF" onPress={() => report(kind, true)} />
            </View>
          ))}
        </View>
      ) : (
        <Field label="Room, guest or bill" value={q} onChangeText={search} />
      )}
      {tab === 'register' && a.close && !past && (
        <Action
          title={b.closedAt ? 'Reopen breakfast' : 'Close breakfast'}
          fields={['reason']}
          body={{ day: b.day, closed: !b.closedAt }}
          path={path + '/close'}
        />
      )}
      {tab === 'receipts' && (
        <Choice
          label="Receipt filter"
          value={filter}
          set={pickFilter}
          items={[
            'all',
            'due',
            'settled',
            'cancelled',
            ...new Set<string>(b.bills.map((v: any) => v.method)),
          ].map((id) => ({ id, name: paymentNames[id] || pretty(id) }))}
        />
      )}
      {tab === 'receipts' &&
        (a.payment || a.financial) &&
        b.bills.map((v: any) => {
          const room = b.rooms.find((room: any) =>
            room.people?.some((g: any) => g.orderId === v.id),
          );
          if (
            ![
              room?.number,
              v.number,
              v.dailyNumber,
              ...(room?.people ?? [])
                .filter((g: any) => g.orderId === v.id)
                .map((g: any) => g.guest),
            ]
              .join(' ')
              .toLowerCase()
              .includes(q.toLowerCase())
          )
            return null;
          const target = client.outlets.find(
            (x) => x.id === v.outletId && x.propertyId === o.propertyId,
          );
          const active = !['cancelled', 'expired', 'voided'].includes(v.status);
          if (
            !['all', v.method, active ? (v.due ? 'due' : 'settled') : 'cancelled'].includes(filter)
          )
            return null;
          return (
            <View style={s.card} key={v.id}>
              <Text style={s.h}>
                Room {room?.number} · {v.number}
              </Text>
              <Text style={s.text}>
                {paymentNames[v.method]} · {money(v.total)} · Due {money(v.due)} ·{' '}
                {pretty(v.status)}
              </Text>
              {active && target && (
                <Button
                  light
                  title={v.due ? 'Print bill' : 'Print receipt'}
                  onPress={() =>
                    client.print(target, () =>
                      client.issue(target, v.number, v.due ? 'check' : 'sales', 'print'),
                    )
                  }
                />
              )}
              {active &&
                a.payment &&
                v.due > 0 &&
                v.outletId === o.id &&
                !b.closedAt &&
                !(p.independentPayment && v.ownDelivery) && (
                  <Action
                    path={
                      '/staff/outlets/' + o.id + '/manual-payments/' + v.id + '/breakfast-confirm'
                    }
                    fields={['reference', 'amountMinor']}
                    warning="Verify the credit or terminal slip before confirming"
                    title="Confirm payment"
                    body={(f) => {
                      if (f.amountMinor !== v.due) throw Error('Amount must match balance');
                      return {
                        expectedMethod: v.method,
                        amountMinor: v.due,
                        reference: f.reference,
                      };
                    }}
                  />
                )}
            </View>
          );
        })}
      {tab === 'register' && (
        <Choice
          label="Room queue"
          value={queue}
          set={(v) => {
            setQueue(v);
            select('');
          }}
          items={[
            { id: 'all', name: 'All rooms' },
            { id: 'unconfirmed', name: 'Unconfirmed' },
            { id: 'changed', name: 'Stay changes' },
            { id: 'approval', name: 'Awaiting review' },
            { id: 'restaurant', name: 'Restaurant service' },
            ...(a.payment || a.financial ? [{ id: 'unpaid', name: 'Unpaid deliveries' }] : []),
          ]}
        />
      )}
      {['register', 'kitchen', 'delivery'].includes(tab) &&
        b.rooms
          .filter(
            (r: any) =>
              (tab !== 'register' ||
                queue === 'all' ||
                (queue === 'changed'
                  ? r.changed
                  : queue === 'unconfirmed'
                    ? r.people == null
                    : r.people?.some((g: any) =>
                        queue === 'approval'
                          ? g.status === 'pending' || g.correction
                          : queue === 'unpaid'
                            ? (a.payment || a.financial) &&
                              b.bills.some((v: any) => v.id === g.orderId && v.due > 0)
                            : g.status === 'waiting' || g.status === 'ready',
                      ))) &&
              (tab === 'register' ||
                r.people?.some((g: any) =>
                  tab === 'kitchen'
                    ? g.status === 'requested'
                    : g.status === 'ready' && g.mode === 'delivery',
                )) &&
              [r.number, r.floor, ...(r.people || []).map((g: any) => g.guest)]
                .join(' ')
                .toLowerCase()
                .includes(q.toLowerCase()),
          )
          .map((r: any) => (
            <View style={s.card} key={r.id}>
              <Button
                light
                title={
                  'Room ' +
                  r.number +
                  ' · ' +
                  (r.people == null ? 'Unconfirmed' : r.people.length + ' guests') +
                  (r.changed ? ' · Stay changed' : '')
                }
                onPress={() => select(id === r.id ? '' : r.id)}
              />
              {r.id === id && <Room key={b.day + r.revision} b={b} r={r} path={path} />}
            </View>
          ))}
    </>
  );
}
function Room({ b, r, path }: { b: any; r: any; path: string }) {
  const [slots, set] = useState<number[]>([]);
  const a = b.rights,
    p = b.policy,
    past = b.day !== b.today,
    write = past ? b.day < b.today && b.canAmendHistory : !b.closedAt,
    hours = p.inHours || a.afterHours || past;
  const act = (
    action: string,
    title: string,
    indices?: number[],
    fields: Input[] = [],
    reason = false,
  ) => {
    if (
      !write ||
      (past &&
        ![
          'recordPastService',
          'register',
          'vacant',
          'add',
          'approve',
          'reject',
          'reset',
          'confirmReset',
          'denyReset',
          'decline',
          'missed',
        ].includes(action))
    )
      return null;
    const mandatory =
      reason || past || (!p.inHours && ['add', 'register', 'request'].includes(action));
    return (
      <Action
        title={title}
        path={path}
        key={action}
        fields={[...fields, ...(mandatory ? ['reason'] : [])]}
        body={(v) => {
          const { guest, requestId, quantity, ...rest } = v;
          return {
            action,
            day: b.day,
            roomId: r.id,
            revision: r.revision,
            policyRevision: p.revision,
            requestId,
            ...(past ? { amendHistory: true } : {}),
            ...(indices ? { slots: indices } : {}),
            ...(guest ? { guests: [guest] } : {}),
            ...(quantity ? { quantity: +quantity } : {}),
            ...rest,
          };
        }}
      />
    );
  };
  const delivery = (ids: number[]) =>
    b.methods.length && b.outlet ? (
      <View style={s.col}>
        <Text style={s.small}>{money(b.deliveryMinor)} per delivery unit</Text>
        {act('serve', 'Confirm delivery', ids, [
          { key: 'method', items: b.methods.map((id: string) => ({ id, name: paymentNames[id] })) },
          ...(p.multiUnit && ids.length > 1
            ? [{ key: 'quantity', initial: '1', options: ids.map((_, i) => String(i + 1)) }]
            : []),
        ])}
      </View>
    ) : (
      <Text style={s.text}>No available delivery payment method</Text>
    );
  return (
    <>
      <Text style={s.text}>
        {r.activeStay ? 'Active stay' : 'No active stay'} · {r.staff}
      </Text>
      {past &&
        a.correct &&
        a.requests &&
        a.occupancy &&
        !r.people?.length &&
        act(
          'recordPastService',
          'Record past restaurant breakfast',
          undefined,
          ['guest', 'meal'],
          true,
        )}
      {a.occupancy && (!r.people || r.people.every((g: any) => g.status === 'waiting')) && (
        <View style={s.row}>
          {hours && act('register', 'Register occupant', undefined, ['guest'], !!r.people)}
          {!r.activeStay && act('vacant', 'Mark vacant', undefined, [], !!r.people)}
        </View>
      )}
      {a.guests && !!r.people?.length && hours && act('add', 'Add guest', undefined, ['guest'])}
      {r.people?.map((g: any, i: number) => (
        <View key={i} style={s.card}>
          <Text style={s.h}>
            {g.guest} · {pretty(g.status)}
          </Text>
          <Text style={s.text}>
            {[g.stage, g.mode, g.meal, g.instructions, g.decision, g.correction?.reason]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {g.correction ? (
            !g.correction.own &&
            a.correct && (
              <>
                {act('confirmReset', 'Approve correction', [i], [], true)}
                {act('denyReset', 'Reject correction', [i], [], true)}
              </>
            )
          ) : (
            <>
              {past &&
                a.correct &&
                a.requests &&
                !g.pending &&
                !g.orderId &&
                g.mode !== 'delivery' &&
                ['waiting', 'ready', 'requested'].includes(g.status) &&
                act('recordPastService', 'Record past restaurant breakfast', [i], ['meal'], true)}
              {a.approve && g.pending && !g.own && g.status === 'pending' && (
                <>
                  {act('approve', 'Approve extra guest', [i], [], true)}
                  {act('reject', 'Reject extra guest', [i], [], true)}
                </>
              )}
              {a.requests &&
                g.status === 'waiting' &&
                hours &&
                act(
                  'request',
                  'Request breakfast',
                  [i],
                  [
                    'meal',
                    {
                      key: 'mode',
                      options: p.delivery ? ['restaurant', 'delivery'] : ['restaurant'],
                    },
                    { key: 'instructions', optional: true },
                  ],
                )}
              {a.requests && ['pending', 'waiting'].includes(g.status) && (
                <View style={s.row}>
                  {act('decline', 'Declined', [i])}
                  {act('missed', 'Missed', [i])}
                </View>
              )}
              {a.prepare && g.status === 'requested' && (
                <>
                  {!g.stage && act('accept', 'Accept', [i])}
                  {g.stage === 'accepted' && act('prepare', 'Start preparation', [i])}
                  {(!p.requirePreparation || g.stage === 'preparing') &&
                    act('ready', 'Mark ready', [i])}
                </>
              )}
              {g.status === 'ready' &&
                g.mode === 'restaurant' &&
                a.requests &&
                act('serve', 'Serve breakfast', [i])}
              {g.status === 'ready' && g.mode === 'delivery' && a.delivery && write && !past && (
                <>
                  {g.stage !== 'claimed' && act('claim', 'Claim trip', [i])}
                  {g.assigned && act('fail', 'Report failed delivery', [i], [], true)}
                  {(g.assigned || (!p.requireClaim && !g.stage)) && (
                    <Button
                      light={!slots.includes(i)}
                      title={slots.includes(i) ? 'Remove from trip' : 'Include on trip'}
                      onPress={() =>
                        set(slots.includes(i) ? slots.filter((n) => n !== i) : [...slots, i])
                      }
                    />
                  )}
                </>
              )}
              {a.correct &&
                (g.status !== 'served' || (past && g.mode === 'restaurant')) &&
                act('reset', 'Request correction', [i], [], true)}
            </>
          )}
        </View>
      ))}
      {slots.length > 0 && delivery(slots)}
    </>
  );
}

type PastPick = {
  roomId: string;
  revision: number;
  requestId: string;
  slots: number[];
  guest: string;
};
function PastRooms({ b, path }: { b: any; path: string }) {
  const [open, toggle] = useState(false),
    [picks, save] = useState<PastPick[]>([]),
    [text, find] = useState('');
  if (!open)
    return (
      <Button light title="Record past breakfasts across rooms" onPress={() => toggle(true)} />
    );
  const pick = (room: any) => picks.find((p) => p.roomId === room.id);
  const eligible = (g: any) =>
    !g.pending &&
    !g.correction &&
    !g.orderId &&
    g.mode !== 'delivery' &&
    ['waiting', 'requested', 'ready'].includes(g.status);
  const rooms = b.rooms.filter((r: any) =>
    r.people === null ? b.rights.occupancy : r.people?.some(eligible),
  );
  const valid = picks.every((p) => {
    const r = rooms.find((r: any) => r.id === p.roomId);
    return (
      r &&
      r.revision === p.revision &&
      (r.people === null
        ? p.guest.trim().length > 0
        : p.slots.length > 0 && p.slots.every((i) => r.people[i] && eligible(r.people[i])))
    );
  });
  function change(p: PastPick) {
    save(picks.map((row) => (row.roomId === p.roomId ? p : row)));
  }
  function reset() {
    save([]);
    toggle(false);
    find('');
  }
  return (
    <View style={s.card}>
      <Text style={s.h}>
        {b.day} · {picks.length} rooms selected
      </Text>
      <Text style={s.text}>
        Select only guests served in the restaurant. All selected rooms will be recorded together.
      </Text>
      <Field label="Find room" value={text} onChangeText={find} />
      {rooms
        .filter(
          (r: any) => pick(r) || String(r.number).toLowerCase().includes(text.trim().toLowerCase()),
        )
        .map((r: any) => {
          const p = pick(r);
          return (
            <View key={r.id}>
              <Button
                light={!p}
                small
                disabled={!p && picks.length >= 100}
                title={(p ? 'Remove room ' : 'Add room ') + r.number}
                onPress={() =>
                  save(
                    p
                      ? picks.filter((i) => i !== p)
                      : [
                          ...picks,
                          {
                            roomId: r.id,
                            revision: r.revision,
                            requestId: randomUUID(),
                            guest: '',
                            slots: [],
                          },
                        ],
                  )
                }
              />
              {p &&
                (r.people === null ? (
                  <Field
                    label="Guest or booking reference"
                    value={p.guest}
                    onChangeText={(guest) => change({ ...p, guest })}
                  />
                ) : (
                  r.people.map(
                    (g: any, i: number) =>
                      eligible(g) && (
                        <Button
                          small
                          light={!p.slots.includes(i)}
                          key={i}
                          title={g.guest}
                          onPress={() =>
                            change({
                              ...p,
                              slots: p.slots.includes(i)
                                ? p.slots.filter((j) => j !== i)
                                : [...p.slots, i],
                            })
                          }
                        />
                      ),
                  )
                ))}
            </View>
          );
        })}
      {picks.length > 0 && !valid && (
        <Text style={s.text}>Check each guest or reset the selection if room details changed.</Text>
      )}
      {!!picks.length && valid && (
        <Action
          path={path + '/past-rooms'}
          title={'Confirm ' + picks.length + ' rooms'}
          fields={['meal', 'reason']}
          warning={'Record restaurant service for ' + b.day + '?'}
          after={reset}
          body={(v) => ({
            day: b.day,
            policyRevision: b.policy.revision,
            meal: v.meal || undefined,
            reason: v.reason,
            rooms: picks.map(({ guest, slots, ...r }) => ({
              ...r,
              ...(slots.length ? { slots } : { guests: [guest.trim()] }),
            })),
          })}
        />
      )}
      <Button light title="Cancel selection" onPress={reset} />
    </View>
  );
}
