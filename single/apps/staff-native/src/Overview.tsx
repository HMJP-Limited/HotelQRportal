import React, { useState } from 'react';
import { View, Text, Alert, Linking } from 'react-native';
import { Button, Field, Tabs, Sheet, s, useWork, useFeed, money, pretty, red } from './ui';
import { Details } from './Action';

export function Recovery() {
  const { client, o, access, online, refresh } = useWork();
  const keys = [
    ...(access.has('cashier') ? ['cash:', 'split:', 'checkout:'] : []),
    ...(access.has('manager', 'property_admin') ? ['correction:'] : []),
  ];
  return (
    <>
      {keys
        .flatMap((key) => client.records(o, key))
        .map(({ ref, value: v, created }) => {
          const dismiss = () => {
            client.save(o, ref);
            refresh();
          };
          return (
            <View style={s.card} key={ref}>
              <Text style={s.cap}>{v.url ? 'Checkout link' : 'Unconfirmed transaction'}</Text>
              <Text style={s.h}>
                {v.title} · {new Date(created).toLocaleString()}
              </Text>
              <Details data={v.payload} />
              {v.url ? (
                <Button
                  title="Reopen checkout"
                  disabled={!online}
                  onPress={() => Linking.openURL(v.url)}
                />
              ) : (
                <>
                  <Text style={s.small}>
                    Check the receipt before retrying. Do not collect cash twice.
                  </Text>
                  <Button
                    disabled={!online || Date.now() - created > 8 * 3600000}
                    title="Retry original request"
                    onPress={async () => {
                      const result = await client.submit(
                        o,
                        v.path,
                        v.payload,
                        v.method,
                        v.id,
                        v.title,
                      );
                      refresh();
                      Alert.alert('Confirmed', result?.status ?? v.title);
                    }}
                  />
                </>
              )}
              <Button
                title="Already reconciled"
                light
                onPress={() =>
                  Alert.alert(
                    'Have you verified the outcome?',
                    'This removes the reminder only. It does not cancel a transaction.',
                    [{ text: 'Keep' }, { text: 'Verified', onPress: dismiss }],
                  )
                }
              />
            </View>
          );
        })}
    </>
  );
}

export function Overview() {
  const { access, o } = useWork();
  const board = useFeed(
    access.roles.some(
      (a) => !a.outletId && ['manager', 'property_admin', 'group_admin'].includes(a.role),
    )
      ? '/staff/property/' + o.propertyId + '/live'
      : '',
    15000,
  );
  return (
    <>
      {board.status}
      {board.data?.propertyId === o.propertyId && <Directory data={board.data} />}
    </>
  );
}

export function Directory({ data, render }: { data: any; render?: (r: any) => React.ReactNode }) {
  const { o, client, access } = useWork();
  const [q, set] = useState(''),
    [mode, filter] = useState('all'),
    [wide, scope] = useState('outlet'),
    [id, pick] = useState(''),
    [limit, more] = useState(10);
  const all = access.roles.some(
    (a) => !a.outletId && ['group_admin', 'property_admin', 'manager'].includes(a.role),
  );
  const rows = data.activeOrders.filter(
    (r: any) =>
      r.outletId === o.id ||
      (wide === 'property' &&
        all &&
        client.outlets.some((x) => x.propertyId === o.propertyId && x.id === r.outletId)),
  );
  const selected = rows.find((r: any) => r.id === id);
  const attention = (r: any) => r.sla !== 'on_track';
  const list = rows
    .filter(
      (r: any) =>
        (mode === 'all' ||
          (mode === 'ready'
            ? r.status === 'ready'
            : mode === 'late'
              ? r.ageSeconds >= 86400
              : attention(r))) &&
        JSON.stringify(r).toLowerCase().includes(q.trim().toLowerCase()),
    )
    .sort((a: any, b: any) => b.ageSeconds - a.ageSeconds);
  const location = (r: any) =>
    r.room ? 'Room ' + r.room.number : r.table ? 'Table ' + r.table.label : 'Pickup';
  return (
    <View style={s.card}>
      <Text style={s.h}>Service orders</Text>
      {all && (
        <Tabs items={{ outlet: 'This outlet', property: 'All outlets' }} value={wide} set={scope} />
      )}
      {all && (
        <Text style={s.small}>Completed today across the property · {data.completedToday}</Text>
      )}
      <Field
        label="Search orders"
        value={q}
        onChangeText={set}
        placeholder="Number, destination or item"
      />
      <Tabs
        value={mode}
        set={filter}
        items={{
          all: 'Active ' + rows.length,
          ready: 'Ready ' + rows.filter((r: any) => r.status === 'ready').length,
          risk: 'Attention ' + rows.filter(attention).length,
          late: '24h+ ' + rows.filter((r: any) => r.ageSeconds >= 86400).length,
        }}
      />
      {list.slice(0, limit).map((r: any) => (
        <View key={r.id} style={s.col}>
          <Text style={[s.small, attention(r) && { color: red }]}>
            {r.outlet?.nameI18n?.en} · {location(r)} · {pretty(r.sla)} ·{' '}
            {Math.floor(r.ageSeconds / 60)} min
          </Text>
          <Button light title={r.number + ' · ' + pretty(r.status)} onPress={() => pick(r.id)} />
        </View>
      ))}
      {!list.length && <Text style={s.small}>No matching orders</Text>}
      {list.length > limit && <Button title="More orders" onPress={() => more(limit + 15)} />}
      {selected && (
        <Sheet title={selected.number} close={() => pick('')}>
          <Text style={s.text}>
            {location(selected)} · {pretty(selected.status)} · {selected.placementNote}
          </Text>
          {selected.totalMinor != null && (
            <Text style={s.h}>{money(selected.totalMinor, selected.currency)}</Text>
          )}
          {selected.items.map((i: any) => (
            <Text style={s.text} key={i.id}>
              {i.quantity} × {i.menuItemSnapshot.name} {i.menuItemSnapshot.notes}
            </Text>
          ))}
          {selected.outletId === o.id && render?.(selected)}
        </Sheet>
      )}
    </View>
  );
}
export function History() {
  const { client, o, refresh, access } = useWork();
  const kitchen = access.has('kitchen', 'bar', 'manager', 'property_admin');
  const delivery = access.has('runner', 'waiter', 'manager');
  if (!kitchen && !delivery) return null;
  const records = (client.read(o, 'history') ?? []).filter((entry: any) =>
    entry.type === 'ready'
      ? delivery
      : entry.type === 'placed' && (kitchen || access.has('waiter')),
  );
  return (
    <View style={s.card}>
      <Text style={s.h}>Service alerts · {records.filter((r: any) => !r.read).length} unread</Text>
      {records.length ? (
        <Button
          small
          light
          title="Mark all read"
          onPress={() => {
            client.save(
              o,
              'history',
              records.map((r: any) => ({ ...r, read: true })),
            );
            refresh();
          }}
        />
      ) : (
        <Text style={s.small}>No recent alerts on this device</Text>
      )}
      {records.map((r: any) => (
        <Text key={r.id} style={r.read ? s.small : s.text}>
          {new Date(r.time).toLocaleString()} · {r.text}
        </Text>
      ))}
    </View>
  );
}
