import React, { useState } from 'react';
import { Image, View } from 'react-native';
import { fromByteArray, toByteArray } from 'base64-js';
import { strToU8, zipSync } from 'fflate';
import { stockWorkbook } from '../../staff/src/features/stock-workbook';
import { Button, s, useWork } from './ui';
import { Text } from './locale';
export function Photo({ path }: { path: string }) {
  const { client } = useWork();
  const [image, set] = useState('');
  return image ? (
    <Image
      resizeMode="contain"
      source={{ uri: 'data:image/jpeg;base64,' + image }}
      style={{ width: '100%', height: 230 }}
    />
  ) : (
    <Button
      small
      light
      title="View photo"
      onPress={async () => set((await client.api(path)).image)}
    />
  );
}
export function StockTools({ d, rows, q, path }: { d: any; rows: any[]; q: string; path: string }) {
  const { client, o } = useWork();
  const [cursor, next] = useState<string | null>('');
  const cols = ['ref', 'section', 'product', 'location', 'state', 'date', 'alert', 'detail'];
  async function share(bytes: Uint8Array, ext: string) {
    await client.output('data:application/octet-stream;base64,' + fromByteArray(bytes), true, ext);
  }
  return (
    <View style={s.card}>
      <Button
        small
        light
        title="Export filtered Excel report"
        disabled={!rows.length}
        onPress={() =>
          share(
            stockWorkbook([cols, ...rows.map((r) => cols.map((k) => String(r[k] ?? '')))]),
            'xlsx',
          )
        }
      />
      {d.forms.some((f: any) => f.action === 'ApprovalRule') && (
        <>
          <Text style={s.small}>
            Property audit archive · Includes staff names and original photos. Store securely.
          </Text>
          <Button
            small
            light
            title={
              cursor === null
                ? 'Archive complete'
                : cursor
                  ? 'Export next archive page'
                  : 'Export archive ZIP'
            }
            disabled={cursor === null}
            onPress={async () => {
              const data = await client.api(
                path +
                  '?archive=' +
                  encodeURIComponent(cursor || '') +
                  '&search=' +
                  encodeURIComponent(q),
              );
              if (data.property !== o.propertyId) throw Error('Check the selected property');
              const files: Record<string, Uint8Array> = {};
              const records = data.rows.map(({ image, ...row }: any) => {
                if (image && /^[a-f0-9-]+$/i.test(row.request))
                  files[row.request + '.jpg'] = toByteArray(image);
                return row;
              });
              files['actions.json'] = strToU8(JSON.stringify(records, null, 2));
              await share(zipSync(files), 'zip');
              next(data.next);
            }}
          />
          {cursor !== '' && <Button small light title="Start again" onPress={() => next('')} />}
        </>
      )}
      {d.proposals?.map((p: any, i: number) => (
        <View key={i}>
          <Text style={s.h}>
            {p.name} · {p.cost}
          </Text>
          <Text style={s.small}>
            {p.source} · {p.lines}
          </Text>
        </View>
      ))}
    </View>
  );
}
