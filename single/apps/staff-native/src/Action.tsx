import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Button, Field, Choice, Sheet, s, useWork, pretty } from './ui';
type Values = Record<string, any>;
type Input =
  | string
  | {
      key: string;
      label?: string;
      items?: any[];
      options?: string[];
      optional?: boolean;
      initial?: any;
      multi?: boolean;
    };
export function minor(input: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(input)) throw Error('Use an amount with up to two decimals');
  const [a, b = ''] = input.split('.');
  return Number(a) * 100 + Number(b.padEnd(2, '0'));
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
}) {
  const { client, refresh, online, o } = useWork();
  const [open, show] = useState(false),
    [data, set] = useState<Values>({}),
    [working, wait] = useState(false);
  const inputs = fields.map((f) => (typeof f === 'string' ? { key: f } : f));
  return (
    <>
      <Button
        light
        small
        disabled={!online || disabled}
        danger={danger}
        title={title}
        onPress={() => {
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
            {o.nameI18n.en} · {warning || 'Check the details before confirming.'}
          </Text>
          {inputs.map((i) => {
            const label = i.label || pretty(i.key.replace('Minor', ' amount')),
              update = (v: string) => set({ ...data, [i.key]: v });
            const items = i.items || i.options?.map((id) => ({ id, name: pretty(id) }));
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
          <Button
            disabled={working || !online}
            danger={danger}
            title={submit || 'Confirm'}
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
                const result = await client.api(
                  path,
                  method === 'DELETE' ? undefined : payload,
                  method,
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
export function Details({ data, level = 0 }: { data: any; level?: number }) {
  if (data == null || level > 4) return null;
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
              {!Array.isArray(data) && <Text style={s.cap}>{pretty(k)}</Text>}
              <Details data={v} level={level + 1} />
            </View>
          ) : (
            <View key={k} style={s.row}>
              <Text style={[s.small, s.fill]}>{pretty(k)}</Text>
              <Text style={[s.text, { flexShrink: 1 }]}>
                {typeof v === 'boolean'
                  ? v
                    ? 'Yes'
                    : 'No'
                  : k.endsWith('Minor')
                    ? (Number(v) / 100).toFixed(2)
                    : String(v)}
              </Text>
            </View>
          ),
        )}
    </View>
  );
}
