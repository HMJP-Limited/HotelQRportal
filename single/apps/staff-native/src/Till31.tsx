import { dayLines, variants, paymentState, billNumber, type Archive } from './finance34';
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
  const snapshot = client.read(o, 'finance-cache'),
    shift = client.read(o, 'finance-shift'),
    [date, day] = useState(''),
    [variant, choose] = useState<string>(variants[0]),
    [value, enter] = useState(''),
    [id, pick] = useState(''),
    [reason, note] = useState(''),
    [checks, verify] = useState<Record<string, string>>({}),
    posted = client.read(o, 'finance-last');
  const archives = client.records(o, 'finance-archive:').reverse();
  const review = client.read(o, 'finance-review');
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

    enter('');
    pick('');
    refresh();
  }
  const zone = snapshot?.zone || client.hotelZone(o) || 'Africa/Lagos';
  const today = date || batch?.date || shiftDate(Date.now(), zone);
  const [summary, showSummary] = useState(false);
  React.useEffect(() => {
    verify({});
    pick('');
    note('');
    enter('');
  }, [batch?.id, o.id]);
  const daily = summary
    ? dayLines(
        today,
        zone,
        [...archives.map((r) => r.value), ...(batch ? [batch] : [])],
        [
          ...client.records(o, 'local-order:').map((r) => r.value),
          ...jobs.map((j) => ({
            id: j.id,
            state: j.problem ? 'Review' : 'Waiting',
            currency: j.currency,
            at: j.created,
            amount: j.body.expectedTotalMinor,
            vat: j.totals?.ofWhichVat,
            service: j.totals?.serviceCharge,
          })),
        ],
        variant,
      )
    : [];
  const [archive, selectArchive] = useState('');
  const [expanded, expand] = useState(false);

  return (
    <>
      <Text style={s.h}>
        {o.nameI18n.en} · {snapshot?.date || 'Sync required'}
      </Text>
      <Text style={s.text}>
        Use one designated collector per bill. Offline entries are provisional. Confirm credited
        payments after reconnecting.
      </Text>
      <Button light title="Offline daily summary" onPress={() => showSummary(!summary)} />
      {summary && (
        <View style={s.card}>
          <Field
            label="Service day · YYYY-MM-DD"
            value={date}
            placeholder={today}
            onChangeText={day}
          />
          <Choice
            label="Report contents"
            items={variants.map((id) => ({ id, name: id }))}
            value={variant}
            set={choose}
          />
          {/^\d{4}-\d\d-\d\d$/.test(today) &&
          Number.isFinite(Date.parse(today)) &&
          new Date(today).toISOString().startsWith(today) ? (
            <>
              {daily.map((l, i) => (
                <Text key={i} style={s.text}>
                  {l}
                </Text>
              ))}
              <ReportSlip lines={[o.nameI18n.en, client.user.name, ...daily]} />
            </>
          ) : (
            <Text style={s.text}>Check date</Text>
          )}
        </View>
      )}
      {!!archives.length && (
        <Button
          light
          title={'Archived shifts · ' + archives.length}
          onPress={() => expand(!expanded)}
        />
      )}
      {expanded &&
        archives.map(({ value, ref }) => {
          const v: Archive = value;
          return (
            <View key={ref} style={s.card}>
              <Button
                light
                title={
                  v.date +
                  ' · ' +
                  ref.slice(-8) +
                  ' · ' +
                  v.entries.length +
                  ' · ' +
                  money(v.expected)
                }
                onPress={() => selectArchive(archive === ref ? '' : ref)}
              />
              {archive === ref && (
                <>
                  {v.entries.map((e) => (
                    <View key={e.id} style={s.card}>
                      <Text style={s.h}>
                        {billNumber(v, e)} · {money(e.amount)}
                      </Text>
                      <Text style={s.text}>
                        {paymentNames[e.method]} · {paymentState(v, e)}
                      </Text>
                      <Button
                        light
                        small
                        title="Print archived copy"
                        onPress={() =>
                          client.print(o, async () => {
                            Alert.alert(await client.archivedTicket(o, ref, e.id));
                          })
                        }
                      />
                    </View>
                  ))}
                  <ReportSlip
                    lines={[
                      'ARCHIVED SHIFT • COPY',
                      o.nameI18n.en,
                      v.date,
                      ref.slice('finance-archive:'.length),
                      ...v.entries.map((e) =>
                        [
                          billNumber(v, e),
                          paymentNames[e.method],
                          money(e.amount),
                          paymentState(v, e),
                        ].join(' '),
                      ),
                      'Expected cash ' + money(v.expected),
                    ]}
                  />
                </>
              )}
            </View>
          );
        })}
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
              refresh();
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
          {batch.closed && (
            <>
              {review?.id === batch.id && (
                <Text style={s.text}>
                  {review.failed ? 'Review failed · Retry when connected' : 'Review checked'} ·{' '}
                  {new Date(review.at).toLocaleString()}
                </Text>
              )}
              <Button
                disabled={!online || pending}
                title={shift.sent ? 'Refresh review status' : 'Upload for review'}
                onPress={async () => {
                  await client.reviewBatch(o, batch.id);
                  refresh();
                }}
              />
            </>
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
                  await client.reviewBatch(o, batch.id, { checks: rows, reason });
                  note('');
                  verify({});
                  refresh();
                }}
              />
            </>
          )}
        </>
      )}
    </>
  );
}
