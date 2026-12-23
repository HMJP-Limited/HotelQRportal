import React, { useState } from 'react';
import { View } from 'react-native';
import { Text } from './locale';
import { Button, Choice, Field, s, useFeed } from './ui';
import { Details } from './Action';
import { StockTools } from './Inventory32';
import { addStock, validPeriod } from './stock34';

export function StockDesk({
  d,
  path,
  form,
}: {
  d: any;
  path: string;
  form: (f: any, doc?: any, initial?: Record<string, string>, done?: () => void) => React.ReactNode;
}) {
  const [mode, select] = useState(''),
    [location, place] = useState(''),
    [product, pick] = useState(''),
    [qty, edit] = useState('1'),
    [basket, update] = useState<Record<string, number>>({}),
    [supplier, choose] = useState(''),
    [start, first] = useState(d.today),
    [end, last] = useState(d.today),
    [range, set] = useState('');
  const period = useFeed(mode === 'period' && range ? path + range : '');
  const find = (action: string) => d.forms.find((f: any) => f.action === action);
  const shipment = find('Shipment'),
    opening = find('Opening'),
    supply = find('SupplyRoute');
  const options = (f: any, k: string) => f?.fields.find((i: any) => i.key === k)?.options ?? [];
  const suppliers = options({ fields: d.forms.flatMap((f: any) => f.fields) }, 'supplier');
  const rows = d.rows.filter(
    (r: any) =>
      r.section.startsWith('Supplier ') &&
      String(r.detail).toLowerCase().includes(supplier.toLowerCase()),
  );
  const products = d.products.filter((i: any) =>
    mode === 'Opening'
      ? location && !i.opened?.includes(location) && (location === 'shared' || i.tracked)
      : mode === 'Shipment'
        ? i.tracked
        : true,
  );
  const chosen = products.find((p: any) => p.id === product),
    next = chosen && addStock(basket, product, qty);
  const lines = d.products.filter((p: any) => p.tracked && basket[p.id]);
  const comparison = period.data?.rows.filter((r: any) => r.section === 'Period comparison') || [];
  const modes = [
    ['period', 'Period comparison'],
    ...(shipment ? [['Shipment', 'Stock request basket']] : []),
    ...(opening ? [['Opening', 'Opening balances']] : []),
    ...(supply || d.activation?.length ? [['route', 'Outlet readiness']] : []),
    ...(suppliers.length || rows.length ? [['suppliers', 'Supplier workspace']] : []),
  ];
  return (
    <View style={s.card}>
      <View style={s.row}>
        {modes.map(([k = '', label = '']) => (
          <Button
            small
            key={k}
            title={label}
            light={mode !== k}
            onPress={() => {
              select(k === mode ? '' : k);
              pick('');
              place('');
            }}
          />
        ))}
      </View>
      {mode === 'period' && (
        <>
          <Field
            label="From · YYYY-MM-DD"
            value={start}
            onChangeText={(v) => {
              first(v);
              set('');
            }}
          />
          <Field
            label="Through · YYYY-MM-DD"
            value={end}
            onChangeText={(v) => {
              last(v);
              set('');
            }}
          />
          <Button
            title="Compare periods"
            disabled={!validPeriod(start, end)}
            onPress={() => set('?start=' + start + '&end=' + end)}
          />
          {!!range && period.status}
          {!!range && period.data && (
            <>
              <StockTools path={path} rows={comparison} q="" d={period.data} />
              {comparison.length === 0 && <Text style={s.text}>No results</Text>}
              {comparison.map((r: any, i: number) => (
                <Details key={i} data={r} />
              ))}
            </>
          )}
        </>
      )}
      {mode === 'suppliers' && (
        <>
          <Choice
            label="Supplier"
            value={supplier}
            items={[
              { id: '', name: 'All suppliers' },
              ...suppliers.map((r: any) => ({ id: r.name, name: r.name })),
            ]}
            set={choose}
          />
          <StockTools path={path} rows={rows} q={supplier} d={d} />
          <Text style={s.cap}>{rows.length} results</Text>
          {rows.map((r: any, i: number) => (
            <Details key={i} data={r} />
          ))}
        </>
      )}
      {mode === 'route' && (
        <>
          {d.activation?.map((o: any) => (
            <View key={o.id} style={s.card}>
              <Text style={s.h}>
                {o.name} · {o.ready}/{o.total}
              </Text>
              <Text style={s.small}>Shared stock · {o.shared}</Text>
              {o.gaps.map((g: string) => (
                <Text key={g} style={s.text}>
                  {g}
                </Text>
              ))}
              {supply &&
                options(supply, 'source').some((l: any) => l.id === o.id) &&
                form(supply, undefined, { source: o.id, note: 'Supply route ' + d.today })}
            </View>
          ))}
          {!d.activation?.length && supply && form(supply)}
        </>
      )}
      {mode === 'Opening' && opening && (
        <Choice
          label="Location"
          items={options(opening, 'source').length ? options(opening, 'source') : d.locations}
          value={location}
          set={(v) => {
            place(v);
            pick('');
          }}
        />
      )}
      {(mode === 'Shipment' || (mode === 'Opening' && !!location)) && (
        <Choice
          label="Product"
          value={product}
          set={pick}
          items={products.map((p: any) => ({ id: p.id, name: p.sku + ' · ' + p.name }))}
        />
      )}
      {mode === 'Opening' &&
        opening &&
        chosen &&
        form(
          opening,
          undefined,
          {
            source: location,
            item: chosen.id,
            cost: chosen.costMinor == null ? '' : (chosen.costMinor / 100).toFixed(2),
            note: 'Opening count ' + d.today,
          },
          () => pick(''),
        )}
      {mode === 'Shipment' && shipment && (
        <>
          <Field label="Quantity" value={qty} onChangeText={edit} />
          <Button
            title="Add product"
            disabled={!next}
            onPress={() => {
              if (next) {
                update(next);
                edit('1');
                pick('');
              }
            }}
          />
          {lines.map((p: any) => (
            <View key={p.id} style={s.row}>
              <Text style={[s.text, s.fill]}>
                {p.name} · {basket[p.id]} {p.unit}
              </Text>
              <Button light small title="Remove" onPress={() => update({ ...basket, [p.id]: 0 })} />
            </View>
          ))}
          {!!lines.length &&
            form(
              shipment,
              undefined,
              { lines: lines.map((p: any) => p.sku + ',' + basket[p.id]).join('\n') },
              () => update({}),
            )}
        </>
      )}
    </View>
  );
}
