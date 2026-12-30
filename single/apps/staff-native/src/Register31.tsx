import { nativeOrderTimes } from './order-times';
import { registerOutlet } from './transfer34';
import { useMoveAccess, MoveOutlet34 } from './MoveOutlet34';
import React, { useState } from 'react';
import { View } from 'react-native';
import { Text, Alert } from './locale';
import { Button, Field, Choice, Documents, Sheet, s, useFeed, useWork, money, pretty } from './ui';
import { Action } from './Action';
import { Page } from './Pages';
import { Changes } from './Changes';
import { Amend } from './Amend';
import { correction, paymentNames, registerPath } from './pilot31';
export function OrderMeta({ row: r }: { row: any }) {
  return (
    <Text style={s.small}>
      {[
        r.dailyNumber && 'Record ID ' + r.dailyNumber,
        r.breakfast && 'Breakfast',
        r.split && 'Split',
        r.paymentMethod && paymentNames[r.paymentMethod],
        r.paymentState && pretty(r.paymentState),
      ]
        .filter(Boolean)
        .join(' · ')}
    </Text>
  );
}
function Correction({ number }: { number: string }) {
  const { o } = useWork(),
    url =
      '/staff/outlets/' +
      o.id +
      '/manual-payments/recorded-method?number=' +
      encodeURIComponent(number),
    { data: b, status } = useFeed(url);
  return (
    <View style={s.card}>
      {status}
      {b?.paymentId ? (
        <>
          <Text style={s.h}>
            {paymentNames[b.method]} · {money(b.amountMinor, b.currency)}
          </Text>
          <Text style={s.text}>
            {b.reference} · {b.destination}
          </Text>
          <Action
            title={
              'Change to ' +
              paymentNames[b.method === 'manual_pos' ? 'manual_transfer' : 'manual_pos']
            }
            path={url}
            warning="Confirm the bank credit or terminal slip. This changes the recorded method only."
            fields={[
              'reference',
              'reason',
              { key: 'verified', label: 'Evidence checked', options: ['Verified'] },
            ]}
            body={(v) => correction(b, v.reference, v.reason, v.verified)}
            after={(r) => Alert.alert(r.pending ? 'Sent for approval' : 'Payment corrected')}
          />
        </>
      ) : (
        b && <Text style={s.text}>Review pending or payment unavailable</Text>
      )}
    </View>
  );
}
export function Transactions({ initial = '' }: { initial?: string }) {
  const { o } = useWork(),
    [input, edit] = useState(initial),
    [number, set] = useState(initial),
    [correct, show] = useState(false);
  const root = '/staff/transactions/',
    { data: d, status } = useFeed(
      root + o.id + (number ? '?number=' + encodeURIComponent(number) : ''),
      30000,
    );
  const r = d?.order;
  return (
    <>
      <Text style={s.h}>Transactions · {o.nameI18n.en}</Text>
      {!initial && (
        <>
          <Field label="Full order number" value={input} onChangeText={edit} />
          <Button
            title="Review transaction"
            onPress={() => {
              set(input.trim());
              show(false);
            }}
          />
        </>
      )}
      {status}
      {r && (
        <View style={s.card}>
          <Text style={s.h}>
            {r.number} · {money(r.totalMinor, r.currency)}
          </Text>
          <Text style={s.text}>{pretty(r.status)}</Text>
          {d.options.map((p: any) =>
            p.action === 'correction' ? (
              <Button
                key={p.action}
                light
                title="Check recorded method"
                onPress={() => show(!correct)}
              />
            ) : (
              <Action
                key={p.action}
                title={pretty(p.action) + (p.review ? ' · approval required' : '')}
                path={root + 'request'}
                fields={[...(p.action === 'partial_void' ? ['amountMinor'] : []), 'reason']}
                warning={
                  p.limit != null
                    ? 'Limit ' + money(p.limit, r.currency)
                    : 'Confirm amount and reason before submitting.'
                }
                body={(v) => ({
                  orderId: r.id,
                  revision: r.financialRevision,
                  action: p.action,
                  amountMinor: v.amountMinor ?? r.totalMinor,
                  reason: v.reason,
                })}
                after={(v) => Alert.alert(pretty(v.status || 'Submitted'))}
              />
            ),
          )}
          {correct && <Correction number={number} />}
        </View>
      )}
      {d?.reviews?.map((a: any) => (
        <View style={s.card} key={a.id}>
          <Text style={s.h}>
            {a.number} · {pretty(a.action)}
          </Text>
          <Text style={s.text}>
            {a.name} · {money(a.amountMinor, a.currency)}
            {'\n'}
            {a.payload?.reason}
          </Text>
          {[true, false].map((approve) => (
            <Action
              key={String(approve)}
              title={approve ? 'Approve' : 'Reject'}
              fields={['reason']}
              path={root + 'review/' + a.id}
              body={{ approve }}
            />
          ))}
        </View>
      ))}
    </>
  );
}
export function Register() {
  const permission = useMoveAccess();
  const { client, o } = useWork(),
    [size, resize] = useState<number>(client.read(o, 'register-size') ?? 20),
    [page, move] = useState(1),
    [q, search] = useState(''),
    [method, pay] = useState(''),
    [stage, filter] = useState(''),
    [day, set] = useState('today'),
    [end, until] = useState(''),
    [id, pick] = useState('');
  const [combined, combine] = useState(false);
  const allowed = client.outlets.filter((v) => v.propertyId === o.propertyId);
  const all = combined && allowed.length > 1 && !client.profile?.outletId;
  const path = registerPath(
      all ? { ...o, id: '' } : o,
      q,
      day || 'all',
      end,
      method,
      stage,
      page,
      size,
    ),
    { data, status } = useFeed(path, 30000),
    r = data?.orders.find((a: any) => a.id === id);
  const change = (cb: (v: string) => void) => (v: string) => {
    move(1);
    pick('');
    cb(v);
  };
  const pager = data && (
    <View style={s.row}>
      <Button light small disabled={page === 1} title="Previous" onPress={() => move(page - 1)} />
      <Text style={s.text}>
        {page} / {Math.max(1, Math.ceil(data.total / size))} · {data.total} orders
      </Text>
      <Button
        light
        small
        disabled={page * size >= data.total}
        title="Next"
        onPress={() => move(page + 1)}
      />
    </View>
  );
  return (
    <Page>
      <View style={s.card}>
        <Text style={s.h}>{all ? 'All assigned outlets' : o.nameI18n.en}</Text>
        {allowed.length > 1 && !client.profile?.outletId && (
          <Button
            small
            light
            title={all ? 'Current outlet' : 'All assigned outlets'}
            onPress={() => {
              move(1);
              pick('');
              combine(!all);
            }}
          />
        )}
        <Field
          label="Order, Record ID, product, room or table"
          value={q}
          onChangeText={change(search)}
        />
        <Choice
          label="Payment"
          value={method}
          set={change(pay)}
          items={[
            { id: '', name: 'All methods' },
            ...Object.entries(paymentNames).map(([id, name]) => ({ id, name })),
          ]}
        />
        <Choice
          label="Status"
          value={stage}
          set={change(filter)}
          items={[
            '',
            'placed',
            'accepted',
            'preparing',
            'ready',
            'collected',
            'delivered',
            'cancelled',
            'voided',
            'partial_void',
          ].map((id) => ({ id, name: id ? pretty(id) : 'All statuses' }))}
        />
        <View style={s.row}>
          {['today', 'all'].map((d) => (
            <Button
              small
              light={day !== d}
              key={d}
              title={pretty(d)}
              onPress={() => {
                until('');
                change(set)(d);
              }}
            />
          ))}
        </View>
        <Field label="From · YYYY-MM-DD" value={day} onChangeText={change(set)} />
        <Field label="Through · optional" value={end} onChangeText={change(until)} />
        <Choice
          label="Orders per page"
          value={String(size)}
          set={change((v) => {
            resize(+v);
            client.save(o, 'register-size', +v);
          })}
          items={[10, 20, 50, 100].map((v) => ({ id: String(v), name: String(v) }))}
        />
      </View>
      {!path && <Text style={s.text}>Enter a valid date range</Text>}
      {status}
      {pager}
      {data?.orders.map((v: any) => (
        <View style={s.card} key={v.id}>
          <Text style={s.h}>
            {v.number} · {money(v.totalMinor, v.currency)}
          </Text>
          <OrderMeta row={v} />
          <Text style={s.text}>
            {all && allowed.find((x) => x.id === registerOutlet(v))?.nameI18n.en}{' '}
            {v.room || v.table || 'Pickup'} · {pretty(v.status)} ·{' '}
            {nativeOrderTimes(v, data.timeZone)}
          </Text>
          <Button small light title="Review bill" onPress={() => pick(v.id)} />
        </View>
      ))}
      {pager}
      {r && (
        <Sheet title={r.number} close={() => pick('')}>
          <OrderMeta row={r} />
          {r.registerOutletName && <Text style={s.small}>{r.registerOutletName}</Text>}
          <MoveOutlet34 permission={permission} row={r} done={() => pick('')} />
          {r.items.map((l: any, i: number) => (
            <Text key={i} style={s.text}>
              {l.quantity} × {l.name} · {pretty(l.status)} · {money(l.linePriceMinor, r.currency)}
            </Text>
          ))}
          {['subtotal', 'tax', 'serviceCharge', 'tip', 'total', 'due'].map((k) => (
            <Text key={k} style={s.h}>
              {pretty(k)} · {money(r[k + 'Minor'] ?? 0, r.currency)}
            </Text>
          ))}
          {r.outletId === o.id ? (
            <>
              <Documents reference={r.number} />
              {['placed', 'accepted', 'preparing'].includes(r.status) && (
                <Amend reference={r.number} />
              )}
              <Changes order={r.id} />
              <Transactions initial={r.number} />
            </>
          ) : (
            <Text style={s.text}>Switch to the order outlet to print or make changes.</Text>
          )}
        </Sheet>
      )}
    </Page>
  );
}
