import React, { useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Text, Alert } from './locale';
import { Button, Field, Choice, s, useWork, money } from './ui';
import { amount31, record31, shiftDate, paymentNames, type Entry31 } from './pilot31';
import { ReportSlip } from './Breakfast31';
import { Details } from './Action';

export function OfflineTill() {
  const { client, o, online, refresh } = useWork(),
    root = '/staff/outlets/' + o.id + '/offline-finance';
  const [snapshot, set] = useState(() => client.read(o, 'finance-cache')),
    [shift, update] = useState(() => client.read(o, 'finance-shift')),
    [value, enter] = useState(''),
    [id, pick] = useState(''),
    [reason, note] = useState(''),
    [checks, verify] = useState<Record<string, string>>({}),
    [posted, done] = useState(() => client.read(o, 'finance-last'));
  const batch = shift?.batch,
    entries: Entry31[] = batch?.entries || [],
    expected =
      batch?.baseline + entries.reduce((n, e) => n + (e.tendered !== null ? e.amount : 0), 0);
  const jobs = client.jobs(o),
    local = jobs
      .filter(
        (j) =>
          !j.problem &&
          !j.expired &&
          j.currency === 'NGN' &&
          j.body?.outletId === o.id &&
          snapshot?.methods?.includes(j.body?.payment?.method) &&
          j.body.requestId === j.id &&
          !client.read(o, 'replaying:' + j.id) &&
          j.created >= snapshot?.at,
      )
      .map((j) => ({
        order: null,
        request: j.id,
        amount: j.body.expectedTotalMinor,
        method: j.body.payment.method,
        localMethod: j.body.payment.method,
        revision: 1,
        number: 'Local ' + j.id.slice(0, 8),
        location: j.label,
      })),
    pending = entries.some((e) => e.request && jobs.some((j) => j.id === e.request)),
    available = [...local, ...(snapshot?.orders ?? [])].filter(
      (r: any) =>
        r.amount > 0 &&
        snapshot.methods.includes(r.method) &&
        !entries.some((e) => (r.request ? e.request === r.request : e.order === r.order)),
    ),
    bill = available.find((r: any) => (r.request || r.order) === id);
  const number = (e: Entry31) =>
    e.request
      ? 'Local ' + e.request.slice(0, 8)
      : snapshot.orders.find((v: any) => v.order === e.order)?.number;
  function valid() {
    const t = Date.now();
    if (
      !snapshot?.day ||
      t < snapshot.at ||
      t - snapshot.at >= 86400000 ||
      shiftDate(t, snapshot.zone) !== snapshot.date ||
      !client.profile?.cash ||
      t >= client.deadline
    )
      throw Error('Refresh the business day on an approved cashier device.');
  }
  function save(v: any) {
    const stored = client.read(o, 'finance-shift');
    if (JSON.stringify(stored) !== JSON.stringify(shift))
      throw Error('Reopen the shift before continuing');
    client.save(o, 'finance-shift', v);
    update(v);
    enter('');
    pick('');
    refresh();
  }
  function complete(result: any) {
    client.save(o, 'finance-archive:' + batch.id, {
      date: snapshot.date,
      entries,
      expected,
      result,
    });
    client.save(o, 'finance-last', result);
    client.save(o, 'finance-cache');
    set(undefined);
    done(result);
    save(undefined);
    note('');
    verify({});
  }
  return (
    <>
      <Text style={s.h}>
        {o.nameI18n.en} · {snapshot?.date || 'Sync required'}
      </Text>
      <Text style={s.text}>
        Use one designated collector per bill. Offline entries are provisional. Confirm credited
        payments after reconnecting.
      </Text>
      {client
        .records(o, 'finance-archive:')
        .reverse()
        .slice(0, 30)
        .map(({ value: v, ref }) => (
          <View key={ref} style={s.card}>
            <Text style={s.h}>
              {v.date} · {v.entries.length} · {money(v.expected)}
            </Text>
            {entries
              .slice()
              .reverse()
              .map((e) => (
                <View key={e.id} style={s.card}>
                  <Text style={s.h}>
                    {number(e)} · {money(e.amount)}
                  </Text>
                  <Text style={s.small}>
                    {e.tendered != null
                      ? 'Cash received · Change ' + money(e.tendered - e.amount)
                      : paymentNames[e.method] + ' · Pending verification'}
                  </Text>
                  <Button
                    small
                    light
                    title="Print provisional record"
                    onPress={() =>
                      client.print(o, async () => {
                        Alert.alert(await client.collectionTicket(o, e.id));
                      })
                    }
                  />
                </View>
              ))}
            <ReportSlip
              lines={[
                'RECONCILED • COPY',
                o.nameI18n.en,
                v.date,
                ...v.entries.map((e: Entry31) =>
                  [e.order || e.request, paymentNames[e.method], money(e.amount)].join(' '),
                ),
                'Expected cash ' + money(v.expected),
              ]}
            />
          </View>
        ))}
      {!batch && (
        <>
          <Button
            disabled={!online}
            title="Sync till"
            onPress={async () => {
              const r = await client.api(root);
              if (!r.day) throw Error('Open the business day first');
              const data = { ...r, at: Date.now() };
              client.save(o, 'finance-cache', data);
              set(data);
              done(null);
            }}
          />
          {snapshot && (
            <>
              <Text style={s.text}>
                {available.length} outstanding · {new Date(snapshot.at).toLocaleString()}
              </Text>
              {snapshot.shift ? (
                <Text style={s.h}>Existing float · {money(snapshot.shift.opening)}</Text>
              ) : (
                <Field label="Opening float" value={value} onChangeText={enter} />
              )}
              <Button
                title="Open offline shift"
                disabled={online}
                onPress={() => {
                  valid();
                  const opening = snapshot.shift?.opening ?? amount31(value);
                  save({
                    batch: {
                      id: randomUUID(),
                      day: snapshot.day,
                      date: snapshot.date,
                      opening,
                      baseline: snapshot.shift?.baseline ?? opening,
                      opened: Date.now(),
                      shift: snapshot.shift?.id ?? null,
                      entries: [],
                    },
                  });
                }}
              />
            </>
          )}
          {posted && (
            <>
              <Text style={s.h}>Last reconciliation</Text>
              <Details data={posted} />
            </>
          )}
        </>
      )}
      {batch && (
        <>
          <Text style={s.h}>
            {batch.closed ? 'Closed' : 'Open'} · {entries.length} entries · Drawer {money(expected)}
          </Text>
          {!batch.closed && (
            <>
              <Choice
                label="Unpaid bill"
                items={available.map((r: any) => ({
                  id: r.request || r.order,
                  name: r.number + ' · ' + r.location + ' · ' + money(r.amount),
                }))}
                value={id}
                set={(v) => {
                  enter('');
                  pick(v);
                }}
              />
              {bill && (
                <View style={s.card}>
                  <Text style={s.h}>
                    {paymentNames[bill.method]} · {money(bill.amount)}
                  </Text>
                  <Field
                    label={
                      bill.method === 'cash_on_delivery'
                        ? 'Cash tendered'
                        : 'Approved transaction reference'
                    }
                    value={value}
                    onChangeText={enter}
                  />
                  <Button
                    disabled={online}
                    title="Record provisional collection"
                    onPress={() => {
                      valid();
                      const e = record31(entries, bill, value, Date.now(), randomUUID());
                      save({ batch: { ...batch, entries: [...entries, e] } });
                      Alert.alert(
                        e.tendered !== null
                          ? 'Change ' + money(e.tendered - e.amount)
                          : 'Awaiting reconciliation',
                      );
                    }}
                  />
                  <Button
                    light
                    title="Cancel"
                    onPress={() => {
                      pick('');
                      enter('');
                    }}
                  />
                </View>
              )}
              {!bill && (
                <>
                  <Field
                    label="Counted drawer including float"
                    value={value}
                    onChangeText={enter}
                  />
                  <Button
                    title="Close and freeze shift"
                    onPress={() => {
                      const counted = amount31(value);
                      Alert.alert('Close shift?', 'Variance ' + money(counted - expected), [
                        { text: 'Back' },
                        {
                          text: 'Close shift',
                          onPress: () => save({ batch: { ...batch, counted, closed: Date.now() } }),
                        },
                      ]);
                    }}
                  />
                </>
              )}
            </>
          )}
          {entries
            .slice()
            .reverse()
            .map((e) => (
              <View key={e.id} style={s.card}>
                <Text style={s.h}>
                  {number(e)} · {money(e.amount)}
                </Text>
                <Text style={s.small}>
                  {e.tendered != null
                    ? 'Cash received · Change ' + money(e.tendered - e.amount)
                    : paymentNames[e.method] + ' · Pending verification'}
                </Text>
                <Button
                  small
                  light
                  title="Print provisional record"
                  onPress={() =>
                    client.print(o, async () => {
                      Alert.alert(await client.collectionTicket(o, e.id));
                    })
                  }
                />
              </View>
            ))}
          <ReportSlip
            lines={[
              'OFFLINE - PROVISIONAL',
              o.nameI18n.en,
              batch.date,
              batch.id,
              'Opening ' + money(batch.opening),
              ...entries.map(
                (e) => number(e) + ' ' + paymentNames[e.method] + ' ' + money(e.amount),
              ),
              'Expected ' + money(expected),
              batch.closed ? 'Counted ' + money(batch.counted) : 'OPEN',
            ]}
          />
          {pending && (
            <Text style={s.small}>
              Sync the linked local orders before uploading the shift. Review any failed order with
              Finance.
            </Text>
          )}
          {batch.closed && !shift.sent && (
            <Button
              disabled={!online || pending}
              title="Upload for review"
              onPress={async () => {
                const r = await client.api(root + '/submit', batch);
                if (r.result) complete(r.result);
                else save({ batch, sent: true });
              }}
            />
          )}
          {shift.sent && (
            <>
              {entries
                .filter((e) => e.reference)
                .map((e) => (
                  <Field
                    key={e.id}
                    label={
                      paymentNames[e.method] +
                      ' · ' +
                      money(e.amount) +
                      ' · ' +
                      number(e) +
                      ' · re-enter bank reference or REJECT with reason'
                    }
                    value={checks[e.id] || ''}
                    onChangeText={(v) => verify({ ...checks, [e.id]: v })}
                  />
                ))}
              <Field label="Review and variance notes" value={reason} onChangeText={note} />
              <Button
                disabled={!online}
                title="Confirm verified amounts and reconcile"
                onPress={async () => {
                  const rows = entries
                    .filter((e) => e.reference)
                    .map((e) => {
                      const v = checks[e.id]?.trim() || '';
                      if (/^REJECT .{5,}$/i.test(v))
                        return { id: e.id, reject: v.slice(7), reference: null };
                      if (v.toUpperCase() !== e.reference)
                        throw Error('Check each reference against the bank record');
                      return { id: e.id, reference: v.toUpperCase(), reject: null };
                    });
                  complete(
                    await client.api(root + '/reconcile', {
                      id: batch.id,
                      checked: true,
                      reason,
                      checks: rows,
                    }),
                  );
                }}
              />
            </>
          )}
        </>
      )}
    </>
  );
}
