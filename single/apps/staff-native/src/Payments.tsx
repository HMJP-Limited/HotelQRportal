import { nativeOrderTimes } from './order-times';
import { ChargeDetails } from './Changes';
import { outstanding } from './Control';
import { Amend } from './Amend';
import { formats } from './i18n';
import { Text, Alert } from './locale';
import { tint } from './theme';
import { Readiness } from './Control';
import { useLanguage } from './locale';
import { Recovery } from './Overview';
import { Tools, FinalShift } from './PrintCentre';
import { paymentTotals } from './mobile';
import React, { useEffect, useState } from 'react';
import { View, Linking, Pressable } from 'react-native';
import { canSplit, bill } from './safety';
import { statementRows } from './statement';
import { Action, Details } from './Action';
import { s, Button, Choice, Field, Tabs, Documents, money, pretty, useFeed, useWork } from './ui';
import { orders } from './client';
function TerminalStatus({ bill: b, base }: { bill: any; base: string }) {
  const { client, o, online, refresh } = useWork();
  const key = 'terminal:' + b.id;
  const [watch, setWatch] = useState<number>(() => client.read(o, key) ?? 0);
  const [notice, note] = useState('');
  const pending = client.read(o, key);
  useEffect(() => {
    setWatch(pending || 0);
  }, [pending]);
  useEffect(() => {
    if (!watch || !online) return;
    let active = true;
    note('Waiting for terminal approval…');
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!active || client.closed) return;
      if (Date.now() - watch > 120000) {
        note('Approval not confirmed. Check the original transaction.');
        setWatch(0);
        return;
      }
      try {
        const state = await client.api(base + '/manual-payments/' + b.id + '/terminal-status', {});
        if (!active || client.closed) return;
        if (state.final === 'declined' || state.final === 'expired') {
          client.finishTerminal(o, key, watch, state.final, b.number);
          setWatch(0);
          note(pretty(state.final));
          refresh();
          return;
        }
        if (state.paymentId) {
          if (!client.finishTerminal(o, key, watch, 'Paid', b.number)) return;
          setWatch(0);
          const warning = await client.automaticReceipt(o, b.number, 'manual:' + b.id);
          if (!client.closed) Alert.alert('Terminal payment confirmed', warning || b.number);
          refresh();
          return;
        }
      } catch {
        if (!active) return;
        note('Awaiting verification. Do not send the amount again.');
      }
      if (active) timer = setTimeout(poll, 5000);
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [watch, online, client, o.id, b.id, base]);
  const start = () => {
    const at = Date.now();
    client.save(o, key, at);
    setWatch(at);
    note('Waiting for terminal approval…');
  };
  return (
    <View style={{ gap: 8 }}>
      {watch === 0 && !client.read(o, key) && (
        <Action
          title="Send to terminal"
          path={base + '/equipment/' + b.id + '/terminal'}
          body={{ amountMinor: b.dueMinor, currency: b.currency }}
          after={start}
        />
      )}
      {!!pending && (
        <Text style={s.small}>
          Original request · {new Date(pending).toLocaleTimeString()} ·{' '}
          {money(b.dueMinor, b.currency)} due
        </Text>
      )}
      {!!notice && <Text style={s.small}>{notice}</Text>}
      {!watch && !!client.read(o, key) && (
        <Button small title="Check terminal again" onPress={start} />
      )}
    </View>
  );
}
function TerminalRecovery() {
  const { client, o, online, refresh, access } = useWork();
  const [busy, checking] = useState(false),
    [expanded, toggle] = useState(false);
  if (!access.has('cashier')) return null;
  const list = client.records(o, 'terminal:').sort((a, b) => a.created - b.created);
  const recent = client.read(o, 'pos-log') || [];
  if (!list.length && !recent.length) return null;
  return (
    <View style={s.card}>
      <Text style={s.h}>Terminal recovery · {list.length}</Text>
      {list.map(({ ref, value }) => {
        const state = client.read(o, 'recovery:' + ref);
        return (
          <View key={ref}>
            <Text style={s.text}>
              {state?.number || ref.slice(9)} ·{' '}
              {state?.due != null ? money(state.due, state.currency) : 'Balance pending'}
            </Text>
            <Text style={s.small}>
              {state?.closed
                ? 'Supervisor review required'
                : state?.next
                  ? 'Retry after ' + new Date(state.next).toLocaleTimeString()
                  : 'Awaiting verification'}{' '}
              · {new Date(value).toLocaleDateString()}
            </Text>
            <Button
              small
              key={ref}
              title={
                'Check original · ' + ref.slice(-6) + ' · ' + new Date(value).toLocaleTimeString()
              }
              disabled={busy || !online}
              onPress={async () => {
                checking(true);
                try {
                  const msg = await client.recoverTerminal(o, ref, value, true);
                  if (msg) Alert.alert('Terminal recovery', msg);
                  refresh();
                } catch {
                  Alert.alert(
                    'Verification unavailable',
                    'Check the original transaction before collecting payment.',
                  );
                } finally {
                  checking(false);
                }
              }}
            />
          </View>
        );
      })}
      {!!recent.length && (
        <Button
          small
          light
          title={'Recent results · ' + recent.length}
          onPress={() => toggle(!expanded)}
        />
      )}
      {expanded &&
        recent.map((r: any, i: number) => (
          <Text key={i} style={s.small}>
            {r.number} · {pretty(r.status)} · {new Date(r.at).toLocaleString()}
          </Text>
        ))}
    </View>
  );
}
export function Cashier() {
  const [unmatched, only] = useState(false),
    [match, lookup] = useState('');
  const [reviewOnly, changeView] = useState(false);
  const { t } = useLanguage();
  const [offset, setOffset] = useState(0);
  const [channel, chooseChannel] = useState('all');
  const work = useWork();
  const waiting = outstanding(work);
  const { o, initialValue, client } = work,
    base = '/staff/outlets/' + o.id;
  const [tab, set] = useState('manual-payments'),
    [q, search] = useState(initialValue ?? ''),
    [cursor, page] = useState(''),
    [ref, print] = useState('');
  const [closed, finish] = useState<{ id: string; variance: string }>();
  useEffect(() => {
    const target = client.read(o, 'collect-target');
    if (!target) return;
    client.save(o, 'collect-target');
    if (Date.now() - target.at > 60000) return;
    chooseChannel('all');
    set(target.method === 'cash_on_delivery' ? 'till' : 'manual-payments');
    search(target.number);
    print(target.number);
    page('');
    setOffset(0);
  }, [o.id, client]);
  const path = base + '/' + tab;
  const { data, status } = useFeed(
    path +
      (tab === 'settlements' || tab === 'manual-payments'
        ? ''
        : '?number=' + encodeURIComponent(q) + (cursor ? '&cursor=' + cursor : '')),
    15000,
  );
  const devices = useFeed(base + '/equipment');
  const bank = useFeed('/staff/pos-operations/bank/' + o.id);
  const manual = tab === 'manual-payments';
  const matching = manual
    ? (data?.orders ?? []).filter(
        (b: any) =>
          (channel === 'all' || channel === b.method) &&
          [
            b.number,
            b.dailyNumber,
            b.recordId,
            b.id,
            b.method,
            b.method === 'manual_pos' ? 'POS' : 'Bank transfer',
            b.guestName,
            b.outletName,
            b.currency,
            (b.dueMinor / 100).toFixed(2),
            b.room,
            b.table,
            b.location,
            b.reference,
            ...(b.items || []).map((i: any) => i.name),
          ]
            .join(' ')
            .toLowerCase()
            .includes(q.trim().replace(/^#/, '').toLowerCase()),
      )
    : [];
  const start = offset >= matching.length ? 0 : offset;
  const bills = manual ? matching.slice(start, start + 15) : data?.orders;
  const paging =
    manual && matching.length > 15 ? (
      <View style={s.row}>
        <Button
          small
          light
          title="Previous"
          disabled={!start}
          onPress={() => setOffset(start - 15)}
        />
        <Text style={s.small}>
          {start + 1}–{Math.min(start + 15, matching.length)} / {matching.length}
        </Text>
        <Button
          small
          light
          title="Next"
          disabled={start + 15 >= matching.length}
          onPress={() => setOffset(start + 15)}
        />
      </View>
    ) : null;
  const pending = ['terminal:', 'manual:', 'cash:', 'checkout:', 'split:'].reduce(
    (n, key) => n + client.records(o, key).length,
    0,
  );
  if (reviewOnly)
    return (
      <>
        <Button light title="Back to cashier" onPress={() => changeView(false)} />
        <Text style={s.h}>Payment recovery · {pending}</Text>
        <Text style={s.small}>
          Check the original payment and provider reference before collecting again.
        </Text>
        <Recovery />
        <TerminalRecovery />
        {!pending && <Text style={s.text}>No local payments waiting for review.</Text>}
      </>
    );
  return (
    <>
      <Button
        small
        light
        title={t('Payment recovery') + ' · ' + pending}
        onPress={() => changeView(true)}
      />
      {closed && <FinalShift {...closed} />}
      <Recovery />
      <TerminalRecovery />
      <Tabs
        value={tab}
        set={(id) => {
          set(id);
          setOffset(0);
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
        {!!devices.data && (
          <Text style={s.small}>
            {devices.data.drawer
              ? 'Drawer configured · Check cable and key position before testing'
              : 'No drawer configured for this outlet'}
          </Text>
        )}
        {devices.data?.drawer && (
          <Action
            title="Open cash drawer"
            fields={['reason']}
            body={(v) => v}
            path={base + '/equipment/drawer'}
            warning="This opens the outlet cash drawer. Enter the reason for the audit log."
          />
        )}
        <Field label="Bill or receipt number" value={ref} onChangeText={print} />
        <Tools compact initial={ref} />
        {!!ref.trim() && <Documents reference={ref.trim()} />}
        <Amend reference={ref} />
      </View>
      {status}
      {tab === 'settlements' ? (
        <>
          <Action
            path={path}
            title="Reconcile statement"
            fields={[
              { key: 'provider', options: ['paystack', 'stripe', 'flutterwave'] },
              'batch',
              { key: 'lines', label: 'One row per line · reference,currency,amount', multi: true },
            ]}
            body={({ provider, batch, lines }) => ({
              provider,
              batch,
              lines: statementRows(lines),
            })}
          />
          <Field label="Find batch or reference" value={match} onChangeText={lookup} />
          <Button
            light={!unmatched}
            title={'Unmatched only · ' + (data ?? []).filter((r: any) => !r.paymentId).length}
            onPress={() => only(!unmatched)}
          />
          {data
            ?.filter(
              (row: any) =>
                (!unmatched || !row.paymentId) &&
                [row.batch, row.reference]
                  .join(' ')
                  .toLowerCase()
                  .includes(match.trim().toLowerCase()),
            )
            .map((row: any) => (
              <View key={row.id} style={s.card}>
                <Text style={s.text}>
                  {row.reference} · {money(row.amountMinor, row.currency)}
                </Text>
                <Text style={s.small}>
                  {row.batch} · {row.paymentId ? 'Matched' : 'Needs review'}
                </Text>
                {!row.paymentId && <SettlementReview key={o.id + row.id} id={row.id} />}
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
              setOffset(0);
              search(v);
            }}
          />
          {manual && (
            <Tabs
              items={{ all: 'All methods', manual_pos: 'POS', manual_transfer: 'Transfer' }}
              value={channel}
              set={(v) => {
                chooseChannel(v);
                setOffset(0);
              }}
            />
          )}
          {manual && data && (
            <View style={[s.card, { backgroundColor: tint('#e4eee6') }]}>
              <Text style={s.cap}>
                {t('Payments to verify')} · {matching.length}
                {data.limited ? '+' : ''}
              </Text>
              {paymentTotals(matching).map(([code, amount]) => (
                <Text key={code} style={s.title}>
                  {money(amount, code)}
                </Text>
              ))}
              {data.limited && (
                <Text style={s.small}>{t('Limited results · Update the server')}</Text>
              )}
              {paging}
            </View>
          )}
          {tab === 'till' && data && (
            <View style={s.card}>
              <Text style={s.h}>{data.shift?.registerName || 'No open till'}</Text>
              {data.day && (
                <Text style={s.text}>
                  Business day · {data.day.businessDate.slice(0, 10)} ·{' '}
                  {pretty(data.day.collectionMode)}
                </Text>
              )}
              {data.day?.businessDate?.slice(0, 10) < data.today && (
                <Text style={s.h}>
                  Previous day still open. Ask Finance to reconcile before starting today.
                </Text>
              )}
              {data.shift && <Readiness />}
              {data.shift && waiting.count > 0 && (
                <Text style={s.text}>
                  Resolve pending work in the sync centre before closing the till.
                </Text>
              )}
              {data.shift ? (
                <Action
                  title="Close till"
                  disabled={!work.online || waiting.count > 0}
                  path={path + '/' + data.shift.id + '/close'}
                  fields={['countedMinor']}
                  after={(r) =>
                    finish({
                      id: 'shift-' + data.shift.id,
                      variance: money(r.countedMinor - r.expectedMinor, data.currency),
                    })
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
          {bills?.length === 0 && <Text style={s.text}>{t('No matching payments')}</Text>}
          {bills?.map((b: any) => (
            <View key={b.id} style={s.card}>
              <View style={s.row}>
                <Text verbatim style={[s.h, s.fill]}>
                  {b.number}
                </Text>
                {b.placedAt && <Text style={s.small}>{nativeOrderTimes(b)}</Text>}
              </View>
              <Text style={s.text}>
                {b.method === 'manual_transfer'
                  ? t('Bank transfer')
                  : b.method === 'manual_pos'
                    ? t('POS terminal')
                    : pretty(b.method || b.status)}{' '}
                · {t('Outstanding balance')}
              </Text>
              <Text
                style={[s.h, { fontVariant: ['tabular-nums'] }]}
                adjustsFontSizeToFit
                numberOfLines={1}
              >
                {money(b.dueMinor, b.currency || data.currency)}
              </Text>
              <ChargeDetails row={b} currency={data.currency} />
              {tab === 'manual-payments' ? (
                <>
                  {b.method === 'manual_pos' && devices.data?.autoVerify ? (
                    <TerminalStatus key={o.id + b.id} bill={b} base={base} />
                  ) : (
                    b.method === 'manual_pos' &&
                    devices.data?.terminal && (
                      <Action
                        title="Send to terminal"
                        path={base + '/equipment/' + b.id + '/terminal'}
                        body={{ amountMinor: b.dueMinor, currency: b.currency }}
                        after={() => Alert.alert('Amount sent', 'Check the terminal for approval.')}
                      />
                    )
                  )}
                  <Action
                    title="Confirm payment"
                    disabled={!!client.read(o, 'manual:' + path + '/' + b.id + '/confirm')}
                    after={async () => {
                      client.save(o, 'terminal:' + b.id);
                      const warning = await client.automaticReceipt(o, b.number, 'manual:' + b.id);
                      Alert.alert('Payment recorded', warning || b.number);
                    }}
                    path={path + '/' + b.id + '/confirm'}
                    fields={[
                      { key: 'reference', label: 'Bank credit or approved POS reference' },
                      { key: 'amountMinor', initial: (b.dueMinor / 100).toFixed(2) },
                      ...(b.method === 'manual_pos' && bank.data?.length
                        ? [
                            {
                              key: 'terminal',
                              label: 'Receiving terminal',
                              items: [
                                { id: 'other', name: 'Other POS' },
                                ...bank.data.map((d: any) => ({
                                  id: d.terminal,
                                  name: 'Moniepoint · ' + d.label + ' · ' + d.terminal,
                                })),
                              ],
                            },
                            {
                              key: 'channel',
                              label: 'Moniepoint channel',
                              options: ['card', 'transfer'],
                              optional: true,
                            },
                            {
                              key: 'checked',
                              label: 'Bank record, reference and amount checked',
                              options: ['Verified'],
                            },
                          ]
                        : []),
                    ]}
                    warning={'Verify credit for ' + b.number + ' before marking paid.'}
                    body={({ reference, amountMinor, terminal, channel, checked }) => {
                      if (amountMinor !== b.dueMinor) throw Error('Amount must match the balance');
                      if (terminal && terminal !== 'other' && !channel)
                        throw Error('Choose card or POS transfer');
                      return {
                        reference,
                        amountMinor,
                        expectedMethod: b.method,
                        ...(terminal && terminal !== 'other'
                          ? { moniepoint: { terminal, channel, checked: checked === 'Verified' } }
                          : {}),
                      };
                    }}
                  />
                </>
              ) : (
                data.shift && (
                  <>
                    {b.dueMinor > 0 && (
                      <Action
                        title="Collect cash"
                        disabled={!!client.read(o, 'cash:' + path + '/collect:' + b.id)}
                        hint={(v) => {
                          const change = Number(v.tenderedMinor) - Number(v.amountMinor);
                          return Number.isFinite(change) && change >= 0
                            ? 'Change due · ' + money(Math.round(change * 100), data.currency)
                            : 'Enter cash received';
                        }}
                        path={path + '/collect'}
                        fields={[
                          { key: 'amountMinor', initial: b.dueMinor / 100 },
                          'tenderedMinor',
                        ]}
                        body={(v) => {
                          if (
                            !v.amountMinor ||
                            v.amountMinor > b.dueMinor ||
                            v.tenderedMinor < v.amountMinor
                          )
                            throw Error('Check amount received');
                          return { ...v, orderId: b.id, shiftId: data.shift.id };
                        }}
                        after={async (r) => {
                          const warning = await client.automaticReceipt(
                            o,
                            b.number,
                            'cash:' + (r?.id ?? b.id),
                          );
                          Alert.alert(
                            'Cash received',
                            [r?.drawerFailed ? 'Check cash drawer' : 'Collection recorded', warning]
                              .filter(Boolean)
                              .join(' · '),
                          );
                        }}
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
              <Amend reference={b.number} />
            </View>
          ))}
          {paging}
          {data?.nextCursor && <Button title="Next" onPress={() => page(data.nextCursor)} />}
          {!!cursor && <Button light title="First page" onPress={() => page('')} />}
        </>
      )}
    </>
  );
}
export function Checks() {
  const { o, access, client, online } = useWork(),
    base = '/staff/outlets/' + o.id + '/checks';
  const [id, select] = useState(''),
    [tableFilter, filterTables] = useState(''),
    [occupancy, see] = useState('All');
  const matchesTable = (label: string) =>
    (label || '').toLowerCase().includes(tableFilter.trim().toLowerCase());
  const { data, status } = useFeed(base, 15000),
    menu = useFeed(orders + '/outlets/' + o.id);
  const [amounts, amount] = useState<Record<string, number>>({});
  const check = data?.find((r: any) => r.tableId === id);
  const totals = bill(
    (check?.rounds ?? []).filter(
      (r: any) => !['cancelled', 'voided', 'expired'].includes(r.status),
    ),
  );
  const rooms = menu.data?.rooms.filter((r: any) => r.roomChargeAvailable) || [];
  const tables = (menu.data?.tables ?? []).map((t: any) => {
    const open = data?.find((r: any) => r.tableId === t.id);
    const due = open
      ? bill(open.rounds.filter((r: any) => !['cancelled', 'voided', 'expired'].includes(r.status)))
          .due
      : 0;
    return { id: t.id, label: String(t.label ?? t.name ?? t.number ?? t.id), open, due };
  });
  const filters = ['All', 'Open', 'Balance due', 'Free'];
  const match = (v: any, k: string) =>
    k === 'All' || (k === 'Free' ? !v.open : k === 'Open' ? !!v.open : v.due > 0);
  return (
    <>
      {status}
      {menu.status}
      <Field label="Find table or order" value={tableFilter} onChangeText={filterTables} />
      {data && !!tables.length && (
        <View style={s.card}>
          <View style={s.row}>
            {filters.map((k) => (
              <Button
                key={k}
                small
                light={occupancy !== k}
                title={k + ' · ' + tables.filter((v: any) => match(v, k)).length}
                onPress={() => see(k)}
              />
            ))}
          </View>
          <View style={s.row}>
            {tables
              .filter(
                (v: any) =>
                  match(v, occupancy) &&
                  (matchesTable(v.label) ||
                    v.open?.rounds.some((r: any) =>
                      matchesTable(String(r.number || r.orderNumber || '')),
                    )),
              )
              .map((v: any) => (
                <Pressable
                  key={v.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: id === v.id }}
                  onPress={() => select(v.id)}
                  style={[
                    s.card,
                    {
                      width: '46%',
                      maxWidth: 195,
                      padding: 12,
                      borderWidth: id === v.id ? 3 : 1,
                      borderColor: id === v.id ? '#318465' : '#82978c',
                      backgroundColor: tint(!v.open ? '#e4eee6' : v.due ? '#f9e7ce' : '#e3ebff'),
                    },
                  ]}
                >
                  <Text style={s.h}>{v.label}</Text>
                  <Text style={s.small}>
                    {v.open ? (v.due ? money(v.due, menu.data.currency) : 'Paid') : 'Free'}
                  </Text>
                </Pressable>
              ))}
          </View>
        </View>
      )}
      <Choice label="Table" items={menu.data?.tables || []} value={id} set={select} />
      {id &&
        data &&
        (check ? (
          <>
            <View style={s.card}>
              <Button
                light
                title="Print combined bill"
                disabled={!online}
                onPress={() =>
                  client.print(o, () =>
                    client.extra(o, 'combined', check.id, base + '/' + check.id + '/print.pdf'),
                  )
                }
              />
              <Text style={s.cap}>Combined bill · {check.rounds.length} rounds</Text>
              <Text style={s.text}>
                Total {money(totals.total, menu.data?.currency)} · Paid{' '}
                {money(totals.paid, menu.data?.currency)}
              </Text>
              <Text style={s.title}>{money(totals.due, menu.data?.currency)} due</Text>
            </View>
            <Action
              disabled={totals.due > 0}
              title="Close check"
              path={base + '/' + check.id + '/close'}
            />
            {check.rounds.map((r: any) => (
              <View key={r.id} style={s.card}>
                <ChargeDetails row={r} currency={menu.data?.currency} />
                <Text style={s.h}>
                  {r.number} · {money(r.dueMinor, menu.data?.currency)} due
                </Text>
                <Text style={s.small}>
                  {pretty(r.paymentMethod)} · Round total {money(r.totalMinor, menu.data?.currency)}
                </Text>
                {r.lines.map((l: any) => (
                  <Text key={l.id} style={s.text}>
                    {l.quantity} × {l.name} · {money(l.amountMinor, menu.data?.currency)}
                  </Text>
                ))}
                {canSplit(r, access.has('cashier')) && (
                  <View style={s.row}>
                    <Choice
                      label="Apply amount"
                      value={String(Math.min(amounts[r.id] ?? r.dueMinor, r.dueMinor))}
                      set={(v) => amount({ ...amounts, [r.id]: Number(v) })}
                      items={[
                        { id: String(r.dueMinor), name: 'Outstanding balance' },
                        ...r.lines
                          .filter((l: any) => l.amountMinor > 0 && l.amountMinor < r.dueMinor)
                          .filter(
                            (l: any, i: number, all: any[]) =>
                              all.findIndex((a) => a.amountMinor === l.amountMinor) === i,
                          )
                          .map((l: any) => ({
                            id: String(l.amountMinor),
                            name: l.name + ' · ' + money(l.amountMinor, menu.data?.currency),
                          })),
                      ]}
                    />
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
                            {
                              key: 'amountMinor',
                              initial: Math.min(amounts[r.id] ?? r.dueMinor, r.dueMinor) / 100,
                            },
                            ...(method === 'room'
                              ? [{ key: 'roomId', items: rooms }, 'guestName']
                              : ['email']),
                          ]}
                          body={(v) => {
                            if (!v.amountMinor || v.amountMinor > r.dueMinor)
                              throw Error('Use an amount within the balance');
                            return { ...v, method };
                          }}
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
function Corrections({ base }: { base: string }) {
  const [q, set] = useState(''),
    [number, find] = useState('');
  const { status, data: r } = useFeed(
    number ? base + '/receipt?number=' + encodeURIComponent(number) : '',
  );
  return (
    <View style={s.card}>
      <Text style={s.h}>Receipt corrections</Text>
      <Field
        label="Receipt number"
        value={q}
        onChangeText={(v) => {
          set(v);
          find('');
        }}
        maxLength={100}
      />
      <Button title="Find receipt" disabled={!q.trim()} onPress={() => find(q.trim())} />
      {status}
      {r && (
        <>
          <Text style={s.h}>
            {r.number} · {money(r.totalMinor, r.currency)}
          </Text>
          <Text style={s.small}>
            {pretty(r.paymentMethod)} · {pretty(r.status)} · Cash collected{' '}
            {money(r.cashCollected, r.currency)} · Returned {money(r.cashRefunded, r.currency)}
          </Text>
          <Details data={r.actions} />
          {['completed', 'delivered', 'completed_with_comp'].includes(r.status) && (
            <Action
              title="Request refund"
              path={'/staff/orders/' + r.id + '/manager-action'}
              fields={[
                {
                  key: 'line',
                  label: 'Refund scope',
                  initial: 'all',
                  items: [
                    { id: 'all', name: 'Entire bill' },
                    ...(r.paymentMethod === 'room_charge'
                      ? []
                      : r.items.map((i: any) => ({
                          id: i.id,
                          name:
                            i.quantity + ' × ' + i.name + ' · ' + money(i.lineMinor, r.currency),
                        }))),
                  ],
                },
                {
                  key: 'stockDisposition',
                  label: 'Selected line stock handling',
                  options: ['none', 'discard', 'return'],
                  initial: 'none',
                },
                'reason',
              ]}
              body={({ line, stockDisposition, reason }) => ({
                action: 'refund',
                reason,
                ...(line === 'all' ? {} : { correctionLineId: line, stockDisposition }),
              })}
            />
          )}
        </>
      )}
    </View>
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
      <Corrections base={base} />
      {data?.orders.map((t: any) => (
        <View key={t.id} style={s.card}>
          <Text style={s.h}>
            {t.number} · {pretty(t.status)}
          </Text>
          <Text style={s.text}>
            {t.owner} · {t.next}
          </Text>
          {t.status === 'ready' && (
            <Action
              title="Assign runner"
              path={base + '/' + t.id + '/assign'}
              fields={[{ key: 'runnerId', items: data.runners }, 'reason']}
              body={{ revision: t.revision }}
            />
          )}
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
  const { o, online, client } = useWork();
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
            <Button
              title="Print A4 folio"
              disabled={!online}
              onPress={() =>
                client.receptionHotel
                  ? client.document(base + '/folio.pdf?print=1')
                  : client.print(o, () =>
                      client.extra(o, 'folio', stay.id, base + '/folio.pdf?print=1', true),
                    )
              }
            />
            <Button
              light
              title="Share A4 folio"
              disabled={!online}
              onPress={() => client.document(base + '/folio.pdf', true)}
            />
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
            <Action
              path={'/admin/room-stays/' + id + '?stayId=' + stay.id}
              title="Check out"
              danger
              method="DELETE"
            />
            {charges.status}
            {charges.data?.map((r: any) => (
              <View key={r.id} style={s.card}>
                <Text style={s.h}>
                  {r.number} · {r.outlet}
                </Text>
                <Text style={s.text}>
                  {r.status} · {money(r.outstandingMinor, r.currency)} outstanding
                </Text>
                {!r.postings.length && <Text style={s.small}>Awaiting posting</Text>}
                {r.postings.map((p: any) => (
                  <Text key={p.id} style={s.text}>
                    {pretty(p.status)} · {money(p.amountMinor, r.currency)}
                  </Text>
                ))}
                {r.items.map((i: any, j: number) => (
                  <Text key={j} style={s.text}>
                    {i.quantity} × {i.name} · {money(i.amountMinor, r.currency)}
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

function SettlementReview({ id }: { id: string }) {
  const { client, o, online, refresh } = useWork();
  const [note, write] = useState(''),
    [show, toggle] = useState(false);
  const path = '/staff/mobile/station/' + o.id;
  const team = useFeed(show ? path : '', 15000);
  const investigation = (team.data?.rows ?? []).filter(
    (x: any) => x.targetId === id && x.after.type === 'settlement',
  );
  const current = team.data?.rows.find(
    (x: any) => x.targetId === id && x.after.type === 'settlement',
  );
  const key = 'settlement-review:' + id;
  const [state, set] = useState<string>(() => client.read(o, key)?.state ?? 'Open');
  return (
    <View>
      <Text style={s.small}>
        Personal follow-up only. Confirm with the provider before changing a payment.
      </Text>
      <Button small light title="Shared investigation" onPress={() => toggle(!show)} />
      {show && (
        <>
          {team.status}
          {current && (
            <Text verbatim style={s.small}>
              {current.operator} · {current.after.status} · {current.after.note}
            </Text>
          )}
          {investigation.slice(1, 8).map((r: any) => (
            <Text key={r.id} verbatim style={s.small}>
              {new Date(r.createdAt).toLocaleString()} · {r.operator} · {r.after.status} ·{' '}
              {r.after.note}
            </Text>
          ))}
          <Field label="Investigation note" value={note} maxLength={280} onChangeText={write} />
          <Button
            small
            title="Send to supervisor"
            disabled={!online || !team.data?.finance || note.trim().length < 3}
            onPress={async () => {
              await client.api(path, {
                type: 'settlement',
                status: 'open',
                note,
                id,
                previous: current?.id ?? null,
              });
              write('');
              refresh();
            }}
          />
        </>
      )}
      <Text style={s.small}>Personal labels</Text>
      <View style={s.row}>
        {['Open', 'Checking provider', 'Supervisor review'].map((label) => (
          <Button
            small
            key={label}
            light={state !== label}
            title={label}
            onPress={() => {
              client.save(o, key, { state: label, at: Date.now() });
              set(label);
            }}
          />
        ))}
      </View>
    </View>
  );
}
