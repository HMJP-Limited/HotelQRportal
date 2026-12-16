import React, { useState } from 'react';
import { View, Text, Alert, Linking } from 'react-native';
import { Action, minor } from './Action';
import { s, Button, Choice, Field, Tabs, Documents, money, pretty, useFeed, useWork } from './ui';
import { orders } from './client';
export function Cashier() {
  const { o } = useWork(),
    base = '/staff/outlets/' + o.id;
  const [tab, set] = useState('manual-payments'),
    [q, search] = useState(''),
    [cursor, page] = useState(''),
    [ref, print] = useState('');
  const path = base + '/' + tab;
  const { data, status } = useFeed(
    path +
      (tab === 'settlements'
        ? ''
        : '?number=' + encodeURIComponent(q) + (cursor ? '&cursor=' + cursor : '')),
    20000,
  );
  const devices = useFeed(base + '/equipment');
  const bills = tab === 'till' ? data?.orders : data;
  return (
    <>
      <Tabs
        value={tab}
        set={(id) => {
          set(id);
          page('');
          search('');
        }}
        items={{
          'manual-payments': 'Transfer & POS',
          till: 'Cash till',
          settlements: 'Settlement',
        }}
      />
      <View style={s.card}>
        <Field label="Bill or receipt number" value={ref} onChangeText={print} />
        {!!ref.trim() && <Documents reference={ref.trim()} />}
      </View>
      {status}
      {tab === 'settlements' ? (
        <>
          <Action
            path={path}
            title="Reconcile statement"
            fields={[
              'provider',
              'batch',
              { key: 'lines', label: 'One row per line · reference,currency,amount', multi: true },
            ]}
            body={({ provider, batch, lines }) => ({
              provider,
              batch,
              lines: lines.split('\n').map((line: string) => {
                const [reference, currency, amount] = line.split(',').map((s) => s.trim());
                return { reference, currency, amountMinor: minor(amount!) };
              }),
            })}
          />
          {data?.map((row: any) => (
            <View key={row.id} style={s.card}>
              <Text style={s.text}>
                {row.reference} · {money(row.amountMinor, row.currency)}
              </Text>
              <Text style={s.small}>
                {row.batch} · {row.paymentId ? 'Matched' : 'Needs review'}
              </Text>
            </View>
          ))}
        </>
      ) : (
        <>
          <Field
            label="Search payments"
            value={q}
            onChangeText={(v) => {
              page('');
              search(v);
            }}
          />
          {tab === 'till' && data && (
            <View style={s.card}>
              <Text style={s.h}>{data.shift?.registerName || 'No open till'}</Text>
              {data.shift ? (
                <Action
                  title="Close till"
                  path={path + '/' + data.shift.id + '/close'}
                  fields={['countedMinor']}
                  after={(r) =>
                    Alert.alert(
                      'Till closed',
                      'Variance ' + money(r.countedMinor - r.expectedMinor, data.currency),
                    )
                  }
                />
              ) : (
                <Action
                  title="Open till"
                  path={path + '/open'}
                  fields={['registerName', 'openingMinor']}
                />
              )}
            </View>
          )}
          {bills?.length === 0 && <Text style={s.text}>No matching payments</Text>}
          {bills?.map((b: any) => (
            <View key={b.id} style={s.card}>
              <Text style={s.h}>{b.number}</Text>
              <Text style={s.text}>
                {pretty(b.method || b.status)} · {money(b.dueMinor, b.currency || data.currency)}{' '}
                due
              </Text>
              {tab === 'manual-payments' ? (
                <>
                  {b.method === 'manual_pos' && devices.data?.terminal && (
                    <Action
                      title="Send to terminal"
                      path={base + '/equipment/' + b.id + '/terminal'}
                      body={{ amountMinor: b.dueMinor, currency: b.currency }}
                      after={() => Alert.alert('Amount sent', 'Check the terminal for approval.')}
                    />
                  )}
                  <Action
                    title="Confirm payment"
                    path={path + '/' + b.id + '/confirm'}
                    fields={[
                      { key: 'reference', label: 'Bank credit or approved POS reference' },
                      'amountMinor',
                    ]}
                    warning={'Verify credit for ' + b.number + ' before marking paid.'}
                    body={({ reference, amountMinor }) => {
                      if (amountMinor !== b.dueMinor) throw Error('Amount must match the balance');
                      return { reference, amountMinor };
                    }}
                  />
                </>
              ) : (
                data.shift && (
                  <>
                    {b.dueMinor > 0 && (
                      <Action
                        title="Collect cash"
                        path={path + '/collect'}
                        fields={[
                          { key: 'amountMinor', initial: b.dueMinor / 100 },
                          'tenderedMinor',
                        ]}
                        body={(v) => {
                          if (v.amountMinor > b.dueMinor || v.tenderedMinor < v.amountMinor)
                            throw Error('Check amount received');
                          return { ...v, orderId: b.id, shiftId: data.shift.id };
                        }}
                        after={(r) =>
                          Alert.alert(
                            'Cash received',
                            r?.drawerFailed ? 'Check cash drawer' : 'Collection recorded',
                          )
                        }
                      />
                    )}
                    {b.refundMinor > 0 && (
                      <Action
                        title={'Record refund · ' + money(b.refundMinor, data.currency)}
                        path={path + '/payout'}
                        body={(v) => ({
                          ...v,
                          orderId: b.id,
                          shiftId: data.shift.id,
                          amountMinor: b.refundMinor,
                          tenderedMinor: b.refundMinor,
                        })}
                      />
                    )}
                  </>
                )
              )}
              <Documents reference={b.number} />
            </View>
          ))}
          {data?.nextCursor && <Button title="Next" onPress={() => page(data.nextCursor)} />}
          {!!cursor && <Button light title="First page" onPress={() => page('')} />}
        </>
      )}
    </>
  );
}
export function Checks() {
  const { o, access } = useWork(),
    base = '/staff/outlets/' + o.id + '/checks';
  const [id, select] = useState('');
  const { data, status } = useFeed(base, 15000),
    menu = useFeed(orders + '/outlets/' + o.id);
  const check = data?.find((r: any) => r.tableId === id);
  const rooms = menu.data?.rooms.filter((r: any) => r.roomChargeAvailable) || [];
  return (
    <>
      {status}
      {menu.status}
      <Choice label="Table" items={menu.data?.tables || []} value={id} set={select} />
      {id &&
        data &&
        (check ? (
          <>
            <Action title="Close check" path={base + '/' + check.id + '/close'} />
            {check.rounds.map((r: any) => (
              <View key={r.id} style={s.card}>
                <Text style={s.h}>
                  {r.number} · {money(r.dueMinor, menu.data?.currency)} due
                </Text>
                {r.lines.map((l: any) => (
                  <Text key={l.id} style={s.text}>
                    {l.quantity} × {l.name} · {money(l.amountMinor, menu.data?.currency)}
                  </Text>
                ))}
                {access.has('cashier') && r.dueMinor > 0 && (
                  <View style={s.row}>
                    {['card', 'bank_transfer', 'room']
                      .filter((m) =>
                        m === 'card'
                          ? menu.data?.cardAvailable
                          : m === 'room'
                            ? rooms.length
                            : menu.data?.bankTransferAvailable,
                      )
                      .map((method) => (
                        <Action
                          key={method}
                          title={pretty(method)}
                          path={base + '/' + check.id + '/rounds/' + r.id + '/pay'}
                          fields={[
                            { key: 'amountMinor', initial: r.dueMinor / 100 },
                            ...(method === 'room'
                              ? [{ key: 'roomId', items: rooms }, 'guestName']
                              : ['email']),
                          ]}
                          body={(v) => ({ ...v, method })}
                          after={(r) => {
                            if (r.checkoutUrl?.startsWith('https://'))
                              void Linking.openURL(r.checkoutUrl);
                            else Alert.alert('Payment requested');
                          }}
                        />
                      ))}
                  </View>
                )}
                <Documents reference={r.number} />
              </View>
            ))}
          </>
        ) : (
          <Action title="Open table check" path={base} body={(v) => ({ ...v, tableId: id })} />
        ))}
      {data?.map((r: any) => (
        <Button
          light
          key={r.id}
          title={
            'Table ' +
            (menu.data?.tables.find((t: any) => t.id === r.tableId)?.label || '') +
            ' · ' +
            r.rounds.length +
            ' rounds'
          }
          onPress={() => select(r.tableId)}
        />
      ))}
    </>
  );
}
export function Handover() {
  const { o } = useWork(),
    base = '/staff/outlets/' + o.id + '/handover';
  const [cursor, page] = useState('');
  const { data, status } = useFeed(base + (cursor ? '?cursor=' + cursor : ''), 15000);
  return (
    <>
      {status}
      {data?.orders.map((t: any) => (
        <View key={t.id} style={s.card}>
          <Text style={s.h}>
            {t.number} · {pretty(t.status)}
          </Text>
          <Text style={s.text}>
            {t.owner} · {t.next}
          </Text>
          <Action
            title="Assign runner"
            path={base + '/' + t.id + '/assign'}
            fields={[{ key: 'runnerId', items: data.runners }, 'reason']}
            body={{ revision: t.revision }}
          />
          {['failed', 'dlq'].includes(t.printStatus) && (
            <Action title="Retry print" path={'/staff/orders/' + t.id + '/print/retry'} />
          )}
        </View>
      ))}
      {data?.nextCursor && <Button title="Next" onPress={() => page(data.nextCursor)} />}
      {!!cursor && <Button title="Start" onPress={() => page('')} />}
    </>
  );
}
export function Folios() {
  const { o } = useWork();
  const [id, set] = useState('');
  const { data, status } = useFeed('/staff/reception/rooms', 15000),
    rooms = data?.filter((r: any) => r.propertyId === o.propertyId) || [];
  const stay = rooms.find((r: any) => r.id === id)?.stays[0],
    base = '/staff/reception/stays/' + stay?.id;
  const charges = useFeed(stay ? base : '', 15000);
  return (
    <>
      {status}
      <Choice label="Room" items={rooms} value={id} set={set} />
      {id &&
        (stay ? (
          <>
            <Text style={s.h}>{stay.folioRef}</Text>
            <Action
              path={base}
              title={stay.canCharge ? 'Block room charges' : 'Allow room charges'}
              body={{ action: 'charging', canCharge: !stay.canCharge }}
            />
            <Action
              path={base}
              title="Move room"
              fields={[{ key: 'roomId', items: rooms.filter((r: any) => !r.stays.length) }]}
              body={(v) => ({ ...v, action: 'move' })}
            />
            <Action path={'/admin/room-stays/' + id} title="Check out" danger method="DELETE" />
            {charges.status}
            {charges.data?.map((r: any) => (
              <View key={r.id} style={s.card}>
                <Text style={s.h}>
                  {r.number} · {r.outlet}
                </Text>
                <Text style={s.text}>
                  {r.status} · {money(r.outstandingMinor, r.currency)} outstanding
                </Text>
                {r.items.map((i: any, j: number) => (
                  <Text key={j} style={s.text}>
                    {i.quantity} × {i.name}
                  </Text>
                ))}
              </View>
            ))}
          </>
        ) : (
          <Action
            path="/admin/room-stays"
            title="Check in"
            fields={['folioRef', 'guestName']}
            body={{ roomId: id }}
          />
        ))}
    </>
  );
}
