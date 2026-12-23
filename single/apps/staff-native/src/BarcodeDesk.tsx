import React, { useState } from 'react';
import { View } from 'react-native';
import { File } from 'expo-file-system';
import { printToFileAsync } from 'expo-print';
import { fromByteArray } from 'base64-js';
import { Text, Alert } from './locale';
import { Button, Choice, Field, s, useWork, pretty } from './ui';
import { stockWorkbook } from '../../staff/src/features/stock-workbook';
import { workbookRows } from './stock32';
import { importCodes, csvRows, labelSheet } from './barcode33';
import { systemPrint } from './systemPrint';
const heading = ['SKU', 'Barcode', 'Label', 'Units', 'Alternative SKU', 'Stock only'];
export function BarcodeDesk({ d, path }: { d: any; path: string }) {
  const { client, refresh } = useWork();
  const [tab, show] = useState('Links'),
    [q, find] = useState(''),
    [id, pick] = useState(''),
    [count, set] = useState('1'),
    [batch, preview] = useState<ReturnType<typeof importCodes>>([]);
  const share = (rows: string[][]) =>
    client.output(
      'data:application/octet-stream;base64,' + fromByteArray(stockWorkbook(rows)),
      true,
      'xlsx',
    );
  const events = (d.events ?? []).filter((e: any) =>
    JSON.stringify(e).toLowerCase().includes(q.trim().toLowerCase()),
  );
  const links = d.links.filter((l: any) => l.state === 'active');
  const link = links.find((l: any) => l.id === id);
  const product = (l: any) => d.products.find((p: any) => p.id === l.item_id);
  async function labels(print: boolean) {
    if (!link || !d.settings.labels) throw Error('Select an active barcode');
    const width = d.settings.labelWidth,
      height = d.settings.labelHeight,
      p = product(link);
    const html = labelSheet(
      link.code,
      p.name,
      [p.sku, link.details.label].join(' · '),
      width,
      height,
      Number(count),
    );
    const pdf = await printToFileAsync({
      html,
      width: (width * 72) / 25.4,
      height: (height * 72) / 25.4,
      base64: !print,
    });
    try {
      if (pdf.numberOfPages !== Number(count)) throw Error('Check the paper size');
      if (print) await systemPrint(pdf.uri);
      else if (pdf.base64)
        await client.output('data:application/pdf;base64,' + pdf.base64, true, 'pdf');
    } finally {
      new File(pdf.uri).delete();
    }
  }
  return (
    <View style={s.card}>
      <Choice
        label="Barcode workspace"
        value={tab}
        set={show}
        items={[
          'Links',
          'Activity',
          ...(d.access.register ? ['Import'] : []),
          ...(d.settings?.labels ? ['Labels'] : []),
        ].map((id) => ({ id, name: id }))}
      />
      {tab === 'Activity' && (
        <>
          <Field label="Event, operator, barcode or order" value={q} onChangeText={find} />
          <View style={s.row}>
            {['sale', 'matched', 'unknown', 'verify', 'conflict'].map((k) => (
              <Button
                key={k}
                small
                light={q !== k}
                title={pretty(k)}
                onPress={() => find(q === k ? '' : k)}
              />
            ))}
          </View>
          <Button
            title={'Export events · ' + events.length}
            disabled={!events.length}
            onPress={async () => {
              await share([
                ['Date', 'Operator', 'Event', 'Device', 'Details'],
                ...events.map((e: any) => [
                  e.created,
                  e.name,
                  e.action,
                  e.details.device || '',
                  JSON.stringify(e.details.data),
                ]),
              ]);
            }}
          />
          {events.map((e: any) => (
            <View key={e.id} style={s.card}>
              <Text style={s.h}>
                {e.action} · {e.name}
              </Text>
              <Text style={s.small}>
                {new Date(e.created).toLocaleString()} ·{' '}
                {Object.entries(e.details.data ?? {})
                  .map(([k, v]) => pretty(k) + ' ' + v)
                  .join(' · ')}
              </Text>
            </View>
          ))}
        </>
      )}
      {tab === 'Import' && d.access.register && (
        <>
          <Button
            light
            title="Download barcode worksheet"
            onPress={async () => {
              await share([
                heading,
                ...d.products
                  .filter((v: any) => v.sku)
                  .slice(0, 250)
                  .map((p: any) => [p.sku, '', '', '', '', '']),
              ]);
            }}
          />
          <Button
            title="Review CSV or XLSX"
            onPress={async () => {
              preview([]);
              const f = await File.pickFileAsync({});
              if (f.canceled) return;
              if (!f.result.size || f.result.size > 1000000) throw Error('Limit file size to 1 MB');
              const rows = /\.xlsx$/i.test(f.result.name)
                ? workbookRows(await f.result.bytes())
                : csvRows(await f.result.text());
              preview(
                importCodes(
                  rows.filter((r, i) => !i || r.slice(1).some(Boolean)),
                  d.products,
                  d.links
                    .filter((l: any) => ['active', 'pending'].includes(l.state))
                    .map((l: any) => l.code),
                ),
              );
            }}
          />
          {batch.map((v) => (
            <Text key={v.code} style={s.text}>
              {d.products.find((p: any) => p.id === v.item)?.name} · {v.code} · {v.units} ×{' '}
              {v.label} · {v.stockOnly ? 'Stock only' : 'Sales'}
            </Text>
          ))}
          {!!batch.length && (
            <Button
              title={'Submit for review · ' + batch.length}
              onPress={async () => {
                await client.api(path, { action: 'register', entries: batch });
                preview([]);
                refresh();
                Alert.alert('Registration submitted');
              }}
            />
          )}
        </>
      )}
      {tab === 'Labels' && d.settings.labels && (
        <>
          <Text style={s.h}>
            Code 128 · {d.settings.labelWidth} × {d.settings.labelHeight} mm
          </Text>
          <Choice
            label="Active barcode"
            value={id}
            set={pick}
            items={links.map((l: any) => ({ id: l.id, name: product(l)?.name + ' · ' + l.code }))}
          />
          <Field
            label="Copies · 1–100"
            value={count}
            onChangeText={set}
            keyboardType="number-pad"
          />
          <Button disabled={!link} title="Print labels" onPress={() => labels(true)} />
          <Button light disabled={!link} title="Share label PDF" onPress={() => labels(false)} />
        </>
      )}
    </View>
  );
}
