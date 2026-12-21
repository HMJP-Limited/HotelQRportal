import React, { useState } from 'react';
import { View } from 'react-native';
import { Text, Alert } from './locale';
import { Button, Field, Sheet, money, s, useWork, pretty } from './ui';
import { orders } from './client';
import { Charge } from './Charge';
import { serviceQuote } from './pilot29';
import { Editor } from './Order';
import { buildLine } from './policy';

type Line = ReturnType<typeof buildLine>;
type Original = {
  id: string;
  name: string;
  quantity: number;
  unitPriceMinor: number;
  canReduce: boolean;
  menuSection?: string;
  categoryId?: string;
  notes?: string;
  options?: string[];
};
export function Amend({ reference }: { reference: string }) {
  const { o, client, online, access, refresh } = useWork();
  const [data, set] = useState<{ order: any; menu: any; outlet: string }>();
  if (
    !online ||
    !reference.trim() ||
    client.profile?.lockStation ||
    !access.pages.some((p) => p.to === '/assisted-orders')
  )
    return null;
  return (
    <>
      <Button
        small
        light
        title="Edit unpaid order"
        onPress={async () => {
          const root = orders + '/outlets/' + o.id;
          const [order, menu] = await Promise.all([
            client.api(root + '/unpaid/' + encodeURIComponent(reference.trim())),
            client.api(root + '?posMenus=1'),
          ]);
          set({ order, menu, outlet: o.id });
        }}
      />
      {data && data.outlet === o.id && (
        <Revision
          order={data.order}
          menu={data.menu}
          close={() => {
            set(undefined);
            refresh();
          }}
        />
      )}
    </>
  );
}
function Revision({ order, menu, close }: { order: any; menu: any; close: () => void }) {
  const { client, o, refresh } = useWork();
  const [units, count] = useState(String(order.service?.units ?? 1)),
    [reason, explain] = useState(''),
    [waiver, waive] = useState<string | null>(order.service?.waived ? '' : null);
  const [changes, change] = useState<Record<string, number>>({}),
    [extra, add] = useState<Line[]>([]),
    [item, pick] = useState<any>(),
    [search, query] = useState('');
  const [bill, show] = useState<any>(),
    [done, finish] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState('');
  const rows: Original[] = order.items;
  const reductions = rows.flatMap((r) =>
    changes[r.id] !== undefined && changes[r.id] !== r.quantity
      ? [{ id: r.id, remaining: changes[r.id] }]
      : [],
  );
  const lines = [
    ...rows.filter((r) => changes[r.id] !== 0),
    ...extra.map((l) => {
      const i = menu.items.find((r: any) => r.id === l.entry.outletMenuItemId);
      return { menuSection: i.menuSection, categoryId: i.category?.id };
    }),
  ];
  const charge = serviceQuote(
    order.room ? menu.roomPricing : menu.pricing,
    lines,
    units,
    waiver,
    menu.canWaive,
  );
  const changed = !!(
    extra.length ||
    reductions.length ||
    charge.input.waiverReason ||
    charge.input.serviceUnits !== order.service?.units ||
    order.service?.waived
  );
  const fmt = (n: number) => money(n, order.currency);
  async function submit() {
    if (busy || done) return;
    wait(true);
    warn('');
    try {
      const result = await client.api(orders + '/outlets/' + o.id + '/unpaid/' + order.id, {
        revision: order.revision,
        ...charge.input,
        reason: reason.trim(),
        reductions,
        additions: extra.map((l) => l.entry),
        expectedTotalMinor: bill?.totalMinor,
      });
      if (bill) {
        finish(true);
        show(result);
        client.invalidateOrderCopies(o, order.id);
        refresh();
      }
      show(result);
    } catch (e: any) {
      show(undefined);
      warn(e.message || 'Review the order before retrying');
    } finally {
      wait(false);
    }
  }
  const dismiss = () => {
    if (busy) return;
    if (!done && changed)
      Alert.alert('Discard changes?', undefined, [
        { text: 'Cancel' },
        { text: 'Discard', onPress: close },
      ]);
    else close();
  };
  return (
    <Sheet close={dismiss} title={'#' + order.number + ' · ' + fmt(order.totalMinor)}>
      {bill ? (
        <View style={s.card}>
          <Text style={s.h}>{done ? 'Order updated' : 'Review changes'}</Text>
          <Text style={s.text}>{reason}</Text>
          {rows
            .filter((r) => changes[r.id] != null && changes[r.id] !== r.quantity)
            .map((r) => (
              <Text key={r.id} style={s.text}>
                {r.name} · {r.quantity} → {changes[r.id]}
              </Text>
            ))}
          {extra.map((l, n) => (
            <Text key={n} style={s.text}>
              + {l.entry.quantity} × {l.name} {l.options}
            </Text>
          ))}
          {charge.rate && (
            <Text style={s.text}>
              {units} × {fmt(charge.rate.value)}
            </Text>
          )}
          {!!waiver && <Text style={s.text}>{waiver}</Text>}
          <Text style={s.text}>Subtotal · {fmt(bill.subtotalMinor)}</Text>
          <Text style={s.text}>VAT included · {fmt(bill.taxMinor)}</Text>
          <Text style={s.text}>Service charge · {fmt(bill.serviceChargeMinor)}</Text>
          <Text style={s.h}>
            {fmt(order.totalMinor)} → {fmt(bill.totalMinor)}
          </Text>
          {done ? (
            <>
              <Button
                title="Print corrected check"
                onPress={() =>
                  client.print(o, () =>
                    client.issue(o, order.number, 'check', 'print', { forceCopy: true }),
                  )
                }
              />
              <Button light title="Done" onPress={close} />
            </>
          ) : (
            <>
              <Button disabled={busy} title="Save changes" onPress={submit} />
              <Button
                disabled={busy}
                light
                title="Back to editing"
                onPress={() => show(undefined)}
              />
            </>
          )}
        </View>
      ) : (
        <>
          {rows.map((r) => {
            const n = changes[r.id] ?? r.quantity;
            return (
              <View key={r.id} style={s.card}>
                <Text style={s.h}>
                  {n} × {r.name} · {fmt(n * r.unitPriceMinor)}
                </Text>
                {!!r.notes && <Text style={s.small}>{r.notes}</Text>}
                {!!r.options?.length && <Text style={s.small}>{r.options.join(', ')}</Text>}
                {r.canReduce ? (
                  <View style={s.row}>
                    <Button
                      small
                      light
                      title="−"
                      disabled={n === 0 || busy}
                      onPress={() => change({ ...changes, [r.id]: n - 1 })}
                    />
                    <Button
                      small
                      light
                      title="+"
                      disabled={n === r.quantity || busy}
                      onPress={() => change({ ...changes, [r.id]: n + 1 })}
                    />
                  </View>
                ) : (
                  <Text style={s.small}>Quantity locked</Text>
                )}
              </View>
            );
          })}
          {extra.map((l, n) => (
            <Button
              key={n}
              light
              title={
                '− ' +
                l.entry.quantity +
                ' × ' +
                l.name +
                ' · ' +
                fmt(l.entry.quantity * l.entry.unitPriceMinor)
              }
              onPress={() => add(extra.filter((_, i) => i !== n))}
            />
          ))}
          {!menu.paused && <Field label="Add items" value={search} onChangeText={query} />}
          {!menu.paused &&
            !!search.trim() &&
            menu.items
              .filter(
                (i: any) =>
                  !i.serviceType &&
                  (i.name + ' ' + (i.sku ?? ''))
                    .toLowerCase()
                    .includes(search.trim().toLowerCase()),
              )
              .slice(0, 15)
              .map((i: any) => (
                <Button
                  key={i.id}
                  small
                  light
                  title={'+ ' + i.name + ' · ' + fmt(i.priceMinor)}
                  onPress={() => pick(i)}
                />
              ))}
          {item && (
            <Editor
              item={item}
              currency={order.currency}
              close={() => pick(undefined)}
              add={(l) => {
                add([...extra, l]);
                pick(undefined);
                query('');
              }}
            />
          )}
          <Charge
            value={charge}
            currency={order.currency}
            count={units}
            setCount={count}
            reason={waiver}
            waive={waive}
          />
          {order.service?.waived && !menu.canWaive && (
            <Text style={s.text}>Manager approval required</Text>
          )}
          <Field label="Reason for change" value={reason} maxLength={200} onChangeText={explain} />
          {!!error && <Text style={s.text}>{pretty(error)}</Text>}
          <Button
            title="Review changes"
            disabled={
              busy ||
              !charge.valid ||
              reason.trim().length < 3 ||
              !changed ||
              !lines.length ||
              !!(order.service?.waived && !menu.canWaive)
            }
            onPress={submit}
          />
        </>
      )}
    </Sheet>
  );
}
