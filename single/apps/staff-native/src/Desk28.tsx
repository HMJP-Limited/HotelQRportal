import { appVersion } from './updates';
import { stats as printStats } from './readiness';
import { ExportPage } from './Review29';
import React, { useState } from 'react';
import { Share, View } from 'react-native';
import { Text, Alert } from './locale';
import { Button, s, useWork, useFeed, pretty, money, Tabs } from './ui';
import { balance, canCheck, jobLabel, type TicketJob, type ServiceSale } from './pilot28';
import { useLanguage } from './locale';

export function ServiceRegister({ lead }: { lead: boolean }) {
  const { o, client, refresh, online } = useWork();
  const { t } = useLanguage();
  const [tab, set] = useState(''),
    [page, go] = useState(1),
    [busy, wait] = useState(false);
  const url = '/staff/outlets/' + o.id + '/departments/';
  const ledger = tab === 'ledger' && lead;
  const { data, status } = useFeed(
    !tab || !online ? '' : url + (ledger ? 'ledger?days=30&' : 'jobs?') + 'page=' + page,
    30000,
  );
  const act = async (row: TicketJob, choice: string) => {
    if (busy || !online) return;
    wait(true);
    try {
      if (choice === 'copy')
        await client.print(o, () => client.servicePrint(o, row.team, row.requestId));
      else {
        const result = await client.api(url + 'result', {
          team: row.team,
          job: row.job,
          request: row.requestId,
          action: choice,
        });
        if (result.state !== choice) throw Error('Already reviewed');
        if (client.read(o, 'review-print:' + row.job))
          client.resolvePrint(o, row.job, choice === 'confirmed');
      }
      refresh();
    } catch (e: any) {
      Alert.alert(t('Check paper'), e.message);
    } finally {
      wait(false);
    }
  };
  const confirm = (row: TicketJob, choice: string) =>
    Alert.alert(
      t('Check paper'),
      t(choice === 'copy' ? 'Print a marked copy?' : 'Have you checked the printer?'),
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t(
            choice === 'confirmed'
              ? 'Paper confirmed'
              : choice === 'copy'
                ? 'Print copy'
                : 'No output',
          ),
          onPress: () => void act(row, choice),
        },
      ],
    );
  return (
    <View style={s.col}>
      <Button
        light
        title={tab ? 'Close register' : 'Print control centre'}
        onPress={() => {
          set(tab ? '' : 'jobs');
          go(1);
        }}
      />
      {!!tab && (
        <>
          {lead && (
            <Tabs
              items={{ jobs: 'Print jobs', ledger: 'Service ledger' }}
              value={tab}
              set={(v) => {
                go(1);
                set(v);
              }}
            />
          )}
          {!online ? <Text style={s.small}>Reconnect to review shared work.</Text> : status}
          {ledger && (
            <Text style={s.small}>
              Last 30 days · Order totals include non-service lines. PMS postings are shown
              separately.
            </Text>
          )}
          {online &&
            ledger &&
            data?.map((r: ServiceSale) => {
              const b = balance(r);
              return (
                <View key={r.id} style={s.card}>
                  <Text style={s.h}>
                    {r.number} · {r.teams}
                  </Text>
                  <Text style={s.text}>Services · {money(Number(r.services), r.currency)}</Text>
                  <Text style={s.small}>Order total · {money(r.total, r.currency)}</Text>
                  <Text style={s.small}>
                    Cash · {money(Number(r.cash), r.currency)} · Captured ·{' '}
                    {money(Number(r.captured), r.currency)}
                  </Text>
                  <Text style={s.small}>
                    Refunds · {money(Number(r.refunds), r.currency)} · Payouts ·{' '}
                    {money(Number(r.payouts), r.currency)}
                  </Text>
                  <Text style={s.text}>Difference · {money(b.difference, r.currency)}</Text>
                  {r.postings && (
                    <Text style={s.small}>
                      PMS · {r.postings} · {r.currency} (minor units)
                    </Text>
                  )}
                </View>
              );
            })}
          {online &&
            !ledger &&
            data?.map((r: TicketJob) => (
              <View key={r.job} style={s.card}>
                <Text style={s.h}>
                  {pretty(r.team)} · {r.requestId.slice(0, 8)}
                </Text>
                <Text style={s.small}>
                  {r.station} · {new Date(r.created).toLocaleString()}
                </Text>
                <Text style={s.small}>
                  {r.original ? 'Original' : 'Copy'} · {r.ordinal} · {r.job.slice(0, 8)}
                </Text>
                <Text style={s.text}>{jobLabel(r)}</Text>
                {canCheck(r) && (
                  <View style={s.row}>
                    <Button
                      small
                      disabled={busy}
                      title="Paper confirmed"
                      onPress={() => confirm(r, 'confirmed')}
                    />
                    <Button
                      small
                      light
                      disabled={busy}
                      title="No output"
                      onPress={() => confirm(r, 'missing')}
                    />
                  </View>
                )}
                {r.state === 'missing' && r.canReview && (
                  <Button disabled={busy} title="Print copy" onPress={() => confirm(r, 'copy')} />
                )}
              </View>
            ))}
          {online && lead && (
            <ExportPage
              name={ledger ? 'service-sales' : 'department-jobs'}
              rows={data}
              load={async () => {
                const rows: any[] = [];
                for (let i = 1; ; i++) {
                  const page = await client.api(
                    url + (ledger ? 'ledger?days=30&' : 'jobs?') + 'page=' + i,
                  );
                  rows.push(...page);
                  if (page.length < 25) break;
                }
                return rows;
              }}
            />
          )}
          {online && data?.length === 0 && <Text style={s.small}>No records</Text>}
          <View style={s.row}>
            <Button
              small
              light
              disabled={page === 1 || busy}
              title="Previous"
              onPress={() => go(page - 1)}
            />
            <Text style={s.text}>{page}</Text>
            <Button
              small
              light
              disabled={data?.length !== 25 || busy}
              title="Next"
              onPress={() => go(page + 1)}
            />
          </View>
        </>
      )}
    </View>
  );
}

export function OfflineHealth() {
  const { o, client } = useWork();
  const [open, set] = useState(false);
  const feeds = ['menu', 'kitchen', 'delivery', 'checks'].flatMap((key) => {
    const r = client.read(o, 'feed:' + key);
    if (!r || r.key !== client.assignmentKey(o)) return [];
    return [
      {
        key,
        age: Math.max(0, Math.floor((Date.now() - r.at) / 60000)),
        max: key === 'menu' ? 480 : 30,
      },
    ];
  });
  const history = client.history(o);
  const stats = {
    appVersion,
    printer: printStats(history),
    pendingReceipts: client.records(o, 'receipt-queue:').length,
    pendingSpool: client.records(o, 'spool:').length,
    prepared: history.filter((r) => r.copies === 2 && r.kind === 'check').length,
    orderConflicts: client.jobs(o).filter((j) => j.problem).length,
    equipment: client
      .records(o, 'equipment-')
      .map((r) => ({ width: r.value.width, ready: r.value.ready, checkedAt: r.value.checkedAt })),
    queued: client.jobs(o).length,
    printReview: client.records(o, 'review-print:').length,
    results: client.read(o, 'print-results')?.length ?? 0,
    feeds,
  };
  return (
    <View style={s.col}>
      <Button light title="Offline readiness" onPress={() => set(!open)} />
      {open && (
        <>
          {feeds.map((f) => (
            <Text key={f.key} style={s.text}>
              {pretty(f.key)} · {f.age} / {f.max} min · {f.age >= f.max ? 'Expired' : 'Cached'}
            </Text>
          ))}
          {!feeds.length && <Text style={s.small}>Open the relevant queues online first.</Text>}
          <Text style={s.small}>
            Pending sync · {stats.queued} · Check paper · {stats.printReview} · Print results ·{' '}
            {stats.results}
          </Text>
          <Button
            light
            title="Share device report"
            onPress={async () => {
              await Share.share({ message: JSON.stringify(stats, null, 2) });
            }}
          />
        </>
      )}
    </View>
  );
}
