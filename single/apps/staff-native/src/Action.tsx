import { Image } from 'react-native';
import * as Picker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { statementRows, statementPages } from './statement';
import { NativeModules } from 'react-native';
import { name as outletName } from './ui';
import { formats } from './i18n';
import { Alert, Text } from './locale';
import React, { useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Button, Field, Choice, Sheet, s, useWork, money, pretty } from './ui';
export const ReadOnly = React.createContext(false);
type Values = Record<string, any>;
export type Input =
  | string
  | {
      key: string;
      label?: string;
      items?: any[] | ((values: Values) => any[]);
      options?: string[];
      optional?: boolean;
      initial?: any;
      multi?: boolean;
      localPicker?: boolean;
    };
export function minor(input: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(input)) throw Error('Use an amount with up to two decimals');
  const [a, b = ''] = input.split('.');
  const result = Number(a) * 100 + Number(b.padEnd(2, '0'));
  if (!Number.isSafeInteger(result)) throw Error('Amount out of range');
  return result;
}
function inputsForStock(fields: Input[]) {
  return fields.flatMap((f) => (typeof f === 'string' || !f.multi ? [] : [f.key]));
}
export function Action({
  title,
  path,
  method = 'POST',
  fields = [],
  body,
  after,
  warning,
  disabled,
  danger,
  submit,
  queued,
  hint,
}: {
  title: string;
  path: string;
  method?: string;
  fields?: Input[];
  body?: Values | ((v: Values) => any);
  after?: (r: any) => void;
  warning?: string;
  disabled?: boolean;
  danger?: boolean;
  submit?: string;
  hint?: (values: Values) => string;
  queued?: {
    delivery?: boolean;
    revision: number;
    ticket: string;
    before: string;
    item?: string;
    itemBefore?: string;
    number: string;
  };
}) {
  const { client, refresh, online, o } = useWork();
  const [open, show] = useState(false),
    [data, set] = useState<Values>({}),
    [working, wait] = useState(false);
  const stock = path.endsWith('/stores');
  const [preview, practice] = useState(false),
    [image, attach] = useState('');
  const lines = inputsForStock(fields);
  const [batches, selectBatches] = useState<string[]>([]);
  const locked = React.useContext(ReadOnly);
  if (locked) return null;
  const inputs = fields.map((f) => (typeof f === 'string' ? { key: f } : f));
  return (
    <>
      <Button
        light
        small
        disabled={(!online && !queued) || disabled}
        danger={danger}
        title={title}
        onPress={() => {
          practice(false);
          attach('');
          selectBatches([]);
          set({
            requestId: randomUUID(),
            ...Object.fromEntries(inputs.map((i) => [i.key, String(i.initial ?? '')])),
          });
          show(true);
        }}
      />
      {open && (
        <Sheet
          title={title}
          close={() => {
            if (!working) show(false);
          }}
        >
          <Text style={s.text}>
            {outletName(o)} · {warning || 'Check the details before confirming.'}
          </Text>
          {stock && (
            <>
              <Button
                light={!preview}
                small
                title={preview ? 'Practice · no changes' : 'Live · switch to practice'}
                onPress={() => practice(!preview)}
              />
              {lines.map((k) => (
                <Button
                  small
                  key={k}
                  light
                  title={'Import CSV / XLSX · ' + pretty(k)}
                  onPress={async () => {
                    const f = await File.pickFileAsync({});
                    if (f.canceled) return;
                    if (!f.result.size || f.result.size > 1000000)
                      throw Error('Limit file size to 1 MB');
                    const { stockLines, workbook } = await import('./stock32');
                    const v = /\.xlsx$/i.test(f.result.name)
                      ? workbook(await f.result.bytes())
                      : stockLines(await f.result.text());
                    set((prev) => ({ ...prev, [k]: v }));
                  }}
                />
              ))}
              {typeof body === 'function' &&
                [
                  'Invoice',
                  'Bill',
                  'Loss',
                  'Incident',
                  'Unload',
                  'Investigate',
                  'CheckIn',
                  'Finish',
                  'Explain25',
                  'Count25',
                  'CaseFile',
                  'DepositTill',
                ].includes(body({}).action) && (
                  <>
                    {image ? (
                      <Image
                        style={{ width: 140, height: 110 }}
                        source={{ uri: 'data:image/jpeg;base64,' + image }}
                      />
                    ) : null}
                    <Button
                      light
                      small
                      title={image ? 'Remove photo' : 'Attach photo'}
                      onPress={async () => {
                        if (image) {
                          attach('');
                          return;
                        }
                        const result = await Picker.launchImageLibraryAsync({
                          mediaTypes: ['images'],
                          quality: 0.25,
                          base64: true,
                        });
                        if (result.canceled) return;
                        const bytes = result.assets[0]?.base64;
                        if (!bytes?.startsWith('/9j/') || bytes.length > 350000)
                          throw Error('Choose a smaller JPEG under 250 KB');
                        attach(bytes);
                      }}
                    />
                  </>
                )}
            </>
          )}
          {path.endsWith('/settlements') && (
            <>
              <Button
                light
                small
                title="Choose CSV statement"
                disabled={working}
                onPress={async () => {
                  const picked = await File.pickFileAsync({});
                  if (picked.canceled) return;
                  const file = picked.result;
                  if (!file.size || file.size > 128 * 1024)
                    throw Error('Choose a CSV file up to 128 KB');
                  const lines = (await file.text()).replace(/^\uFEFF/, '');
                  const pages = statementPages(lines);
                  selectBatches(pages);
                  set((previous) => ({ ...previous, lines: pages.length === 1 ? pages[0]! : '' }));
                }}
              />
              <Text style={s.small}>
                CSV · reference or tx_ref, currency, amount in major units or amount_minor.
                Successful transactions only. Review and submit each batch separately.
              </Text>
              {batches.length > 1 &&
                batches.map((lines, i) => (
                  <Button
                    key={i}
                    small
                    light={data.lines !== lines}
                    disabled={working}
                    title={
                      'Review rows ' + (i * 200 + 1) + '–' + (i * 200 + statementRows(lines).length)
                    }
                    onPress={() =>
                      set((previous) => ({ ...previous, requestId: randomUUID(), lines }))
                    }
                  />
                ))}
              {!!data.lines && <StatementPreview lines={data.lines} />}
            </>
          )}
          {inputs.map((i) => {
            const label = i.label || pretty(i.key.replace('Minor', ' amount')),
              update = (v: string) => set({ ...data, [i.key]: v });
            const items =
              (typeof i.items === 'function' ? i.items(data) : i.items) ||
              i.options?.map((id) => ({ id, name: pretty(id) }));
            if (i.key === 'periods') {
              const periods = String(data[i.key] || 'all_day')
                .split(',')
                .map((v) => v.trim());
              return (
                <View key={i.key}>
                  <Text style={s.cap}>Menu periods</Text>
                  <View style={s.row}>
                    {['all_day', 'breakfast', 'lunch', 'dinner', 'late_night'].map((period) => (
                      <Button
                        key={period}
                        small
                        light={!periods.includes(period)}
                        title={pretty(period)}
                        onPress={() => {
                          const next = periods.filter((v) => v !== 'all_day' && v !== period);
                          if (!periods.includes(period)) next.push(period);
                          update(period === 'all_day' || !next.length ? 'all_day' : next.join(','));
                        }}
                      />
                    ))}
                  </View>
                </View>
              );
            }
            if (i.localPicker && NativeModules.HotelPrinter?.pickShift)
              return (
                <Button
                  key={i.key}
                  light
                  title={label + ' · ' + data[i.key]}
                  onPress={async () => {
                    const v = await NativeModules.HotelPrinter.pickShift(data[i.key]);
                    if (v) update(v);
                  }}
                />
              );
            return items ? (
              <Choice key={i.key} label={label} items={items} set={update} value={data[i.key]} />
            ) : (
              <Field
                key={i.key}
                label={label}
                value={data[i.key]}
                multiline={i.multi}
                onChangeText={update}
                secureTextEntry={/password|pin/i.test(i.key)}
                keyboardType={i.key.endsWith('Minor') ? 'decimal-pad' : 'default'}
              />
            );
          })}
          {inputs.some((i) => i.key === 'tenderedMinor') && (
            <>
              <View style={s.row}>
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map((key) => (
                  <View key={key} style={{ width: '30%', flexGrow: 1 }}>
                    <Button
                      light
                      small
                      title={key}
                      onPress={() => {
                        const current = String(data.tenderedMinor ?? '');
                        const value = key === '⌫' ? current.slice(0, -1) : current + key;
                        if (/^\d{0,10}(?:\.\d{0,2})?$/.test(value))
                          set({ ...data, tenderedMinor: value });
                      }}
                    />
                  </View>
                ))}
              </View>
              <View style={s.row}>
                {((client.read(o, 'cash-buttons') ?? [100, 200, 500, 1000]) as number[]).map(
                  (amount) => (
                    <Button
                      small
                      light
                      key={amount}
                      title={'+' + amount}
                      onPress={() => {
                        const value = minor(data.tenderedMinor || '0') + amount * 100;
                        if (value <= 2147483647)
                          set({ ...data, tenderedMinor: (value / 100).toFixed(2) });
                      }}
                    />
                  ),
                )}
                <Button
                  small
                  light
                  title="Clear cash"
                  onPress={() => set({ ...data, tenderedMinor: '' })}
                />
              </View>
              <Button
                small
                light
                title="Exact cash"
                onPress={() => set({ ...data, tenderedMinor: data.amountMinor })}
              />
            </>
          )}
          {hint && <Text style={s.text}>{hint(data)}</Text>}
          <Button
            disabled={working || (!online && !queued)}
            danger={danger}
            title={
              stock && preview
                ? 'Preview without saving'
                : !online
                  ? 'Save action for reconnect'
                  : submit || 'Confirm'
            }
            onPress={async () => {
              const v: Values = {};
              for (const i of inputs) {
                const value = data[i.key].trim();
                if (!value && !i.optional) throw Error('Enter ' + (i.label || pretty(i.key)));
                if (value) v[i.key] = i.key.endsWith('Minor') ? minor(value) : value;
              }
              wait(true);
              try {
                const payload =
                  typeof body === 'function'
                    ? body({ ...v, requestId: data.requestId })
                    : { ...body, ...v };
                if (stock) {
                  payload.preview = preview;
                  if (image) payload.evidence = image;
                  if (preview) {
                    const result = await client.api(path, payload);
                    Alert.alert('Practice · nothing saved', pretty(result.state));
                    set((prev) => ({ ...prev, requestId: randomUUID() }));
                    return;
                  }
                }
                if (!online && queued) {
                  const key =
                    (queued.delivery ? 'delivery:' : 'kds:') +
                    queued.ticket +
                    ':' +
                    (queued.item ?? 'order');
                  if (client.read(o, key))
                    throw Error('A change for this ticket is already pending.');
                  client.save(o, key, { ...queued, title, path, method, body: payload });
                  show(false);
                  refresh();
                  return;
                }
                const result = await client.submit(
                  o,
                  path,
                  method === 'DELETE' ? undefined : payload,
                  method,
                  data.requestId,
                  title,
                );
                show(false);
                refresh();
                if (after) after(result);
                else Alert.alert('Completed', title);
              } finally {
                wait(false);
              }
            }}
          />
        </Sheet>
      )}
    </>
  );
}
export function Details({
  data,
  level = 0,
  currency = 'NGN',
}: {
  data: any;
  level?: number;
  currency?: string;
}) {
  if (data == null || level > 4) return null;
  const code = /^[A-Z]{3}$/.test(data.currency) ? data.currency : currency;
  if (typeof data !== 'object') return <Text style={s.text}>{String(data)}</Text>;
  return (
    <View style={{ gap: 7 }}>
      {Object.entries(data)
        .filter(
          ([k, v]) =>
            v != null && !/(^id$|Id$|password|token|secret|hash|credential|key$|url$)/i.test(k),
        )
        .map(([k, v]) =>
          typeof v === 'object' ? (
            <View key={k} style={{ paddingLeft: 8 }}>
              {!Array.isArray(data) && <Text style={s.cap}>{pretty(k.replace(/Minor$/, ''))}</Text>}
              <Details data={v} level={level + 1} currency={code} />
            </View>
          ) : (
            <View key={k} style={s.row}>
              <Text style={[s.small, s.fill]}>{pretty(k.replace(/Minor$/, ''))}</Text>
              <Text style={[s.text, { flexShrink: 1 }]}>
                {typeof v === 'boolean'
                  ? v
                    ? 'Yes'
                    : 'No'
                  : k.endsWith('Minor')
                    ? money(v, code)
                    : typeof v === 'string' &&
                        /^\d{4}-\d{2}-\d{2}T/.test(v) &&
                        Number.isFinite(Date.parse(v))
                      ? new Date(v).toLocaleString(formats())
                      : String(v)}
              </Text>
            </View>
          ),
        )}
    </View>
  );
}

function StatementPreview({ lines }: { lines: string }) {
  try {
    const rows = statementRows(lines);
    const totals = new Map<string, number>();
    for (const row of rows)
      totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amountMinor);
    return (
      <View style={s.card}>
        <Text style={s.cap}>{rows.length} statement rows</Text>
        {Array.from(totals, ([code, total]) => (
          <Text key={code} style={s.h}>
            {money(total, code)}
          </Text>
        ))}
        {rows.slice(0, 3).map((r) => (
          <Text key={r.reference} style={s.small}>
            {r.reference} · {money(r.amountMinor, r.currency)}
          </Text>
        ))}
      </View>
    );
  } catch (e) {
    return <Text style={s.small}>{(e as Error).message}</Text>;
  }
}
