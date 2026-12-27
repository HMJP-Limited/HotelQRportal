import { cachePhotos } from './photos34';
import { Paths } from 'expo-file-system';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useWork, Button, Field, s, money } from './ui';
import { Text } from './locale';
import { orders } from './client';
import { ReportSlip } from './Breakfast31';
import { offlineProfile } from './offline32';
import { paymentNames } from './pilot31';
export function ShiftReady({ open }: { open: (v: string) => void }) {
  const { client: c, o, online, access, refresh } = useWork();
  const [filter, change] = useState('all');
  const [query, search] = useState('');
  const grant = offlineProfile(c.user.id);
  const templates = c.cachedTemplates(o);
  const ready = grant?.operator === c.user.id && grant?.outlet === o.id;
  const cashier = access.has('cashier');
  const jobs = c.jobs(o);
  const menu = orders + '/outlets/' + o.id + '?posMenus=1';
  const images = c.read(o, 'photo-cache'),
    cached = c.cached(o, menu);
  const snapshot = c.read(o, 'finance-cache');
  const batch = c.read(o, 'finance-shift')?.batch;
  const split = c.records(o, 'split-output:').length;
  const review =
    c.records(o, 'review-print:').length +
    split +
    c
      .records(o, 'local-print:')
      .filter(({ value: v }) => !v.checkedAt && /unconfirmed|Check paper/.test(v.result)).length;
  const log = c
    .records(o, 'local-order:')
    .reverse()
    .map((r) => r.value);
  const rows = [
    ...jobs.map((j) => ({
      at: j.created,
      id: j.id,
      state: j.problem ? 'Review' : 'Queued',
      amount: j.body.expectedTotalMinor,
      location: j.label,
      method: j.body.payment.method,
      currency: j.currency,
      number: '',
    })),
    ...log,
  ].filter(
    (r) =>
      (filter === 'all' || r.state === filter) &&
      [r.number, r.location, r.method, r.id, r.state]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const stamp = (at: number) => new Date(at).toLocaleString();
  return (
    <>
      <Text style={s.h}>
        {o.nameI18n.en} · {online ? 'Online' : 'Offline'}
      </Text>
      <View style={s.card}>
        <Text style={s.text}>
          {c.cached(o, menu)
            ? 'Menu ready · ' + stamp(c.read(o, 'feed:menu').at)
            : 'Menu sync required'}
        </Text>
        <Text style={s.text}>
          {templates
            ? 'QR Admin · ' + templates.data.design + ' · ' + stamp(templates.at)
            : 'Print template sync required'}
        </Text>
        <Text style={s.text}>
          {ready && grant
            ? 'Offline PIN ready · ' +
              Math.max(0, Math.ceil((grant.until - Date.now()) / 60000)) +
              ' min remaining'
            : 'Offline PIN unavailable'}
        </Text>
        <Text style={s.small}>
          Menu · {cached?.items?.length ?? 0} items ·{' '}
          {Math.floor(Paths.availableDiskSpace / 1048576)} MB free
        </Text>
        {images && (
          <Text style={s.small}>
            Offline photos · {images.saved}/{images.total} · {stamp(images.at)}
          </Text>
        )}
        {!!cached?.items?.length && (
          <Button
            small
            light
            title="Refresh offline photos"
            disabled={!online}
            onPress={async () => {
              await cachePhotos(c, o, cached.items, true);
              refresh();
            }}
          />
        )}
        {cashier && (
          <Text style={s.text}>
            {batch
              ? batch.closed
                ? 'Reconciliation required'
                : 'Offline shift open'
              : snapshot
                ? 'Till synced · ' + stamp(snapshot.at)
                : 'Till sync required'}
          </Text>
        )}
        {c.profile?.cash && (
          <Button
            light
            small
            disabled={!online}
            title="Prepare for offline service"
            onPress={async () => {
              const [catalogue] = await Promise.all([
                c.api(menu),
                c.syncTemplates(o),
                c.api('/staff/hotel-information/' + o.propertyId).catch(() => null),
              ]);
              if (catalogue?.items) void cachePhotos(c, o, catalogue.items, true);
              c.save(o, 'last-confirmed', Date.now());
              if (cashier && !batch) {
                const data = await c.api('/staff/outlets/' + o.id + '/offline-finance');
                if (!data?.day) throw Error('Open the business day first');
                c.save(o, 'finance-cache', { ...data, at: Date.now() });
              }
              refresh();
            }}
          />
        )}
        {cashier && (!!batch || c.profile?.cash) && (
          <Button title="Offline till" small light onPress={() => open('Offline till')} />
        )}
      </View>
      <View style={s.card}>
        <Text style={s.h}>Handover</Text>
        <Text style={s.text}>
          {jobs.length} waiting · {jobs.filter((j) => j.problem).length} to review · {review} print
          checks
        </Text>
        <Text style={s.small}>
          Check printed copies and provisional payments with the next cashier. Confirm sync before
          changing stations.
        </Text>
        <Button
          small
          light
          title="Sync saved orders"
          disabled={!online || !jobs.length}
          onPress={() => c.sync(o)}
        />
      </View>
      <Field
        label="Find local number, destination or payment"
        value={query}
        onChangeText={search}
      />
      <Text style={s.h}>Offline history · {rows.length}</Text>
      <View style={s.row}>
        {['all', 'Queued', 'Review', 'Synced', 'Discarded'].map((k) => (
          <Button key={k} title={k} small light={filter !== k} onPress={() => change(k)} />
        ))}
      </View>
      {!!rows.length && (
        <ReportSlip
          lines={[
            o.nameI18n.en,
            'OFFLINE LOG • NOT A RECEIPT',
            ...rows.flatMap((r) => [
              stamp(r.at) + ' ' + r.state,
              'Local ' + r.id.slice(0, 8) + ' ' + r.number,
              r.location + ' ' + paymentNames[r.method] + ' ' + money(r.amount, r.currency),
            ]),
          ]}
        />
      )}
      {rows.map((r) => (
        <View key={r.id} style={s.card}>
          <Text style={s.h}>
            {r.state} · {r.number || r.id.slice(0, 8)} · {money(r.amount, r.currency)}
          </Text>
          <Text style={s.small}>
            {stamp(r.at)} · {r.location} · {paymentNames[r.method]}
          </Text>
          <Text style={s.small}>{r.id}</Text>
        </View>
      ))}
    </>
  );
}
