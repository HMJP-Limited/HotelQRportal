import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Field, Choice, Sheet, s, useWork, useFeed, money, pretty } from './ui';
import { orders } from './client';
import { useLanguage } from './locale';

export function MyWork() {
  const { t } = useLanguage();
  const { o, access } = useWork();
  const sales = access.pages.some((p) => p.to === '/assisted-orders');
  const [page, show] = useState('');
  const { data } = useFeed(sales ? inbox(o.propertyId, o.id) : '', 15000);
  const unread = data?.filter((r: any) => r.outletId === o.id && !r.seen).length;
  if (!sales && !access.has('runner', 'bar', 'kitchen')) return null;
  return (
    <View style={s.row}>
      <Button flex small light title="My activity" onPress={() => show('My activity')} />
      {sales && (
        <>
          <Button flex small light title="My orders" onPress={() => show('My orders')} />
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
          <Text style={s.cap}>{o.nameI18n.en}</Text>
          {page === 'My activity' ? (
            <Activity />
          ) : (
            sales && <History incoming={page === 'Incoming'} />
          )}
        </Sheet>
      )}
    </View>
  );
}
const inbox = (hotel: string, id: string) =>
  '/staff/mobile/inbox/incoming/' + hotel + '?outletId=' + id;

function Activity() {
  const { o } = useWork(),
    { t } = useLanguage();
  const [period, pick] = useState('day'),
    [anchor, set] = useState('');
  const { data: r, status } = useFeed(
    orders +
      '/stats/' +
      o.propertyId +
      '?outletId=' +
      o.id +
      '&period=' +
      period +
      (anchor ? '&anchor=' + anchor : ''),
    30000,
  );
  return (
    <>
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

function History({ incoming }: { incoming: boolean }) {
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
  const url = inbox(o.propertyId, o.id);
  const value = day === 'date' ? date : day;
  const valid = day !== 'date' || /^\d{4}-\d{2}-\d{2}$/.test(date);
  const { data, status } = useFeed(
    incoming
      ? url
      : valid
        ? orders +
          '/history/' +
          o.propertyId +
          '?outletId=' +
          o.id +
          '&page=' +
          page +
          '&q=' +
          encodeURIComponent(query) +
          '&day=' +
          value
        : '',
    15000,
  );
  const rows = incoming ? data?.filter((row: any) => row.outletId === o.id) : data?.orders;
  return (
    <>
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
          <Field label="Order, room or table" value={input} onChangeText={edit} maxLength={80} />
        </>
      )}
      {status}
      {rows?.length === 0 && <Text style={s.text}>{t('No matching orders')}</Text>}
      {rows?.map((row: any) => (
        <View key={row.id} style={s.card}>
          <Text style={s.h}>#{row.number}</Text>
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
            {new Date(row.placedAt).toLocaleString(undefined, { timeZone: data.timeZone })}
          </Text>
          {row.items.map((item: any, n: number) => (
            <Text key={n} style={s.text}>
              {item.quantity} × {item.name}
            </Text>
          ))}
          {!incoming && (
            <Text style={s.h}>
              {money(row.totalMinor, row.currency)}
              {row.dueMinor > 0 ? ' · Due ' + money(row.dueMinor, row.currency) : ''}
            </Text>
          )}
          <View style={s.row}>
            <Button
              small
              disabled={!online}
              title="Print"
              onPress={() => client.print(o, () => client.issue(o, row.number, 'auto', 'print'))}
            />
            {!incoming &&
              row.outletId === o.id &&
              row.dueMinor > 0 &&
              access.has('cashier') &&
              ['cash_on_delivery', 'manual_transfer', 'manual_pos'].includes(row.paymentMethod) && (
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
                  await client.api(
                    '/staff/mobile/inbox/incoming/' + o.propertyId + '/' + row.id + '/seen',
                    {},
                  );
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
                onPress={() => client.issue(o, row.number, 'digital', 'share')}
              />
            )}
          </View>
        </View>
      ))}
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
