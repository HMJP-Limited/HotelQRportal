import { name as outletName } from './ui';
import { formats } from './i18n';
import { Text, Alert } from './locale';
import { matches } from './mobile';
import React, { useState } from 'react';
import { View, Linking } from 'react-native';
import { Button, Field, Tabs, Sheet, s, useWork, useFeed, money, pretty, red } from './ui';
import { Details } from './Action';

export function Recovery() {
  const { client, o, access, online, refresh } = useWork();
  const keys = [
    ...(access.has('cashier') ? ['cash:', 'manual:', 'split:', 'checkout:'] : []),
    ...(access.has('manager', 'property_admin') ? ['correction:'] : []),
  ];
  return (
    <>
      {keys
        .flatMap((key) => client.records(o, key))
        .map(({ ref, value: v, created }) => {
          const verifiable = v.path?.endsWith('/till/collect') || ref.startsWith('manual:');
          const dismiss = () => {
            client.save(o, ref);
            refresh();
          };
          return (
            <View style={s.card} key={ref}>
              <Text style={s.cap}>{v.url ? 'Checkout link' : 'Unconfirmed transaction'}</Text>
              <Text style={s.h}>
                {v.title} · {new Date(created).toLocaleString(formats())}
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
                  {verifiable && (
                    <Button
                      title="Check collection"
                      disabled={!online}
                      onPress={async () => {
                        const r = await client.checkCollection(o, ref);
                        refresh();
                        Alert.alert(
                          r.confirmed ? 'Payment confirmed' : 'No matching collection yet',
                          r.number +
                            ' · ' +
                            money(r.dueMinor, r.currency) +
                            ' outstanding. ' +
                            (r.warning ||
                              (!r.confirmed
                                ? 'Verify the original payment before retrying. Do not collect twice.'
                                : '')),
                        );
                      }}
                    />
                  )}
                  <Button
                    disabled={!online || Date.now() - created > 8 * 3600000}
                    title="Retry original request"
                    onPress={async () => {
                      if (verifiable) {
                        const checked = await client.checkCollection(o, ref);
                        if (checked.confirmed) {
                          refresh();
                          Alert.alert(
                            'Payment already recorded',
                            checked.warning || checked.number,
                          );
                          return;
                        }
                        if (checked.dueMinor < v.payload.amountMinor)
                          throw Error('Balance changed. Reconcile this bill first.');
                      }
                      const result = await client.submit(
                        o,
                        v.path,
                        v.payload,
                        v.method,
                        v.id,
                        v.title,
                      );
                      refresh();
                      if (verifiable) {
                        const event = ref.startsWith('manual:')
                          ? 'manual:' + v.path.split('/').at(-2)
                          : 'cash:' + result.id;
                        const number = ref.startsWith('manual:')
                          ? v.path.split('/').at(-2)
                          : v.payload.orderId;
                        const warning = await client.automaticReceipt(o, number, event);
                        Alert.alert('Confirmed', warning || v.title);
                      } else Alert.alert('Confirmed', result?.status ?? v.title);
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
        matches(r, q),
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
            {outletName(r.outlet)} · {location(r)} · {pretty(r.sla)} ·{' '}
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
