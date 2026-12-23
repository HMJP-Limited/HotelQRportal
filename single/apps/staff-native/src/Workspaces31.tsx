import { fromByteArray } from 'base64-js';
import React, { useState, useContext, createContext } from 'react';
import { View } from 'react-native';
import { Text, Alert } from './locale';
import { Button, Field, Choice, Sheet, s, useFeed, useWork, money, pretty } from './ui';
import { Action, Details } from './Action';
import { Transactions } from './Register31';
import { Breakfast, ReportSlip } from './Breakfast31';
import { SplitBoard, useReceiver } from './Split31';
import { Stores } from './Stores31';
import { OfflineTill } from './Till31';
import { paymentNames } from './pilot31';
const Receiver = createContext<ReturnType<typeof useReceiver> | null>(null);
export function StationReceiver({ children }: { children: React.ReactNode }) {
  const board = useReceiver();
  return <Receiver.Provider value={board}>{children}</Receiver.Provider>;
}
export function Workspaces({ search }: { search: string }) {
  const { o, access, online, client } = useWork(),
    [tab, show] = useState('');
  const b = useContext(Receiver)!;
  const hotel = o.propertyId;
  const breakfast = useFeed(online ? '/staff/breakfast/' + hotel + '/access' : '', 60000);
  const sku = useFeed(online ? '/staff/sku/properties' : '', 60000).data?.find(
    (p: any) => p.id === hotel,
  );
  const options = useFeed(online ? '/staff/transactions/' + o.id : '', 60000).data;
  const actions: Record<string, React.ReactNode> = {
    'My shifts': online && <Schedules />,
    Breakfast: breakfast.data?.view && <Breakfast />,
    'Split orders': b.enabled && <SplitBoard board={b} />,
    Transactions: !!(options?.options?.length || options?.reviews?.length) && <Transactions />,
    'Owner & director': online &&
      access.has('waiter', 'cashier', 'manager', 'property_admin', 'accountant', 'front_desk') && (
        <Owners />
      ),
    'Offline till': access.has('cashier') &&
      !!(client.profile?.cash || client.read(o, 'finance-shift')) && <OfflineTill />,
    'SKU & barcodes': sku && <Stores inventory={false} />,
    'Store & inventory': sku?.inventory && <Stores inventory />,
  };
  const labels = Object.keys(actions).filter(
    (k) => actions[k] && k.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const pending = b.list.filter(
    (t) => t.destination === o.id && t.work && t.stage === 'waiting',
  ).length;
  return (
    <>
      {!!labels.length && (
        <View style={s.card}>
          <Text style={s.cap}>Shift tools · {o.nameI18n.en}</Text>
          <View style={s.row}>
            {labels.map((k) => (
              <Button
                key={k}
                small
                light
                flex
                title={
                  k +
                  (k === 'Split orders' && pending
                    ? ' · ' + pending
                    : k === 'Transactions' && options?.reviews.length
                      ? ' · ' + options.reviews.length
                      : '')
                }
                onPress={() => show(k)}
              />
            ))}
          </View>
        </View>
      )}
      {actions[tab] && (
        <Sheet title={tab} close={() => show('')}>
          {actions[tab]}
        </Sheet>
      )}
    </>
  );
}
function Schedules() {
  const { o, client } = useWork(),
    [period, pick] = useState<any>(),
    [mode, choose] = useState('mine');
  const { data, status } = useFeed('/staff/properties/' + o.propertyId + '/my-shifts', 30000);
  const site = data?.outlets.find((x: any) => x.id === o.id);
  const opt = useFeed('/staff/pos-summary/options').data?.find((v: any) => v.id === o.id);
  const path =
    period && opt
      ? '/staff/pos-summary?site=' +
        o.id +
        '&print=1&mode=' +
        mode +
        '&start=' +
        period.day +
        '&end=' +
        period.day +
        (period.from ? '&startTime=' + period.from + '&endTime=' + period.to : '')
      : '';
  const { data: r, status: loading } = useFeed(path);
  return (
    <>
      {status}
      {site && (
        <>
          <Text style={s.h}>
            {site.name} · {data.zone}
          </Text>
          {site.current && <Text style={s.h}>On shift · {site.current.name}</Text>}
          {!!site.off.length && <Text style={s.small}>Days off · {site.off.join(', ')}</Text>}
          {!!site.ambiguous.length && (
            <Text style={s.text}>Schedule needs review · {site.ambiguous.join(', ')}</Text>
          )}
          {opt && (
            <Choice
              label="Report scope"
              value={mode}
              set={choose}
              items={[
                { id: 'mine', name: 'My activity' },
                ...(opt.finance ? [{ id: 'outlet', name: 'Whole outlet' }] : []),
              ]}
            />
          )}
          <Button small light title="Today" onPress={() => pick({ day: data.today })} />
          {[site.previous, site.current, ...site.periods]
            .filter((v, i, all) => v && all.findIndex((p) => p?.start === v.start) === i)
            .map((v: any) => (
              <Button
                small
                light={period?.start !== v.start}
                key={v.start}
                title={
                  v.name +
                  ' · ' +
                  v.day +
                  ' · ' +
                  v.from +
                  ' – ' +
                  v.to +
                  (v.to < v.from ? ' (+1 day)' : '')
                }
                onPress={() => pick(v)}
              />
            ))}
        </>
      )}
      {loading}
      {r && (
        <View style={s.card}>
          {Object.entries(r.totals).map(([k, v]) => (
            <Text key={k} style={s.text}>
              {pretty(k)} · {['orders', 'cancelled'].includes(k) ? String(v) : money(v, r.currency)}
            </Text>
          ))}
          <Button
            title="Print shift summary"
            onPress={async () => {
              const issued = await client.api(path + '&issue=print&variant=full');
              const { documentPdf } = await import('../../staff/src/desktop/summary-document');
              const pdf = await documentPdf(issued, 'full');
              await client.print(o, async () => {
                const result = await client.output(
                  'data:application/pdf;base64,' + fromByteArray(new Uint8Array(pdf)),
                  false,
                  'pdf',
                  'receipt',
                  false,
                  o,
                );
                Alert.alert(result);
              });
            }}
          />
        </View>
      )}
    </>
  );
}
const ownerPath = '/staff/owner-orders/';
function purpose(people: any[]) {
  return [
    { key: 'beneficiary', items: people },
    { key: 'purpose', options: ['Personal meal', 'Business hospitality'] },
    { key: 'occasion', optional: true },
    { key: 'guests', initial: '1' },
  ];
}
function details(v: any) {
  return {
    beneficiary: v.beneficiary,
    purpose: v.purpose,
    occasion: v.occasion || '',
    guests: Number(v.guests),
  };
}
export function OwnerRequest({ attempt, done }: { attempt: any; done: () => void }) {
  const { o, online, client } = useWork(),
    path = ownerPath + o.propertyId;
  const { data } = useFeed(online ? path + '?view=directory' : '');
  const people = data?.people.filter((p: any) => p.id !== client.user.id);
  if (!people?.length) return null;
  const { payment: _payment, expectedTotalMinor, requestId, ...draft } = attempt.body;
  return (
    <Action
      path={path}
      title="Owner / Director order"
      warning={
        'Request approval for ' + money(expectedTotalMinor) + '. No guest payment will be taken.'
      }
      fields={purpose(people)}
      body={(v) => ({
        action: 'request',
        id: requestId,
        ...details(v),
        expected: expectedTotalMinor,
        draft,
      })}
      after={() => {
        done();
        Alert.alert('Request submitted', 'Check Owner & director for the decision.');
      }}
    />
  );
}
function Owners() {
  const { o, client } = useWork(),
    path = ownerPath + o.propertyId,
    [input, enter] = useState(''),
    [number, find] = useState(''),
    [day, date] = useState('');
  const { data: b, status } = useFeed(
    path + (day ? '?from=' + encodeURIComponent(day) : '?view=inbox'),
    15000,
  );
  const bill = useFeed(number ? path + '/convertible?number=' + encodeURIComponent(number) : '');
  const rows = b?.entries.filter((r: any) => r.outletId === o.id) ?? [];
  return (
    <>
      {status}
      <Field label="Statement date · blank for pending decisions" value={day} onChangeText={date} />
      {b?.canConvert && (
        <>
          <Field label="Unpaid order number" value={input} onChangeText={enter} />
          <Button title="Check conversion" onPress={() => find(input.trim())} />
          {bill.status}
          {bill.data && (
            <View style={s.card}>
              <Details data={bill.data} />
              <Action
                title="Convert order"
                fields={[
                  ...purpose(b.people.filter((p: any) => p.id !== client.user.id)),
                  'reason',
                ]}
                path={path}
                body={(v) => ({
                  action: 'convert',
                  id: v.requestId,
                  guestOrder: bill.data.id,
                  financialRevision: bill.data.financialRevision,
                  expected: bill.data.totalMinor,
                  reason: v.reason,
                  ...details(v),
                })}
                after={() => find('')}
              />
            </View>
          )}
        </>
      )}
      {!!rows.length && (
        <ReportSlip
          lines={[
            b.hotel,
            'Owner / Director',
            day || 'Pending',
            ...rows.map((r: any) =>
              [r.number || r.id.slice(0, 8), r.state, money(r.amount)].join(' '),
            ),
          ]}
        />
      )}
      {rows.map((r: any) => (
        <View key={r.id} style={s.card}>
          <Text style={s.h}>
            {r.number || 'Request'} · {money(r.amount)} · {pretty(r.state)}
          </Text>
          <Details
            data={{
              beneficiary: r.beneficiary,
              purpose: r.purpose,
              occasion: r.occasion,
              reminder: r.reminder,
              lines: r.lines,
              history: r.history,
            }}
          />
          {r.actions.map((decision: string) => (
            <Action
              key={decision}
              title={pretty(decision)}
              path={path}
              fields={[
                { key: 'reason', optional: decision === 'confirm' },
                ...(decision === 'personal'
                  ? [
                      {
                        key: 'method',
                        items: b.methods.map((id: string) => ({ id, name: paymentNames[id] })),
                      },
                    ]
                  : []),
                ...(decision === 'reassign' ? [{ key: 'beneficiary', items: r.reassignTo }] : []),
              ]}
              body={{ action: 'decide', decision, id: r.id, revision: r.revision }}
            />
          ))}
        </View>
      ))}
    </>
  );
}
