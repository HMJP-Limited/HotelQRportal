import { registerOutlet } from './transfer34';
import { useMoveAccess, MoveOutlet34 } from './MoveOutlet34';
import { OrderMeta } from './Register31';
import { ChargeDetails, Changes } from './Changes';
import { Amend } from './Amend';
import type { OrderStatus } from '../../../packages/contracts/src/schemas/order';
import { scope } from './policy';
import { name as outletName } from './ui';
import { formats } from './i18n';
import { Text } from './locale';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Tabs, Button, Field, Choice, Sheet, s, useWork, useFeed, money, pretty } from './ui';
import { orders } from './client';
import { useLanguage } from './locale';

// Keep server-only Zod and Node-style imports out of the Android bundle.
const statuses = [
  'cart_pending',
  'placed',
  'accepted',
  'preparing',
  'ready',
  'out_for_delivery',
  'delivered',
  'completed',
  'cancelled',
  'voided',
  'partial_void',
  'completed_with_comp',
] as const satisfies readonly OrderStatus[];
export function MyWork() {
  const { t } = useLanguage();
  const { o, access, client } = useWork();
  const outlets = assigned(client, o);
  const sales = access.pages.some((p) => p.to === '/assisted-orders');
  const [page, show] = useState('');
  const { data } = useFeed(sales ? inbox(o.propertyId, outlets.length > 1 ? '' : o.id) : '', 15000);
  const unread = data?.filter(
    (r: any) => outlets.some((x) => x.id === r.outletId) && !r.seen,
  ).length;
  const history = sales || access.task('orders.history');
  if (!history && !access.has('runner', 'bar', 'kitchen')) return null;
  return (
    <View style={s.row}>
      <Button flex small light title="My activity" onPress={() => show('My activity')} />
      {history && <Button flex small light title="My orders" onPress={() => show('My orders')} />}
      {sales && (
        <>
          <Button
            flex
            small
            light={!unread}
            title={t('Incoming') + (unread ? ' · ' + unread : '')}
            onPress={() => show('Incoming')}
          />
        </>
      )}
      {!!page && (
        <Sheet title={page} close={() => show('')}>
          <Text style={s.cap}>{outletName(o)}</Text>
          {page === 'My activity' ? (
            <Activity />
          ) : (
            history && <History incoming={page === 'Incoming'} />
          )}
        </Sheet>
      )}
    </View>
  );
}
const inbox = (hotel: string, id: string) =>
  '/staff/mobile/inbox/incoming/' + hotel + (id ? '?outletId=' + id : '');
type Work = ReturnType<typeof useWork>;
function assigned(client: Work['client'], o: Work['o']) {
  return client.outlets.filter(
    (x) =>
      x.propertyId === o.propertyId &&
      (scope(client.user, x).task('orders.history') ||
        scope(client.user, x).pages.some((p) => p.to === '/assisted-orders')),
  );
}

function Activity() {
  const { o, client } = useWork(),
    { t } = useLanguage();
  const [all, toggle] = useState(false);
  const multi = client.outlets.some((x) => x.propertyId === o.propertyId && x.id !== o.id);
  const [period, pick] = useState('day'),
    [anchor, set] = useState('');
  const { data: r, status } = useFeed(
    orders +
      '/stats/' +
      o.propertyId +
      (all && multi ? '?' : '?outletId=' + o.id + '&') +
      'period=' +
      period +
      (anchor ? '&anchor=' + anchor : ''),
    30000,
  );
  return (
    <>
      {multi && (
        <Tabs
          value={all ? 'all' : 'one'}
          set={(v) => toggle(v === 'all')}
          items={{ one: 'Selected outlet', all: 'All assigned outlets' }}
        />
      )}
      <Choice
        label="Calendar period"
        items={['day', 'week', 'month', 'year'].map((id) => ({ id, name: t(pretty(id)) }))}
        value={period}
        set={(v) => {
          pick(v);
          set('');
        }}
      />
      {status}
      {r && (
        <>
          <Text style={s.h}>
            {r.from}
            {r.to !== r.from ? ' – ' + r.to : ''}
          </Text>
          <Text style={s.small}>{r.timeZone}</Text>
          <View style={s.row}>
            <Button
              small
              light
              title="Previous"
              disabled={!r.previous}
              onPress={() => set(r.previous)}
            />
            <Button small title="Current" onPress={() => set('')} />
            <Button small light title="Next" disabled={!r.next} onPress={() => set(r.next)} />
          </View>
          {r.kind === 'orders' ? (
            <>
              <View style={s.card}>
                <Text style={s.h}>
                  {r.total} {t('Orders')}
                </Text>
                <Text style={s.text}>
                  {t('Completed')} · {r.fulfilled} {t('Cancelled')} · {r.cancelled}
                </Text>
              </View>
              <View style={s.card}>
                <Text style={s.small}>{t('Completed orders')}</Text>
                {r.values.map((v: any) => (
                  <Text key={v.currency} style={s.h}>
                    {money(v.minor, v.currency)}
                  </Text>
                ))}
              </View>
            </>
          ) : Object.keys(r.actions).length ? (
            Object.keys(r.actions).map((k) => (
              <Text key={k} style={s.h}>
                {pretty(k)} · {r.actions[k]}
              </Text>
            ))
          ) : (
            <Text style={s.text}>{t('No activity')}</Text>
          )}
        </>
      )}
    </>
  );
}

export function History({ incoming }: { incoming: boolean }) {
  const { t } = useLanguage();
  const { o, client, online, refresh, access, go } = useWork();
  const [query, search] = useState(''),
    [input, edit] = useState(''),
    [day, pick] = useState('today'),
    [date, enter] = useState(''),
    [page, move] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      search(input.trim());
      move(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [input]);
  const [group, change] = useState('new');
  const [feedback, report] = useState('');
  const outlets = assigned(client, o);
  const [location, locate] = useState(outlets.length > 1 ? '' : o.id),
    [stage, filter] = useState('');
  const permission = useMoveAccess(!incoming);
  const source = (row: any) => outlets.find((x) => x.id === registerOutlet(row));
  const url = inbox(o.propertyId, location);
  const value = day === 'date' ? date : day;
  const valid = day !== 'date' || /^\d{4}-\d{2}-\d{2}$/.test(date);
  const { data, status } = useFeed(
    incoming
      ? url
      : valid
        ? orders +
          '/history/' +
          o.propertyId +
          (location ? '?outletId=' + location + '&' : '?') +
          (stage ? 'status=' + stage + '&' : '') +
          'page=' +
          page +
          '&q=' +
          encodeURIComponent(query) +
          '&day=' +
          value
        : '',
    incoming ? 8000 : 15000,
  );
  const arrivals = (incoming ? (data ?? []) : []).filter(
    (row: any) => source(row) && (!location || row.outletId === location),
  );
  const unread = arrivals.filter((r: any) => !r.seen).length;
  const rows = incoming
    ? arrivals.filter(
        (r: any) =>
          !!r.seen === (group === 'seen') &&
          [r.number, r.room, r.table, outletName(o), ...r.items.map((i: any) => i.name)]
            .join(' ')
            .toLowerCase()
            .includes(query.toLowerCase()),
      )
    : data?.orders;
  return (
    <>
      {outlets.length > 1 && (
        <Choice
          label="Outlet"
          items={[
            { id: '', name: 'All my outlets' },
            ...outlets.map((x) => ({ id: x.id, name: outletName(x) })),
          ]}
          value={location}
          set={(v) => {
            locate(v);
            move(1);
            report('');
          }}
        />
      )}
      {!incoming && (
        <Choice
          label="Order status"
          items={[
            { id: '', name: 'All statuses' },
            ...statuses.map((id) => ({ id, name: pretty(id) })),
          ]}
          value={stage}
          set={(v) => {
            filter(v);
            move(1);
          }}
        />
      )}
      {incoming && (
        <>
          <Tabs
            value={group}
            set={(v) => {
              change(v);
              edit('');
              search('');
            }}
            items={{
              new: t('New') + ' · ' + unread,
              seen: t('Seen') + ' · ' + (arrivals.length - unread),
            }}
          />
          <Field label="Order, room, table or item" value={input} onChangeText={edit} />
          <Text style={s.small}>
            A direct print marks your alert seen. Check the paper first if you used the system
            dialog.
          </Text>
          {!!feedback && (
            <Text accessibilityLiveRegion="polite" style={s.text}>
              {feedback}
            </Text>
          )}
        </>
      )}
      {!incoming && (
        <>
          <Choice
            label="Show orders"
            items={[
              { id: 'today', name: 'Today' },
              { id: 'all', name: 'All dates' },
              { id: 'date', name: 'Choose date' },
            ]}
            value={day}
            set={(v) => {
              pick(v);
              move(1);
            }}
          />
          {day === 'date' && (
            <Field
              label="Date (YYYY-MM-DD)"
              value={date}
              onChangeText={(v) => {
                enter(v);
                move(1);
              }}
              maxLength={10}
            />
          )}
          <Field
            label="Order, Record ID, product, room or table"
            value={input}
            onChangeText={edit}
            maxLength={80}
          />
        </>
      )}
      {status}
      {rows?.length === 0 && <Text style={s.text}>{t('No matching orders')}</Text>}
      {rows?.map((row: any) => {
        const home = source(row);
        if (!home || (location && home.id !== location)) return null;
        return (
          <View key={row.id} style={s.card}>
            <Text style={s.cap}>{outletName(home)}</Text>
            <Text style={s.h}>#{row.number}</Text>
            <OrderMeta row={row} />
            {!incoming && <MoveOutlet34 permission={permission} row={row} />}
            {row.outletId === o.id && ['placed', 'accepted', 'preparing'].includes(row.status) && (
              <Amend reference={row.number} />
            )}
            <Text style={s.text}>
              {row.room
                ? 'Room ' + row.room
                : row.table
                  ? /^table/i.test(row.table)
                    ? row.table
                    : 'Table ' + row.table
                  : 'Pickup'}{' '}
              · {incoming ? t(row.seen ? 'Seen' : 'New') : pretty(row.status)}
            </Text>
            <Text style={s.small}>
              {new Date(row.placedAt).toLocaleString(formats(), { timeZone: data.timeZone })}
            </Text>
            {row.items.map((item: any, n: number) => (
              <Text key={n} style={s.text}>
                {item.quantity} × {item.name}
              </Text>
            ))}
            {!incoming && <ChargeDetails row={row} />}
            {!incoming && row.id && row.outletId === o.id && (
              <Changes key={row.id} order={row.id} />
            )}
            {!incoming && (
              <Text style={s.h}>
                {money(row.totalMinor, row.currency)}
                {row.dueMinor > 0 ? ' · Due ' + money(row.dueMinor, row.currency) : ''}
              </Text>
            )}
            {home.id === row.outletId ? (
              <View style={s.row}>
                <Button
                  small
                  disabled={!online}
                  title="Print"
                  onPress={async () => {
                    report('');
                    await client.print(home, async () => {
                      const result =
                        incoming && !row.seen
                          ? await client.printIncoming(home, row.id, row.number)
                          : await client.issue(home, row.number, 'auto', 'print');
                      report('#' + row.number + ' · ' + (result ?? 'Cancelled'));
                    });
                    refresh();
                  }}
                />
                {!incoming &&
                  row.outletId === o.id &&
                  row.dueMinor > 0 &&
                  access.has('cashier') &&
                  ['cash_on_delivery', 'manual_transfer', 'manual_pos'].includes(
                    row.paymentMethod,
                  ) && (
                    <Button
                      small
                      disabled={!online}
                      title="Collect payment"
                      onPress={() => {
                        client.save(o, 'collect-target', {
                          number: row.number,
                          method: row.paymentMethod,
                          at: Date.now(),
                        });
                        go('/assisted-orders/cashier');
                      }}
                    />
                  )}
                {incoming && !row.seen && (
                  <Button
                    small
                    light
                    disabled={!online}
                    title="Mark seen"
                    onPress={async () => {
                      await client.acknowledge(home, row.id);
                      refresh();
                    }}
                  />
                )}
                {!incoming && (
                  <Button
                    small
                    light
                    disabled={!online}
                    title="Share PDF"
                    onPress={() => client.issue(home, row.number, 'digital', 'share')}
                  />
                )}
              </View>
            ) : (
              <Text style={s.small}>Print from the original outlet.</Text>
            )}
          </View>
        );
      })}
      {!incoming && data && data.total > data.pageSize && (
        <View style={s.row}>
          <Button
            small
            light
            title="Previous"
            disabled={page <= 1}
            onPress={() => move(page - 1)}
          />
          <Text style={s.text}>
            {page} / {Math.ceil(data.total / data.pageSize)}
          </Text>
          <Button
            small
            light
            title="Next"
            disabled={page * data.pageSize >= data.total}
            onPress={() => move(page + 1)}
          />
        </View>
      )}
    </>
  );
}
