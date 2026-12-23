import { StockDesk } from './StockDesk34';
import { BarcodeDesk } from './BarcodeDesk';
import { Linking } from 'react-native';
import { Photo, StockTools } from './Inventory32';
import React, { useState } from 'react';
import { View } from 'react-native';
import { Text } from './locale';
import { Button, Field, Choice, s, useFeed, useWork, pretty } from './ui';
import { Action, Details } from './Action';
export function Stores({ inventory }: { inventory: boolean }) {
  const { o, client } = useWork(),
    path = '/staff/sku/' + o.propertyId + (inventory ? '/stores' : '');
  const [q, find] = useState(''),
    [tab, show] = useState('records'),
    [item, pick] = useState(''),
    [limit, more] = useState(20);
  const { data: d, status } = useFeed(path);
  if (!d) return status;
  const matches = (r: any) => JSON.stringify(r).toLowerCase().includes(q.trim().toLowerCase());
  const form = (f: any, doc?: any, initial?: Record<string, string>, done?: () => void) => (
    <Action
      key={f.action + JSON.stringify(initial)}
      after={done}
      title={initial ? 'Review draft' : f.label}
      path={path}
      fields={f.fields.map((i: any) => ({
        key: i.key,
        initial: initial?.[i.key],
        label: i.label,
        items: i.options,
        optional: i.optional,
        multi: i.type === 'lines',
      }))}
      body={(v) => ({
        request: v.requestId,
        action: f.action,
        id: doc?.id,
        revision: doc?.revision,
        values: Object.fromEntries(f.fields.map((i: any) => [i.key, String(v[i.key] ?? '')])),
        preview: false,
      })}
    />
  );
  const product = d.products.find((p: any) => p.id === item);
  const rows = inventory
    ? tab === 'records'
      ? d.records
      : d.rows.filter((r: any) => tab === 'reports' || r.section === tab)
    : d.links.filter((l: any) => !item || l.item_id === item);
  const result = rows.filter(matches);
  return (
    <>
      {!inventory && <BarcodeDesk d={d} path={path} />}
      <Field
        label="Search by reference, product or location"
        value={q}
        onChangeText={(v) => {
          more(20);
          find(v);
        }}
      />
      {inventory ? (
        <>
          <Text style={s.h}>
            {d.property} · {d.readiness}% coverage
          </Text>
          <Text style={s.small}>
            Stock value · {d.valuation ?? 'Restricted'} · {d.missing} missing
          </Text>
          <Choice
            label="Workspace"
            value={tab}
            set={(v) => {
              show(v);
              more(20);
            }}
            items={[
              'records',
              'reports',
              ...new Set<string>(d.rows.map((r: any) => r.section)),
            ].map((id) => ({ id, name: pretty(id) }))}
          />
          <StockDesk key={path} d={d} form={form} path={path} />
          {tab === 'records' && (
            <>
              <Text style={s.h}>Replenishment</Text>
              {d.forms.some((f: any) => f.action === 'Transfer') &&
                d.redistributions?.map((r: any, i: number) => (
                  <View key={'transfer' + i} style={s.card}>
                    <Text style={s.h}>Transfer surplus</Text>
                    <Details data={r} />
                    {form(
                      d.forms.find((f: any) => f.action === 'Transfer'),
                      undefined,
                      r,
                    )}
                  </View>
                ))}
              {d.forms.some((f: any) => f.action === 'Order') &&
                d.proposals?.map((p: any, i: number) => (
                  <View key={'order' + i} style={s.card}>
                    <Text style={s.h}>
                      {p.name} · {d.currency} {(p.cost / 100).toFixed(2)}
                    </Text>
                    <Text style={s.text}>{p.lines}</Text>
                    {form(
                      d.forms.find((f: any) => f.action === 'Order'),
                      undefined,
                      { ...p, note: 'Replenishment review ' + d.today },
                    )}
                  </View>
                ))}
            </>
          )}
          <StockTools key={q + tab} d={d} rows={result} q={q} path={path} />
          <View style={s.row}>{d.forms.map((f: any) => form(f))}</View>
        </>
      ) : (
        <>
          <Choice
            label="Product"
            value={item}
            set={pick}
            items={[
              { id: '', name: 'All products' },
              ...d.products.map((p: any) => ({ id: p.id, name: p.name + ' · ' + (p.sku || '') })),
            ]}
          />
          {product && d.access.register && (
            <Action
              title="Register barcode or pack"
              path={path}
              fields={[
                'code',
                'label',
                { key: 'units', initial: '1' },
                {
                  key: 'alternative',
                  optional: true,
                  items: d.products.filter((p: any) => p.id !== item),
                },
                { key: 'purpose', options: ['sales', 'stockOnly'], initial: 'sales' },
              ]}
              body={(v) => ({
                action: 'register',
                entries: [
                  {
                    item,
                    code: v.code,
                    label: v.label,
                    units: +v.units,
                    alternative: v.alternative,
                    stockOnly: v.purpose === 'stockOnly',
                  },
                ],
              })}
            />
          )}
        </>
      )}
      <Text style={s.small}>{result.length} results</Text>
      {result.slice(0, limit).map((r: any, i: number) => (
        <View style={s.card} key={r.id || i}>
          {inventory ? (
            <>
              <Text style={s.h}>
                {r.ref || r.section} · {r.product}
              </Text>
              <Text style={s.text}>
                {[r.location, r.state, r.date, r.alert, r.detail].filter(Boolean).join(' · ')}
              </Text>
              <Details data={r.details} />
              <Details data={r.audit} />
              {r.kind === 'Order' && r.state === 'Ordered' && d.valuation != null && (
                <Button
                  light
                  small
                  title="Draft supplier email"
                  onPress={async () => {
                    const note = [d.property, r.ref, r.location, r.details.lines, r.details.note]
                      .filter(Boolean)
                      .join('\n');
                    await Linking.openURL(
                      'mailto:?subject=' +
                        encodeURIComponent(d.property + ' · Purchase order ' + r.ref) +
                        '&body=' +
                        encodeURIComponent(note),
                    );
                  }}
                />
              )}
              {r.evidence?.map((id: string) => (
                <Photo key={id} path={path + '?photo=' + encodeURIComponent(id)} />
              ))}
              <View style={s.row}>{r.actions?.map((f: any) => form(f, r))}</View>
            </>
          ) : (
            <>
              <Text style={s.h}>
                {d.products.find((p: any) => p.id === r.item_id)?.name} · {r.code}
              </Text>
              <Text style={s.text}>
                {r.details.label} × {r.details.units} · {r.state}
              </Text>
              <View style={s.row}>
                {(r.state === 'pending'
                  ? d.access.manager && r.actor !== client.user.id
                    ? ['approve', 'decline']
                    : []
                  : d.access.manager
                    ? ['verify', 'retire']
                    : ['verify']
                ).map((action) => (
                  <Action
                    title={pretty(action)}
                    key={action}
                    fields={['reason']}
                    path={path}
                    body={{ id: r.id, action }}
                  />
                ))}
              </View>
            </>
          )}
        </View>
      ))}
      {result.length > limit && <Button title="Show more" onPress={() => more(limit + 20)} />}
    </>
  );
}
