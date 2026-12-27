import React, { useState } from 'react';
import { View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { fromByteArray } from 'base64-js';
import { stockWorkbook } from '../../staff/src/features/stock-workbook';
import { Text } from './locale';
import { Button, Field, s, useWork, useFeed } from './ui';
import { countCatalogue, scanCount, countAccess, type SheetData } from './count-sheet';
import type { Client } from './client';
import type { Outlet } from './policy';

const cache = 'feed:count-items';
export function prepared(c: Client, o: Outlet) {
  const data: SheetData | undefined = c.read(o, cache);
  return !c.closed && Date.now() < c.deadline && countAccess(data, c.assignmentKey(o), Date.now())
    ? data
    : undefined;
}
type Draft = { id: string; source: string; qty: number; at: number };
export function CountSheet() {
  const { client: c, o, online } = useWork();
  const { data, status } = useFeed(online ? '/staff/sku/' + o.propertyId : '');
  const [permission, request] = useCameraPermissions();
  const [camera, scan] = useState(false),
    [code, find] = useState(''),
    [quantity, enter] = useState('');
  const [draft, set] = useState<Draft[]>(() => c.read(o, 'count-lines') ?? []);
  const catalogue = online && data ? countCatalogue(data, o.id) : prepared(c, o)?.catalogue;
  if (online && !data) return status;
  if (!catalogue?.length)
    return (
      <Text style={s.text}>
        No eligible stock at this outlet. Check access, routing and tracking online.
      </Text>
    );
  const item = scanCount(catalogue, code);
  const units = (item?.units ?? 0) * Number(quantity);
  const save = (rows: Draft[]) => {
    if (!online && !prepared(c, o)) throw Error('Refresh the count list online.');
    c.save(o, 'count-lines', rows);
    set(rows);
    find('');
    enter('');
  };
  const rows = draft.map((line) => ({
    ...line,
    item: catalogue.find((p) => p.id === line.id && p.source === line.source),
  }));
  return (
    <View style={s.card}>
      <Text style={s.h}>Physical worksheet · {o.nameI18n.en}</Text>
      <Text style={s.small}>
        {catalogue.length} products · Count at the supplying outlet. Each entry replaces the
        previous count. Review before posting through the inventory desk.
      </Text>
      {online && (
        <Button
          title="Save product list for 8 hours"
          onPress={() => {
            c.save(o, cache, { key: c.assignmentKey(o), at: Date.now(), catalogue });
            scan(false);
            find('');
            enter('');
          }}
        />
      )}
      <Button
        light
        title={camera ? 'Stop camera' : 'Scan a barcode'}
        onPress={async () => {
          if (!camera && !permission?.granted && !(await request()).granted)
            throw Error('Allow camera access to scan.');
          scan(!camera);
        }}
      />
      {camera && (
        <CameraView
          style={{ height: 190 }}
          barcodeScannerSettings={{
            barcodeTypes: ['ean13', 'ean8', 'upc_a', 'code128', 'code39', 'qr'],
          }}
          onBarcodeScanned={({ data }) => {
            if (data && data.length <= 100) {
              scan(false);
              find(data);
              enter('');
            }
          }}
        />
      )}
      <Field
        label="SKU or barcode"
        value={code}
        onChangeText={(v) => {
          find(v);
          enter('');
        }}
        maxLength={100}
      />
      {!!code && !item && (
        <Text style={s.small}>No unique tracked product. Check the code and supplying outlet.</Text>
      )}
      {item && (
        <>
          <Text style={s.text}>
            {item.name} · {item.units} units per pack ·{' '}
            {item.source === 'shared' ? 'Shared stock' : o.nameI18n.en}
          </Text>
          <Field
            label={item.units === 1 ? 'Total units counted' : 'Total packs counted'}
            value={quantity}
            onChangeText={enter}
            keyboardType="number-pad"
            maxLength={8}
          />
          <Button
            title={'Save count · ' + (Number.isSafeInteger(units) ? units : 0) + ' units'}
            disabled={!/^\d{1,8}$/.test(quantity) || units > 99999999}
            onPress={() =>
              save([
                ...draft.filter((l) => l.id !== item.id),
                { id: item.id, source: item.source, qty: units, at: Date.now() },
              ])
            }
          />
        </>
      )}
      <Text style={s.h}>{rows.length} draft counts</Text>
      {rows.map((l) => (
        <Button
          key={l.id}
          light
          title={(l.item?.name ?? 'Recount required') + ' · ' + l.qty + ' · Remove'}
          onPress={() => save(draft.filter((d) => d.id !== l.id))}
        />
      ))}
      <Button
        title="Export checked worksheet"
        disabled={!online || !rows.length || rows.some((l) => !l.item)}
        onPress={async () => {
          const file = stockWorkbook([
            ['Outlet', 'Source', 'Product', 'SKU', 'Units', 'Counted UTC'],
            ...rows.map((l) => [
              o.nameI18n.en,
              l.source,
              l.item!.name,
              l.item!.sku ?? '',
              String(l.qty),
              new Date(l.at).toISOString(),
            ]),
          ]);
          await c.output(
            'data:application/octet-stream;base64,' + fromByteArray(file),
            true,
            'xlsx',
          );
        }}
      />
    </View>
  );
}
