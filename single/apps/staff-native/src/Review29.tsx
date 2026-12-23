import { currencyRows, reconciliation } from './pilot30';
import React, { useState } from 'react';
import { View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { randomUUID } from 'expo-crypto';
import { csvRows } from './pilot29';
import { Text, Alert } from './locale';
import { Button, Field, s, useFeed, useWork, money } from './ui';
import { orders } from './client';

export function ExportPage({
  rows,
  name,
  load,
}: {
  load?: () => Promise<Record<string, unknown>[]>;
  rows: Record<string, unknown>[];
  name: string;
}) {
  if (!rows?.length && !load) return null;
  return (
    <Button
      light
      small
      title="Export all matching rows · CSV"
      onPress={async () => {
        const file = new File(Paths.cache, name + '-' + randomUUID() + '.csv');
        try {
          file.create();
          const all = load ? await load() : rows;
          if (!all.length) throw Error('No records to export');
          file.write(csvRows(currencyRows(all)));
          await Sharing.shareAsync(file.uri, { mimeType: 'text/csv' });
        } finally {
          if (file.exists) file.delete();
        }
      }}
    />
  );
}
type Delta = { station: string; quantity: number; item: string };
export function Review29({ finance = false }: { finance?: boolean }) {
  const { o, client, online, access } = useWork();
  const [open, set] = useState(false),
    [page, go] = useState(1),
    [ref, find] = useState(''),
    [search, select] = useState('');
  const url = orders + '/outlets/' + o.id + '/revisions';
  const allowed = finance
    ? access.has('manager', 'property_admin', 'accountant')
    : access.has('manager', 'property_admin', 'kitchen', 'bar');
  const { data, status } = useFeed(
    allowed && open && online ? url + '?page=' + page + '&ref=' + encodeURIComponent(search) : '',
    20000,
  );
  if (!allowed || !online) return null;
  return (
    <View style={s.col}>
      <Button
        small
        light
        title={open ? 'Close revisions' : finance ? 'Changes and exemptions' : 'Amendment tickets'}
        onPress={() => set(!open)}
      />
      {open && (
        <>
          {finance && <ChargeReport key={o.id} />}
          <Field label="Order number" value={ref} maxLength={100} onChangeText={find} />
          <Button
            light
            small
            title="Search"
            onPress={() => {
              go(1);
              select(ref.trim());
            }}
          />
          {status}
          {data?.rows?.map((r: any) => (
            <View key={r.id} style={s.card}>
              <Text style={s.h}>
                #{r.number} · R{r.revision}
              </Text>
              <Text style={s.small}>
                {new Date(r.at).toLocaleString()} · {r.status}
              </Text>
              {finance && (
                <>
                  <Text style={s.text}>
                    {r.operator} · {r.reason}
                  </Text>
                  {!!r.waiver && <Text style={s.text}>Exempt · {r.waiver}</Text>}
                  {r.units != null && (
                    <Text style={s.small}>
                      {r.units} {r.unit}
                    </Text>
                  )}
                  {r.afterMinor != null && (
                    <Text style={s.h}>
                      {money(r.beforeMinor, r.currency)} → {money(r.afterMinor, r.currency)}
                    </Text>
                  )}
                </>
              )}
              {r.delta.map((d: Delta, n: number) => (
                <Text key={n} style={s.text}>
                  {d.station} · {d.quantity > 0 ? '+' : ''}
                  {d.quantity} × {d.item}
                </Text>
              ))}
              {!finance &&
                (['kot', 'bot'] as const).map((kind) => {
                  const bar = kind === 'bot';
                  if (
                    !access.has('manager', 'property_admin', bar ? 'bar' : 'kitchen') ||
                    !r.delta.some((d: Delta) => (d.station === 'bar') === bar)
                  )
                    return null;
                  return (
                    <Button
                      key={kind}
                      small
                      title={bar ? 'Print bar changes' : 'Print kitchen changes'}
                      onPress={async () =>
                        client.print(o, async () => {
                          const pdf = await client.pdf(url + '/' + r.id + '/' + kind);
                          if (
                            client.paused ||
                            client.closed ||
                            !client.outlets.some((x) => x.id === o.id)
                          )
                            throw Error('Sign in again');
                          const result = await client.output(
                            pdf,
                            false,
                            'pdf',
                            bar ? 'bar' : 'kitchen',
                            false,
                            o,
                          );
                          Alert.alert(result, 'Check paper');
                        })
                      }
                    />
                  );
                })}
            </View>
          ))}
          {!data?.rows?.length && <Text style={s.small}>No records</Text>}
          {finance && (
            <ExportPage
              name="order-revisions"
              load={async () => {
                const all: any[] = [];
                for (let i = 1; ; i++) {
                  const page = await client.api(
                    url + '?page=' + i + '&ref=' + encodeURIComponent(search),
                  );
                  all.push(...page.rows);
                  if (!page.next) break;
                }
                return all;
              }}
              rows={data?.rows?.map((r: any) => ({ ...r, delta: JSON.stringify(r.delta) }))}
            />
          )}
          <View style={s.row}>
            <Button
              small
              light
              title="Previous"
              disabled={page <= 1}
              onPress={() => go(page - 1)}
            />
            <Text style={s.small}>{page}</Text>
            <Button small light title="Next" disabled={!data?.next} onPress={() => go(page + 1)} />
          </View>
        </>
      )}
    </View>
  );
}

function ChargeReport() {
  const { client, o, online } = useWork();
  const today = new Date().toISOString().slice(0, 10);
  const [from, start] = useState(today),
    [to, end] = useState(today),
    [shift, register] = useState(''),
    [filter, search] = useState('');
  const [items, set] = useState<any[]>(),
    [busy, wait] = useState(false);
  const selected =
    items?.filter((r) =>
      [r.number, r.waiter, r.cashier, r.manager, r.shift, r.settlement]
        .join(' ')
        .toLowerCase()
        .includes(filter.toLowerCase().trim()),
    ) ?? [];
  const report = reconciliation(selected);
  const average = (key: string) => {
    const times = selected.map((r) => r[key]).filter((v) => Number.isFinite(v) && v >= 0);
    return times.length
      ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) + ' min (' + times.length + ')'
      : '—';
  };
  async function load() {
    wait(true);
    set(undefined);
    try {
      const rows: any[] = [];
      let cursor = '';
      do {
        if (client.closed || client.paused || !client.outlets.some((x) => x.id === o.id))
          throw Error('Check outlet access');
        const url =
          orders +
          '/outlets/' +
          o.id +
          '/charge-report?from=' +
          encodeURIComponent(from) +
          '&to=' +
          encodeURIComponent(to) +
          (shift ? '&shift=' + encodeURIComponent(shift.trim()) : '') +
          (cursor ? '&cursor=' + cursor : '');
        const result = await client.api(url);
        rows.push(...result.rows);
        cursor = result.next;
      } while (cursor);
      set(rows);
    } finally {
      wait(false);
    }
  }
  return (
    <View style={s.card}>
      <Text style={s.h}>Service charge reconciliation</Text>
      <Text style={s.small}>
        Order dates at this outlet · Up to 93 days. Open includes partially paid bills. Posted and
        adjusted bills are separate from settled bills.
      </Text>
      <Field
        label="From · YYYY-MM-DD"
        editable={!busy}
        value={from}
        onChangeText={(v) => {
          set(undefined);
          start(v);
        }}
      />
      <Field
        label="Through · YYYY-MM-DD"
        editable={!busy}
        value={to}
        onChangeText={(v) => {
          set(undefined);
          end(v);
        }}
      />
      <Field
        label="Till shift ID · optional"
        editable={!busy}
        value={shift}
        onChangeText={(v) => {
          set(undefined);
          register(v);
        }}
      />
      <Button
        title={busy ? 'Collecting records…' : 'Run reconciliation'}
        disabled={!online || busy}
        onPress={load}
      />
      {items && (
        <>
          <Field
            label="Order, waiter, cashier, manager or settlement"
            value={filter}
            onChangeText={search}
          />
          <Text style={s.cap}>{selected.length} matching orders</Text>
          <Text style={s.small}>
            Average preparation · {average('prepMinutes')} · Delivery · {average('deliveryMinutes')}
          </Text>
          {report.map(([code, r]) => (
            <View key={code} style={s.col}>
              <Text style={s.h}>Net charges · {money(r.net, code)}</Text>
              <Text style={s.small}>
                {r.trays} trays · {r.people} guests
              </Text>
              {Object.entries({
                'Known gross': r.net! + r.waived!,
                Exempt: r.waived,
                Settled: r.settled,
                'On open bills': r.open,
                'Room postings': r.posted,
                'Adjusted bills': r.adjusted,
                'Internal bills': r.internal,
              }).map(([name, value]) => (
                <View key={name} style={s.row}>
                  <Text style={[s.text, s.fill]}>{name}</Text>
                  <Text style={s.text}>{money(value, code)}</Text>
                </View>
              ))}
              {!!r.unknown && (
                <Text style={s.small}>
                  Original rate unavailable for {r.unknown} older exemptions. Gross excludes these
                  exemptions.
                </Text>
              )}
            </View>
          ))}
          <ExportPage rows={selected} name="service-charges" />
          {selected.slice(0, 10).map((row) => (
            <View key={row.number} style={s.col}>
              <Text style={s.text}>
                #{row.number} · {money(row.chargeMinor, row.currency)} · {row.settlement}
              </Text>
              {!!row.reason && (
                <Text style={s.small}>
                  Exempt · {row.manager} · {row.reason}
                </Text>
              )}
            </View>
          ))}
          {selected.length > 10 && (
            <Text style={s.small}>Showing ten entries. Export includes every matching order.</Text>
          )}
        </>
      )}
    </View>
  );
}
