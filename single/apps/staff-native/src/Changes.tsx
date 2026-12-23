import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { Text, Alert } from './locale';
import { orders, type Client } from './client';
import { type Outlet, scope } from './policy';
import { Button, Field, s, useFeed, useWork, money, pretty, green, red } from './ui';
import { type Ticket, conflictDraft } from './pilot30';

export function ChargeDetails({ row, currency }: { row: any; currency?: string }) {
  if (row.serviceChargeMinor == null) return null;
  const c = row.serviceCount,
    fmt = (v: number) => money(v, row.currency || currency);
  return (
    <View style={{ borderLeftWidth: 3, borderLeftColor: green, paddingLeft: 10, gap: 3 }}>
      <Text style={s.small}>
        Items · {fmt(row.subtotalMinor)} · VAT included {fmt(row.taxMinor)}
      </Text>
      <Text style={s.text}>
        Service charge {c?.units ? '· ' + c.units + ' ' + c.unit + ' × ' + fmt(c.rateMinor) : ''} ·{' '}
        {c?.waived ? 'Exempt' : fmt(row.serviceChargeMinor)}
      </Text>
      {!!row.tipMinor && <Text style={s.small}>Tip · {fmt(row.tipMinor)}</Text>}
      {!!row.creditMinor && <Text style={s.small}>Credit · {fmt(row.creditMinor)}</Text>}
    </View>
  );
}
export function useChanges(client: Client, o: Outlet, enabled: boolean, tick: number) {
  const [unread, set] = useState({ key: '', count: 0 });
  const key = o.id + client.assignmentKey(o);
  useEffect(() => {
    if (
      !enabled ||
      !o.id ||
      !scope(client.user, o).has(
        'kitchen',
        'bar',
        'manager',
        'property_admin',
        'waiter',
        'cashier',
        'runner',
        'front_desk',
      )
    )
      return;
    let closed = false,
      busy = false;
    async function update() {
      if (closed || busy || client.paused || client.closed) return;
      busy = true;
      try {
        const { rows } = await client.api(orders + '/outlets/' + o.id + '/changes');
        if (closed || client.paused || client.closed) return;
        const versions = client.read(o, 'amendment-versions') || {};
        const latest: Record<string, number> = {};
        for (const r of rows as Ticket[]) {
          if (latest[r.orderId]) continue;
          latest[r.orderId] = r.revision;
          if (versions[r.orderId] !== r.revision) client.invalidateOrderCopies(o, r.orderId);
        }
        client.save(o, 'amendment-versions', latest);
        set({ key, count: rows.filter((r: Ticket) => !r.ackAt && r.canAct).length });
      } catch {
        /* the inbox shows fetch errors */
      } finally {
        busy = false;
      }
    }
    void update();
    const id = setInterval(update, 30000);
    return () => {
      closed = true;
      clearInterval(id);
    };
  }, [client, key, enabled, tick]);
  return enabled && unread.key === key ? unread.count : 0;
}
export function Changes({ order, initial = false }: { order?: string; initial?: boolean }) {
  const { o, client, access, online, refresh } = useWork();
  const [open, toggle] = useState(initial),
    [minutes, edit] = useState(''),
    [all, show] = useState(false);
  const base = orders + '/outlets/' + o.id + '/changes';
  const allowed = access.has(
    'kitchen',
    'bar',
    'manager',
    'property_admin',
    'waiter',
    'runner',
    'cashier',
    'front_desk',
  );
  const { data, status } = useFeed(
    allowed && open && online ? base + (order ? '?order=' + order : '') : '',
    15000,
  );
  if (!allowed) return null;
  const rows: Ticket[] = data?.rows || [];
  return (
    <View style={s.col}>
      {!initial && (
        <Button
          light
          title={
            open ? 'Hide activity' : order ? 'Order activity' : 'Station changes & acknowledgements'
          }
          onPress={() => toggle(!open)}
        />
      )}
      {open && (
        <>
          {!online && <Text style={s.text}>Reconnect to check changes.</Text>}
          {status}
          {data?.selected && (
            <Text style={s.h}>
              #{data.selected.number} · {pretty(data.selected.status)} · R{data.selected.revision}
            </Text>
          )}
          {data?.timeline?.map((v: any, i: number) => (
            <View style={s.row} key={i}>
              <Text style={s.small}>{new Date(v.at).toLocaleString()}</Text>
              <Text style={[s.text, s.fill]}>
                {pretty(v.event.replaceAll('.', ' '))} · {v.actor}
              </Text>
            </View>
          ))}
          {data && (
            <Text style={s.small}>
              {rows.filter((r) => !r.ackAt && r.canAct).length} awaiting acknowledgement ·{' '}
              {rows.length} station changes
            </Text>
          )}
          {data?.lead && !order && (
            <View style={s.card}>
              <Field
                label={'Supervisor reminder for new changes · ' + data.minutes + ' min'}
                placeholder="2–120 minutes"
                keyboardType="number-pad"
                value={minutes}
                onChangeText={edit}
              />
              <Button
                small
                light
                title="Save interval"
                disabled={!/^\d+$/.test(minutes) || Number(minutes) < 2 || Number(minutes) > 120}
                onPress={async () => {
                  await client.api(base + '/interval', { minutes: Number(minutes) });
                  edit('');
                  refresh();
                }}
              />
            </View>
          )}
          {!order && (
            <Button
              light
              small
              title={all ? 'Show outstanding' : 'Include recent acknowledgements'}
              onPress={() => show(!all)}
            />
          )}
          {rows
            .filter((r) => order || all || !r.ackAt)
            .map((r) => (
              <View key={r.id} style={s.card}>
                <Text style={[s.cap, { color: r.reminders && !r.ackAt ? red : green }]}>
                  {pretty(r.station)} · R{r.revision} · {pretty(r.status)}
                </Text>
                <Text style={s.h}>#{r.number}</Text>
                <Text style={s.small}>
                  {new Date(r.createdAt).toLocaleString()} · Print {r.delivery}
                </Text>
                {r.delta.map((d, i) => (
                  <Text key={i} style={[s.text, { color: d.quantity < 0 ? red : green }]}>
                    {d.quantity > 0 ? 'ADD' : 'REMOVE'} {Math.abs(d.quantity)} × {d.item}
                  </Text>
                ))}
                {r.ackAt ? (
                  <Text style={s.small}>Acknowledged · {new Date(r.ackAt).toLocaleString()}</Text>
                ) : (
                  !!r.reminders && (
                    <Text style={s.text}>
                      Supervisor escalation · {r.reminders} reminder attempts
                    </Text>
                  )
                )}
                {r.canAct && (
                  <View style={s.row}>
                    {!r.ackAt && (
                      <Button
                        small
                        title="Acknowledge"
                        onPress={async () => {
                          await client.api(base + '/' + r.id, {
                            action: 'ack',
                            attempt: randomUUID(),
                          });
                          refresh();
                        }}
                      />
                    )}
                    <Button
                      small
                      light
                      title={r.delivery === 'waiting' ? 'Print changes' : 'Print marked copy'}
                      onPress={async () => {
                        const run = async () => {
                          await client.print(o, () => client.changePrint(o, r, false));
                          refresh();
                        };
                        if (r.delivery === 'waiting') await run();
                        else
                          Alert.alert('Check paper first', 'Do not prepare the order twice.', [
                            { text: 'Cancel' },
                            {
                              text: 'Print copy',
                              onPress: () => void run().catch(() => Alert.alert('Check printer')),
                            },
                          ]);
                      }}
                    />
                  </View>
                )}
              </View>
            ))}
          {data && !rows.length && (
            <Text style={s.small}>No station changes available for your assignment.</Text>
          )}
        </>
      )}
    </View>
  );
}
export function ResolvePrice({ job }: { job: any }) {
  const { client, o, online, refresh, access } = useWork();
  const [count, set] = useState(String(job.body.serviceUnits ?? 1)),
    [proposal, review] = useState<any>();
  if (!job.problem || job.expired || !online) return null;
  const fmt = (v: number) => money(v, job.currency);
  return (
    <View style={s.col}>
      <Text style={s.text}>{job.summary}</Text>
      <Field
        label="Trays or guests if applicable"
        keyboardType="number-pad"
        value={count}
        onChangeText={(v) => {
          set(v);
          review(undefined);
        }}
      />
      <Button
        light
        title="Compare current prices"
        onPress={async () => {
          const menu = await client.api(orders + '/outlets/' + o.id + '?posMenus=1');
          const draft = conflictDraft(job.body, menu, count);
          const totals = await client.api(orders + '/review', draft);
          review({ draft, totals });
        }}
      />
      {proposal && (
        <>
          <Text style={s.cap}>Saved → current</Text>
          <Text style={s.text}>
            Items · {job.totals ? fmt(job.totals.itemsSubtotal) : '—'} →{' '}
            {fmt(proposal.totals.itemsSubtotal)}
          </Text>
          <Text style={s.text}>
            Service · {job.totals ? fmt(job.totals.serviceCharge) : '—'} →{' '}
            {fmt(proposal.totals.serviceCharge)}
          </Text>
          <Text style={s.h}>
            {fmt(job.body.expectedTotalMinor)} → {fmt(proposal.totals.total)}
          </Text>
          <Text style={s.small}>
            Difference · {fmt(proposal.totals.total - job.body.expectedTotalMinor)} · Confirm with
            the guest and check for a previous order before continuing.
          </Text>
          <Button
            title="Accept revised order"
            onPress={async () => {
              await client.reprice(
                o,
                job.id,
                proposal.draft,
                Number(proposal.totals.total),
                proposal.totals,
              );
              refresh();
            }}
          />
        </>
      )}
      {access.pages.some((p) => p.to === '/assisted-orders') && (
        <Button
          light
          small
          title="Review with supervisor"
          onPress={async () => {
            const r = await client.api('/staff/mobile/inbox/help/' + o.id, {
              requestId: randomUUID(),
            });
            Alert.alert(
              'Supervisor review',
              r.duplicate
                ? 'Already requested'
                : r.accepted
                  ? 'Request sent. Keep this order queued until the price is confirmed.'
                  : 'Contact your supervisor directly.',
            );
          }}
        />
      )}
    </View>
  );
}

export function LastSale() {
  const { client, o, online, refresh } = useWork();
  const [open, toggle] = useState(false);
  const feed = useFeed(
    open && online
      ? orders + '/history/' + o.propertyId + '?outletId=' + o.id + '&day=all&page=1'
      : '',
    15000,
  );
  const last = feed.data?.orders?.[0];
  return (
    <View style={s.col}>
      <Button
        small
        light
        disabled={!online}
        title={open ? 'Hide last order' : 'Last order · review or print'}
        onPress={() => toggle(!open)}
      />
      {open && (
        <View style={s.card}>
          {feed.status}
          {last ? (
            <>
              <Text style={s.h}>
                #{last.number} · {pretty(last.status)}
              </Text>
              <Text style={s.small}>
                {last.items.map((v: any) => v.quantity + ' × ' + v.name).join(' · ')}
              </Text>
              <ChargeDetails row={last} />
              <Text style={s.h}>
                {money(last.totalMinor, last.currency)} · {money(last.dueMinor, last.currency)} due
              </Text>
              <Changes order={last.id} />
              <Button
                title="Print current document"
                onPress={async () => {
                  await client.print(o, () => client.issue(o, last.id, 'auto', 'print'));
                  refresh();
                }}
              />
            </>
          ) : (
            feed.data && <Text style={s.text}>No orders at this outlet.</Text>
          )}
        </View>
      )}
    </View>
  );
}
