import React, { useState } from 'react';
import { View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { randomUUID } from 'expo-crypto';
import { csvRows } from './pilot29';
import { Text, Alert } from './locale';
import { Button, Field, s, useFeed, useWork, money } from './ui';
import { orders } from './client';

export function ExportPage({ rows, name }: { rows: Record<string, unknown>[]; name: string }) {
  if (!rows?.length) return null;
  return (
    <Button
      light
      small
      title="Export page · CSV"
      onPress={async () => {
        const file = new File(Paths.cache, name + '-' + randomUUID() + '.csv');
        try {
          file.create();
          file.write(csvRows(rows));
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
              name="order-revisions-minor"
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
