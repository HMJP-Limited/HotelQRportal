import { ResolvePrice, Changes } from './Changes';
import { canRetryRequest } from './pilot27';
import * as SecureStore from 'expo-secure-store';
import { Station, station } from './Station';
import { recoveryHint } from './release';
import { ShiftReady } from './ShiftReady32';
import { OfflineTill } from './Till31';
import { cashButtons, queueAge } from './release';
import { Field } from './ui';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { appVersion } from './updates';
import { Action } from './Action';
import { formats } from './i18n';
import { Alert, Text } from './locale';
import React, { useState } from 'react';
import { View, NativeModules, Linking } from 'react-native';
import { Button, Sheet, Tabs, s, pretty, useWork, useFeed, red, green, name } from './ui';
import { orders } from './client';
import { permission } from './push';
import { kinds } from './printing';
import { useLanguage } from './locale';
type Context = ReturnType<typeof useWork>;
export function outstanding({ access, client, o }: Context) {
  const pages = access.pages.map((p) => p.to);
  const entries = (prefix: string) => client.records(o, prefix);
  const selling = pages.includes('/assisted-orders');
  const cashier = access.has('cashier');
  const actions = [
    ...(selling ? ['placing', 'pending-card:', 'claim-pending', 'service-draft:'] : []),
    ...(pages.includes('/runner') ? ['delivery:', 'proof:'] : []),
    ...(pages.includes('/kds') ? ['kds:'] : []),
    ...(cashier ? ['cash:', 'manual:', 'split:', 'terminal:', 'checkout:'] : []),
    ...(access.has('manager', 'property_admin') ? ['correction:'] : []),
  ]
    .flatMap(entries)
    .sort((a, b) => a.created - b.created);
  const spool = entries('spool:');
  const reviews = entries('review-print:');
  const receipts = cashier ? entries('receipt-queue:') : [];
  const seen = selling ? entries('seen-pending:') : [];
  const reports = Number(client.read(o, 'print-results')?.length ?? 0);
  const jobs = selling ? client.jobs(o) : [];
  const paper = entries('local-print:').filter(
    ({ value }) => !value.checkedAt && /unconfirmed|Check paper/i.test(value.result),
  );
  const split = entries('split-output:');
  const frozen = cashier && !!client.read(o, 'finance-shift')?.batch?.closed;
  const count =
    paper.length +
    split.length +
    Number(frozen) +
    jobs.length +
    actions.length +
    spool.length +
    reviews.length +
    receipts.length +
    seen.length +
    reports;
  return {
    paper,
    split,
    frozen,
    spool,
    jobs,
    actions,
    reviews,
    receipts,
    seen,
    reports,
    count,
    selling,
    cashier,
  };
}
export function Readiness({ open }: { open?: () => void }) {
  const context = useWork();
  const { o, online } = context;
  const {
    paper,
    split,
    frozen,
    spool,
    jobs,
    reviews,
    actions,
    reports,
    receipts,
    seen,
    selling,
    cashier,
    count,
  } = outstanding(context);
  const cards = useFeed(selling ? orders + '/pending-cards' : '', 30000);
  const manual = useFeed(cashier ? '/staff/outlets/' + o.id + '/manual-payments' : '', 30000);
  const draft = selling ? context.client.read(o, 'draft') : null;
  const checks = [
    ...(selling ? [['Open basket', draft?.cart?.length ?? 0]] : []),
    ...(selling
      ? [['Shared basket recovery', context.client.read(o, 'claim-pending') ? 1 : 0]]
      : []),
    ['Acknowledgement pending', context.client.records(o, 'probe:').length],
    ['Offline orders', jobs.length],
    ['Unresolved actions', actions.length],
    ['Check paper', paper.length + split.length],
    ...(cashier ? [['Closed shift awaiting review', Number(frozen)]] : []),
    ['Print queue and audits', spool.length + reviews.length + reports + receipts.length],
    ['Order acknowledgements', seen.length],
    ...(selling
      ? [['Card payments', cards.data?.filter((x: any) => x.outletId === o.id).length]]
      : []),
    ...(cashier ? [['Transfers and POS to verify', manual.data?.orders?.length]] : []),
  ];
  return (
    <View style={s.card}>
      <Text style={s.h}>Shift readiness</Text>
      {!!context.client.read(o, 'preflight') && (
        <Text style={s.small}>
          Equipment last checked ·{' '}
          {new Date(context.client.read(o, 'preflight').at).toLocaleString()}
        </Text>
      )}
      {checks.map(([k, n]) => (
        <View style={s.row} key={k}>
          <Text style={[s.text, s.fill]}>{k}</Text>
          <Text style={[s.text, { color: n === 0 ? green : red }]}>{n ?? 'Check online'}</Text>
        </View>
      ))}
      <Text style={s.small}>
        {online
          ? 'Check outstanding balances and cash variance. Print the final Z report and complete handover after closing.'
          : 'Reconnect before closing your shift.'}
      </Text>
      {open && <Button light title={'Sync centre · ' + count} onPress={open} />}
    </View>
  );
}
export function Control({ close }: { close: () => void }) {
  const context = useWork();
  const { o, client, online, refresh, go, access } = context;
  const {
    paper,
    split,
    frozen,
    spool,
    jobs,
    reviews,
    actions,
    reports,
    receipts,
    seen,
    selling,
    count,
  } = outstanding(context);
  const [tab, set] = useState(count ? 'incidents' : 'work');
  const [detail, choose] = useState('');
  const [paymentsOnly, payments] = useState(false);
  const isPayment = (a: { ref: string }) =>
    /^(cash|manual|split|terminal|checkout|pending-card):/.test(a.ref);
  const paymentCount = actions.filter(isPayment).length;
  const [health, show] = useState<string[]>([]);
  const { t } = useLanguage();
  const allowed = kinds(access);
  const navigate = (p: string) => {
    close();
    go(p);
  };
  const [buttons, setButtons] = useState<string>(() =>
    (client.read(o, 'cash-buttons') ?? [100, 200, 500, 1000]).join(', '),
  );
  const device = NativeModules.HotelPrinter;
  const routes = ['receipt', 'kitchen', 'bar'].filter((_, i) =>
    allowed.includes((['auto', 'kot', 'bot'] as const)[i]!),
  );
  const audit = useFeed(
    tab === 'print' && access.has('manager', 'property_admin', 'group_admin')
      ? '/staff/mobile/print-queue/' + o.id
      : '',
  );
  const paused = !!client.read(o, 'print-paused');
  const equipment = useFeed(
    tab === 'devices' && selling ? '/staff/outlets/' + o.id + '/equipment' : '',
  );
  return (
    <Sheet title={t('Sync centre') + ' · ' + count} close={close}>
      <Text verbatim style={s.h}>
        {name(o)}
      </Text>
      <Tabs
        items={{
          ...(selling || frozen ? { readiness: 'Offline readiness' } : {}),
          work: 'Pending work',
          print: 'Printing',
          devices: 'Equipment',
          shift: 'Shift readiness',
          incidents: 'Incidents',
          team: 'Team tasks',
        }}
        value={tab}
        set={set}
      />
      {(selling || frozen) &&
        tab === 'readiness' &&
        (detail === 'Offline till' && access.has('cashier') ? (
          <>
            <Button small light title="Back to readiness" onPress={() => choose('')} />
            <OfflineTill />
          </>
        ) : (
          <ShiftReady open={choose} />
        ))}
      {tab === 'team' && <Station key={o.id} />}
      {tab === 'incidents' && (
        <View style={s.card}>
          <Text style={s.h}>Station incidents</Text>
          <Text accessibilityLiveRegion="polite" style={s.cap}>
            {t('Needs attention')} ·{' '}
            {paper.length +
              split.length +
              Number(frozen) +
              actions.filter((a) => isPayment(a) || a.value.problem).length +
              reviews.length +
              jobs.filter((j) => j.problem).length +
              client.records(o, 'probe:').length}
          </Text>
          {frozen && (
            <Button
              light
              title="Closed shift awaiting review"
              onPress={() => {
                choose('Offline till');
                set('readiness');
              }}
            />
          )}
          {online && !!count && (
            <Button
              light
              title="Sync pending work"
              onPress={async () => {
                await client.syncOutlets(o, () => !client.paused && !client.closed);
                refresh();
              }}
            />
          )}
          {[...paper, ...split].map(({ value, ref }) => (
            <View key={ref} style={s.card}>
              <Text style={s.h}>Check paper · {value.number || value.ref}</Text>
              <Text style={s.small}>
                {value.route} · {new Date(value.at).toLocaleString()}
              </Text>
              <Button
                small
                light
                title="Mark checked"
                onPress={() =>
                  Alert.alert(
                    'Paper checked?',
                    'This only clears the local reminder. It will not send another copy or change the ticket.',
                    [
                      { text: 'Cancel' },
                      {
                        text: 'Checked',
                        onPress: () => {
                          client.confirmPaper(o, ref, value);
                          refresh();
                        },
                      },
                    ],
                  )
                }
              />
            </View>
          ))}
          <Button light small title="Team tasks" onPress={() => set('team')} />
          <Text style={s.small}>
            {online ? 'Online' : 'Offline'} · {name(o)} · {count} pending
          </Text>
          {!!(jobs.length + actions.length + reviews.length + spool.length) && (
            <Text style={s.small}>
              Oldest unresolved activity ·{' '}
              {queueAge(
                Math.min(...[...jobs, ...actions, ...reviews, ...spool].map((x) => x.created)),
              )}
            </Text>
          )}
          {jobs.some((j) => j.problem) && (
            <Text style={s.text}>Resolve order conflicts before retrying or handing over.</Text>
          )}
          {!!reviews.length && (
            <Text style={s.text}>Check the paper before repeating a print job.</Text>
          )}
          {!!paymentCount && (
            <Button
              light
              title={'Review payments · ' + paymentCount}
              onPress={() => {
                payments(true);
                set('work');
              }}
            />
          )}
          {routes.map((route) => {
            const h = client.printerHealth.get(client.printerKey(o, route));
            return (
              <Text key={route} style={s.text}>
                {pretty(route)} · {h ? [h.primary, h.backup].join(' / ') : 'Check in Print centre'}
              </Text>
            );
          })}
          <Button
            light
            title={'Review prints · ' + (spool.length + reviews.length + receipts.length + reports)}
            onPress={() => set('print')}
          />
          <Button
            light
            title={'Recover work · ' + (actions.length + jobs.length + seen.length)}
            onPress={() => {
              payments(false);
              set('work');
            }}
          />
          <Button light title="Check device health" onPress={() => set('devices')} />
          <Readiness />
        </View>
      )}
      {tab === 'work' && (
        <>
          <Text style={s.small}>
            Last queue check ·{' '}
            {client.read(o, 'sync-checked')
              ? new Date(client.read(o, 'sync-checked')).toLocaleString()
              : '—'}
          </Text>
          <View style={s.row}>
            {Object.entries(
              actions.reduce<Record<string, number>>((counts, a) => {
                const k = a.ref.split(':')[0]!;
                counts[k] = (counts[k] || 0) + 1;
                return counts;
              }, {}),
            ).map(([k, n]) => (
              <Text key={k} style={s.text}>
                {pretty(k)} · {n}
              </Text>
            ))}
          </View>
          <Button
            disabled={!online}
            title="Sync now"
            onPress={async () => {
              await client.sync(o);
              refresh();
            }}
          />
          {client.outlets
            .filter((v) => v.id !== o.id)
            .map((v) => {
              const n =
                client.jobs(v).length +
                [
                  'delivery:',
                  'kds:',
                  'seen-pending:',
                  'review-print:',
                  'spool:',
                  'proof:',
                  'terminal:',
                  'receipt-queue:',
                ].reduce((sum, k) => sum + client.records(v, k).length, 0);
              return n ? (
                <Text style={s.text} key={v.id}>
                  {name(v)} · {n}
                </Text>
              ) : null;
            })}
          {client.profile?.cash === false && (
            <Text style={s.small}>Offline orders disabled on this device.</Text>
          )}
          {count === 0 && <Text style={s.text}>No local work waiting for this outlet.</Text>}
          {actions
            .filter((r) => r.ref.startsWith('service-draft:'))
            .map((r) => (
              <View style={s.card} key={r.ref}>
                <Text style={s.h}>{r.value.label}</Text>
                <Text style={s.small}>
                  {r.value.problem || 'Waiting for connection'} ·{' '}
                  {queueAge(r.value.queuedAt ?? r.created)} · {r.ref.slice(-8)}
                </Text>
                {r.value.problem &&
                  canRetryRequest(
                    r.value.queuedAt ?? r.created,
                    r.value.body?.requestId,
                    r.ref,
                  ) && (
                    <Button
                      title="Retry original request"
                      disabled={!online}
                      onPress={() => client.sync(o, r.ref)}
                    />
                  )}
                <Button
                  small
                  light
                  title="Remove local request"
                  onPress={() =>
                    Alert.alert(
                      'Remove local request',
                      'Check Service Centre before sending a replacement.',
                      [
                        { text: 'Cancel' },
                        {
                          text: 'Remove',
                          onPress: () => {
                            client.save(o, r.ref);
                            client.onChange();
                          },
                        },
                      ],
                    )
                  }
                />
              </View>
            ))}
          {!!jobs.length && (
            <Text style={s.cap}>
              {jobs.length} queued · {jobs.filter((j) => j.problem).length} need review
            </Text>
          )}
          {jobs.map((j: any) => (
            <View key={j.id} style={s.card}>
              <Text style={s.h}>Offline order</Text>
              <Text style={s.small}>
                {j.label} · {j.id.slice(-8)} · {queueAge(j.created)}
              </Text>
              <Button
                small
                light
                title="Review order"
                onPress={() => {
                  close();
                  go('/assisted-orders');
                }}
              />
              <Text style={s.small}>{j.problem || 'Waiting for connection'}</Text>
              {client.read(o, 'replaying:' + j.id) && (
                <Text style={s.small}>
                  {t('Attempts')} · {client.read(o, 'replaying:' + j.id).attempts} ·{' '}
                  {queueAge(client.read(o, 'replaying:' + j.id).at)}
                </Text>
              )}
              <ResolvePrice job={j} />
              {j.problem && <Text style={s.small}>{recoveryHint(j.problem)}</Text>}
              <Button
                disabled={!online || j.expired || client.profile?.cash === false}
                title="Retry original order"
                onPress={() => client.sync(o, j.id)}
              />
            </View>
          ))}
          {(paymentCount > 0 || paymentsOnly) && (
            <Button
              light
              small
              title={paymentsOnly ? 'Show all actions' : 'Review payments'}
              onPress={() => payments(!paymentsOnly)}
            />
          )}
          {(['payment', 'orders'] as const)
            .filter((k) =>
              k === 'payment'
                ? context.access.pages.some((p) => p.to === '/assisted-orders/cashier')
                : selling && !paymentsOnly,
            )
            .map((k) => {
              const events = client.read(o, 'activity.' + k) ?? [];
              return events.length ? (
                <View key={k} style={s.card}>
                  <Text style={s.cap}>
                    {t(k === 'payment' ? 'Payment activity' : 'Offline orders')}
                  </Text>
                  {events.slice(0, 6).map((e: { at: number; status: string }, i: number) => (
                    <Text key={i} style={s.small}>
                      {new Date(e.at).toLocaleString(formats())} · {t(e.status)}
                    </Text>
                  ))}
                </View>
              ) : null;
            })}
          {actions
            .filter((a) => !a.ref.startsWith('service-draft:') && (!paymentsOnly || isPayment(a)))
            .map(({ ref, value, created }) => {
              const prefix = ref.split(':')[0]!;
              const path =
                prefix === 'kds'
                  ? '/kds'
                  : prefix === 'delivery' || prefix === 'proof'
                    ? '/runner'
                    : ['placing', 'pending-card', 'claim-pending'].includes(prefix)
                      ? '/assisted-orders'
                      : ['terminal', 'checkout', 'cash', 'manual', 'split'].includes(prefix)
                        ? '/assisted-orders/cashier'
                        : '/';
              return (
                <View key={ref} style={s.card}>
                  <Text style={s.h}>
                    {pretty(prefix)} · {value.number ?? value.title ?? 'Review'}
                  </Text>
                  <Text style={s.small}>
                    {new Date(created).toLocaleString(formats())} {value.problem}
                  </Text>
                  {prefix === 'proof' && value.problem && (
                    <Button
                      light
                      title="Dismiss expired photo"
                      onPress={() => {
                        client.save(o, ref);
                        client.onChange();
                      }}
                    />
                  )}
                  <Button light title="Review original" onPress={() => navigate(path)} />
                </View>
              );
            })}
          {!!(spool.length + reviews.length + reports + receipts.length + seen.length) && (
            <Button light title="Review print queue" onPress={() => set('print')} />
          )}
          {access.has('manager', 'property_admin') && (
            <Button light title="Supervisor approvals" onPress={() => navigate('/manager')} />
          )}
        </>
      )}
      {tab === 'shift' && (
        <>
          <Readiness />
          {access.has('manager', 'property_admin', 'group_admin') && (
            <Action
              title="Review closed POS payment"
              path={'/staff/outlets/' + o.id + '/manual-payments/review-closed'}
              fields={[
                { key: 'number', label: 'Closed order number' },
                { key: 'evidence', label: 'Provider review reference · no card details' },
              ]}
              warning="Verify no debit remains outstanding. This records your review and clears the cashier reminder. It does not record payment."
            />
          )}
          <Handover key={o.id} />
        </>
      )}
      {tab === 'print' && (
        <>
          {!!allowed.length && (
            <>
              <Text style={s.small}>
                {client.operations.attempts} attempts · {client.operations.printMinutes} min ·{' '}
                {client.operations.retrySeconds} s
              </Text>
              <Button
                light
                disabled={!online}
                title={paused ? 'Resume automatic retries' : 'Pause automatic retries'}
                onPress={() => client.setRecovery(o, !paused)}
              />
            </>
          )}
          {spool.map(({ ref, value }) => (
            <View key={ref} style={s.card}>
              <Text style={s.h}>
                {pretty(value.route)} · {value.ref}
              </Text>
              <Text style={s.small}>
                {pretty(value.kind)} ·{' '}
                {client.waiting(ref) ? 'Printing' : value.problem || 'Waiting'} ·{' '}
                {new Date(value.at).toLocaleTimeString()}
              </Text>
              <Text style={s.small}>
                {value.attempts ?? 0} / {client.operations.attempts} ·{' '}
                {value.problem || Date.now() - value.at > client.operations.printMinutes * 60000
                  ? 'Review required'
                  : value.next > Date.now()
                    ? new Date(value.next).toLocaleTimeString()
                    : 'Waiting'}
              </Text>
              <View style={s.row}>
                {(['retry', 'system', 'cancel'] as const).map((action) => {
                  const title = {
                    retry: 'Retry unsent job',
                    system: 'Use Android printing',
                    cancel: 'Cancel unsent job',
                  }[action];
                  return (
                    <Button
                      key={action}
                      small
                      light
                      disabled={!online || client.waiting(ref) || !allowed.includes(value.kind)}
                      title={title}
                      onPress={() =>
                        Alert.alert(title, value.ref + ' · Check the paper first.', [
                          { text: 'Back' },
                          {
                            text: title,
                            onPress: () =>
                              void client
                                .reviewWaiting(o, ref, action)
                                .then(() => refresh())
                                .catch((e) => Alert.alert(title, e.message)),
                          },
                        ])
                      }
                    />
                  );
                })}
              </View>
            </View>
          ))}
          <Text style={s.text}>{reports} pending print reports</Text>
          <Button
            light
            disabled={!online}
            title="Sync print status"
            onPress={() => client.flushResults(o)}
          />
          {receipts.map(({ ref, value: v }) => (
            <View style={s.card} key={ref}>
              <Text style={s.h}>Queued receipt · {v.number}</Text>
              <Button
                disabled={!online}
                title="Retry receipt preparation"
                onPress={async () => {
                  const warning = await client.automaticReceipt(o, v.number, v.key, true);
                  if (warning) Alert.alert(warning);
                  refresh();
                }}
              />
              <Button
                light
                title="Already handled"
                onPress={() =>
                  Alert.alert(
                    'Remove queued receipt?',
                    'Check the receipt first. This does not change payment.',
                    [
                      { text: 'Cancel' },
                      {
                        text: 'Verified',
                        onPress: () => {
                          client.save(o, ref);
                          refresh();
                        },
                      },
                    ],
                  )
                }
              />
            </View>
          ))}
          {seen.map(({ ref, value }) => (
            <Button
              key={ref}
              disabled={!online}
              title={'Retry Mark seen · ' + value.number}
              onPress={async () => {
                await client.acknowledge(o, ref.slice(13));
                refresh();
              }}
            />
          ))}
          {reviews.map(({ ref, value: j }) => (
            <View style={s.card} key={ref}>
              <Text style={s.h}>
                {j.ref} · {pretty(j.kind)}
              </Text>
              <Text style={s.text}>{j.state}</Text>
              <Text style={s.small}>
                Check the physical output before continuing. This will not send another print.
              </Text>
              {[true, false].map((done) => (
                <Button
                  key={String(done)}
                  light={!done}
                  title={done ? 'Confirm output' : 'No output'}
                  onPress={() => {
                    client.resolvePrint(o, j.id, done);
                    refresh();
                  }}
                />
              ))}
            </View>
          ))}
          {!!audit.data?.length && (
            <>
              <Text style={s.h}>Outlet queue requests</Text>
              {audit.data.map((a: any) => (
                <Text key={a.id} style={s.small}>
                  {new Date(a.createdAt).toLocaleString()} · {a.actorId?.slice(-6)} ·{' '}
                  {pretty(a.after.action)} · {pretty(a.after.route)}
                </Text>
              ))}
            </>
          )}
          {selling && <SavedDocuments key={o.id} />}
          <Text style={s.small}>Open Print centre → History for marked copies.</Text>
        </>
      )}
      {tab === 'incidents' && <Changes />}
      {tab === 'devices' && (
        <>
          {selling && (
            <>
              <Text style={s.cap}>Order workspace</Text>
              {client.profile?.operations ? (
                <Text style={s.small}>{pretty(client.operations.layout)} · QR Admin</Text>
              ) : (
                <Tabs
                  value={client.read(o, 'order-layout') ?? 'auto'}
                  items={{
                    auto: 'Automatic',
                    mobile: 'Phone',
                    tablet: 'Tablet',
                    pos: 'Compact POS',
                  }}
                  set={(v) => {
                    client.save(o, 'order-layout', v);
                    refresh();
                  }}
                />
              )}
            </>
          )}
          {access.has('cashier') && (
            <View style={s.card}>
              <Field label="Quick cash amounts" value={buttons} onChangeText={setButtons} />
              <Text style={s.small}>
                Enter one to six different whole amounts, separated by commas.
              </Text>
              <Button
                small
                light
                title="Save cash buttons"
                onPress={() => {
                  client.save(o, 'cash-buttons', cashButtons(buttons));
                  refresh();
                  Alert.alert('Saved');
                }}
              />
            </View>
          )}
          <Button
            title="Check device health"
            onPress={async () => {
              const state = await device?.diagnostics?.();
              const info = [
                online ? 'Online' : 'Offline',
                (await permission()) ? 'Notifications allowed' : 'Notifications blocked',
              ];
              if (state)
                info.push(
                  Math.floor(state.freeMB) + ' MB available',
                  'Android channels · ' +
                    (state.channels ?? 0) +
                    ' · Blocked ' +
                    (state.blocked ?? 0) +
                    ' · Silent ' +
                    (state.silent ?? 0),
                  state.powerSave ? 'Power saving on' : 'Power saving off',
                  ...(state.batteryPct >= 0 && state.batteryPct < 15
                    ? ['Low battery · Connect charger']
                    : []),
                  ...(state.freeMB < 256 ? ['Low storage · Free space before printing'] : []),
                  state.batteryPct +
                    '% · ' +
                    (state.camera ? 'Camera' : 'No camera') +
                    ' · USB ' +
                    state.usbDevices,
                );
              for (const route of routes)
                if (device)
                  info.push(
                    pretty(route) +
                      ' · ' +
                      (await device.printerStatus(client.printerKey(o, route))),
                  );
              show(info);
            }}
          />
          <Button
            light
            small
            title="Open Android notification settings"
            onPress={() => Linking.openSettings()}
          />
          {health.map((x) => (
            <Text key={x} style={s.text}>
              {x}
            </Text>
          ))}
          {device && (
            <Button
              light
              title="Share support summary"
              onPress={async () => {
                const d = await device.diagnostics();
                const file = new File(Paths.cache, 'HotelQR-support-' + Date.now() + '.json');
                try {
                  file.create();
                  file.write(
                    JSON.stringify(
                      {
                        version: appVersion,
                        at: new Date().toISOString(),
                        online,
                        battery: d.batteryPct,
                        powerSave: d.powerSave,
                        blockedChannels: d.blocked,
                        silentChannels: d.silent,
                        latency: client.signalMs,
                        oldestOrderMinutes: jobs.length
                          ? Math.max(0, Math.floor((Date.now() - jobs[0].created) / 60000))
                          : 0,
                        routes: routes
                          .map((r) => client.printerHealth.get(client.printerKey(o, r)))
                          .filter(Boolean),
                        usbDevices: d.usbDevices,
                        freeMB: Math.floor(d.freeMB),
                        exit: d.exit,
                        notifications: await permission(),
                        operations: client.operations,
                        waiting: spool.length,
                        reviews: reviews.length,
                        conflicts: jobs.filter((j) => j.problem).length,
                        paymentReviews: paymentCount,
                        unconfirmedOutputs: paper.length + split.length,
                        closedShiftAwaitingReview: frozen,
                        pendingProbes: client.records(o, 'probe:').length,
                        startupMs: Number(SecureStore.getItem('startup.ms')) || undefined,
                        lockedStation: client.profile?.lockStation
                          ? client.profile.station
                          : undefined,
                        offline: jobs.length,
                        paused,
                      },
                      null,
                      2,
                    ),
                  );
                  await Sharing.shareAsync(file.uri, { mimeType: 'application/json' });
                } finally {
                  if (file.exists) file.delete();
                }
              }}
            />
          )}
          <Button light title="Open Android settings" onPress={() => Linking.openSettings()} />
          {device &&
            routes.map((route) => (
              <Button
                key={route}
                light
                title={'Configure ' + route + ' printer'}
                onPress={() => device.settingsFor(client.printerKey(o, route))}
              />
            ))}
          <Text style={s.small}>
            Set a backup LAN printer with matching paper. Failover is only attempted before the
            first write.
          </Text>
          {equipment.data && (
            <Text style={s.small}>
              Outlet equipment ·{' '}
              {Object.keys(equipment.data)
                .filter((k) => equipment.data[k] === true)
                .map(pretty)
                .join(' · ') || 'Check outlet configuration'}
            </Text>
          )}
          {client
            .history(o)
            .slice(0, 5)
            .map((j) => (
              <Text style={s.small} key={j.id}>
                {j.route} · {j.state} · {j.elapsedMs ?? '—'} ms
              </Text>
            ))}
        </>
      )}
    </Sheet>
  );
}
import { PreShift } from './Operations27';
function Handover() {
  const { client, o, access, online } = useWork();
  const [done, check] = useState<string[]>([]);
  const [opening, start] = useState(true);
  const pending = outstanding(useWork()).count;
  const key = 'shift-check:' + String(opening);
  const [stamp, confirm] = useState(0);
  const last = client.read(o, key);
  const steps = opening
    ? [
        'Verify outlet and staff identity',
        'Check printer paper and test ticket',
        'Check connection and alerts',
        'Confirm power and backup printer',
        ...(access.has('cashier') ? ['Confirm opening float'] : []),
      ]
    : [
        'Review pending work',
        'Check printed copies',
        ...(access.has('cashier') ? ['Reconcile the till'] : []),
        'Brief the next shift',
      ];
  return (
    <View style={s.card}>
      <View style={s.row}>
        <Button
          small
          light={!opening}
          title="Open shift"
          onPress={() => {
            start(true);
            check([]);
          }}
        />
        <Button
          small
          light={opening}
          title="Handover"
          onPress={() => {
            start(false);
            check([]);
          }}
        />
      </View>
      <Text style={s.h}>{opening ? 'Opening checklist' : 'Handover checklist'}</Text>
      {opening && <PreShift />}
      {opening && <Changes />}
      {pending > 0 && <Text style={s.small}>Resolve pending work before handover · {pending}</Text>}
      <Text style={s.small}>
        {name(o)} · {client.user.name} · {done.length}/{steps.length}
      </Text>
      {steps.map((v) => (
        <Button
          key={v}
          title={(done.includes(v) ? '✓ ' : '') + v}
          disabled={!opening && pending > 0 && v === steps[steps.length - 1]}
          light={!done.includes(v)}
          onPress={() => check(done.includes(v) ? done.filter((x) => x !== v) : [...done, v])}
        />
      ))}
      <Button
        small
        title="Record completion"
        disabled={!online || done.length !== steps.length || (!opening && pending > 0)}
        onPress={async () => {
          await client.api(station(o.id), { type: 'checklist', steps: done, opening });
          const at = Date.now();
          client.save(o, key, { at, done });
          confirm(at);
          check([]);
        }}
      />
      {!!last?.at && (
        <Text key={stamp} style={s.small}>
          Last confirmed · {new Date(last.at).toLocaleString(formats())}
        </Text>
      )}
      <Text style={s.small}>Recorded for your supervisor. Close your shift separately.</Text>
    </View>
  );
}

function SavedDocuments() {
  const { client, o } = useWork();
  const [list, show] = useState<ReturnType<typeof client.savedCopies>>();
  const [lookup, find] = useState('');
  const [policy, set] = useState(() => client.cachePolicy(o));
  const change = (limit: number, hours: number) => {
    client.save(o, 'cache-policy', { limit, hours });
    client.trimCopies(o);
    set({ limit, hours });
    if (list) show(client.savedCopies(o));
  };
  return (
    <View style={s.card}>
      <Text style={s.h}>Offline copies</Text>
      <Text style={s.small}>
        Automatic bills and receipts only. Reducing either limit removes older copies immediately.
      </Text>
      <Tabs
        value={String(policy.limit)}
        set={(v) => change(+v, policy.hours)}
        items={{ 0: 'Off', 12: '12', 25: '25', 50: '50', 100: '100', 250: '250' }}
      />
      {!!policy.limit && (
        <>
          <Tabs
            value={String(policy.hours)}
            set={(v) => change(policy.limit, +v)}
            items={{ 1: '1 h', 4: '4 h', 8: '8 h', 12: '12 h', 24: '24 h' }}
          />
          <Button
            small
            light
            title={list ? 'Close list' : 'Review saved copies'}
            onPress={() => show(list ? undefined : client.savedCopies(o))}
          />
          {list?.length === 0 && <Text style={s.small}>No saved copies</Text>}
          {!!list?.length && (
            <Field label="Find a saved reference" value={lookup} onChangeText={find} />
          )}
          {list
            ?.filter((r) =>
              decodeURIComponent(r.ref.split('/').pop()!)
                .toLowerCase()
                .includes(lookup.trim().toLowerCase()),
            )
            .map((r) => (
              <View key={r.ref} style={s.row}>
                <Text style={[s.text, s.fill]} selectable>
                  {decodeURIComponent(r.ref.split('/').pop()!.split('?')[0]!)} ·{' '}
                  {new Date(r.created).toLocaleTimeString()} · Expires{' '}
                  {new Date(r.created + policy.hours * 3600000).toLocaleTimeString()}
                </Text>
                <Button
                  small
                  light
                  title="Remove"
                  onPress={() => {
                    client.save(o, r.ref);
                    show(client.savedCopies(o));
                  }}
                />
              </View>
            ))}
        </>
      )}
    </View>
  );
}
