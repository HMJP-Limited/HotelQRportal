import { reportTypes, type ReportType } from '../../staff/src/desktop/summary-document';
import { Amend } from './Amend';
import { AppState, Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { printerGuide } from './pilot22';
import { stats, printerHealth, rollAdvice } from './readiness';
import { Alert } from './locale';
import { name as outletName } from './ui';
import { formats } from './i18n';
import { Text } from './locale';
import React, { useState } from 'react';
import { NativeModules, ScrollView, View, Image } from 'react-native';
import { Printer, ChartColumn, BookOpen } from 'lucide-react-native';
import {
  Tabs,
  Button,
  Field,
  Choice,
  Sheet,
  s,
  useWork,
  useFeed,
  green,
  money,
  pretty,
} from './ui';
import {
  dataUrl,
  documents,
  additional,
  type Extra,
  forcedA4,
  kinds,
  sheets,
  type Kind,
  type Output,
  type Route,
} from './printing';
import {
  documentPdf,
  fields,
  heading,
  period,
  sheet,
  type Report,
} from '../../staff/src/desktop/summary-document';
import { dateRange } from './safety';
import { Guide } from './Guide';

const printer = NativeModules.HotelPrinter;
const options = (values: string[]) =>
  values.map((id) => ({ id, name: id === 'default' ? 'Hotel setting' : id.toUpperCase() }));

export function Preview({ uri, close }: { uri: string; close: () => void }) {
  const [page, set] = useState(0),
    [zoom, enlarge] = useState(false);
  const [data, load] = useState<{ uri: string; aspect: number; pages: number }>();
  const [error, fail] = useState('');
  React.useEffect(() => {
    let active = true;
    load(undefined);
    printer
      .preview(uri, page)
      .then((value: any) => {
        if (active) load(value);
      })
      .catch(() => {
        if (active) fail('Preview unavailable. Use Share PDF to open a copy.');
      });
    return () => {
      active = false;
    };
  }, [uri, page]);
  return (
    <Sheet title="Print preview" close={close}>
      {data ? (
        <>
          <View style={s.row}>
            <Button small light disabled={!page} title="Previous" onPress={() => set(page - 1)} />
            <Text style={s.text}>
              {page + 1} / {data.pages}
            </Text>
            <Button
              small
              light
              disabled={page + 1 >= data.pages}
              title="Next"
              onPress={() => set(page + 1)}
            />
          </View>
          <Button
            light
            small
            title={zoom ? 'Fit page' : 'Zoom 2×'}
            onPress={() => enlarge(!zoom)}
          />
          <ScrollView horizontal contentContainerStyle={{ width: zoom ? '200%' : '100%' }}>
            <Image
              accessibilityLabel="Document page"
              source={{ uri: data.uri }}
              resizeMode="contain"
              style={{ width: '100%', aspectRatio: data.aspect }}
            />
          </ScrollView>
        </>
      ) : (
        <Text style={s.text}>{error || 'Preparing preview…'}</Text>
      )}
    </Sheet>
  );
}

export function StationTicket({ number, kind }: { number: string; kind: 'bot' | 'kot' }) {
  const { client, o, online, access } = useWork();
  if (!kinds(access).includes(kind)) return null;
  return (
    <Button
      small
      light
      title={kind === 'kot' ? 'Print kitchen ticket' : 'Print bar ticket'}
      disabled={!online}
      onPress={() => client.print(o, () => client.issue(o, number, kind, 'print'))}
    />
  );
}

function routesFor(access: ReturnType<typeof useWork>['access']) {
  const allowed = kinds(access);
  const routes: Route[] = [];
  if (allowed.includes('sales') || access.has('runner')) routes.push('receipt');
  if (allowed.includes('kot')) routes.push('kitchen');
  if (allowed.includes('bot')) routes.push('bar');
  return routes;
}
type Probe = {
  feed?: number;
  backupFeed?: number;
  density?: number;
  backupDensity?: number;
  cut?: boolean;
  backupCut?: boolean;
  verified?: boolean;
  backupVerified?: boolean;
  backupDots?: number;
  primary: string;
  backup: string;
  ids: string;
  status: string;
  standby: string;
};
export function usePrinterChecks() {
  const { client, o, access } = useWork();
  const routes = routesFor(access);
  const key = JSON.stringify(routes.map((r) => client.printerKey(o, r)));
  const [snapshot, save] = useState<{ key: string; data: Map<Route, Probe> }>();
  const [tick, retry] = useState(0);
  React.useEffect(() => {
    if (!printer?.hardwareIds || !routes.length) return;
    let alive = true,
      busy = false;
    async function check() {
      if (!alive || busy || client.closed || AppState.currentState !== 'active') return;
      busy = true;
      const data = new Map<Route, Probe>();
      try {
        for (const route of routes) {
          if (!alive || client.closed || AppState.currentState !== 'active') return;
          const id = client.printerKey(o, route);
          let result: Probe;
          try {
            const ids = await printer.hardwareIds(id);
            const status = await printer.printerStatus(id);
            const standby = await printer.checkBackup(id);
            result = { ...ids, status, standby };
          } catch {
            result = {
              primary: '',
              backup: '',
              ids: '',
              status: 'Check connection',
              standby: 'Unknown',
            };
          }
          if (!alive) return;
          client.printerHealth.set(id, {
            ...printerHealth(route, result.status, result.standby),
            confirmed: result.primary
              ? !!(result.verified && (!result.backup || result.backupVerified))
              : undefined,
          });
          data.set(route, result);
          save({ key, data: new Map(data) });
        }
      } finally {
        busy = false;
      }
    }
    void check();
    const timer = setInterval(check, 90000);
    const wake = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      alive = false;
      clearInterval(timer);
      wake.remove();
    };
  }, [key, tick, client]);
  const data = snapshot?.key === key ? snapshot.data : new Map<Route, Probe>();
  return {
    routes,
    data,
    refresh: () => retry((v) => v + 1),
    warning: routes.some((route) => {
      const h = client.printerHealth.get(client.printerKey(o, route));
      return h?.primary === 'check' || h?.backup === 'check';
    }),
  };
}
export function Calibration({
  id,
  check,
  backup = false,
  refresh,
}: {
  id: string;
  check: Probe;
  backup?: boolean;
  refresh: () => void;
}) {
  const max = check.status.includes('76 mm') ? 512 : check.status.includes('80 mm') ? 576 : 384;
  const current = backup ? check.backupDots : Number(check.status.match(/(\d+) dots/)?.[1]);
  const [expanded, toggle] = useState(false),
    [feed, setFeed] = useState(String((backup ? check.backupFeed : check.feed) ?? 3)),
    [dots, size] = useState(String(current || max)),
    [weight, tone] = useState(String((backup ? check.backupDensity : check.density) ?? 165)),
    [cut, setCut] = useState((backup ? check.backupCut : check.cut) === false ? 'no' : 'yes'),
    [verified, set] = useState(''),
    [note, say] = useState('');
  const key = [dots, weight, cut, feed].join('.');
  const test = async () => {
    set('');
    say('Testing…');
    const target = await printer.calibrate(id, backup, +dots, +weight, cut === 'yes', +feed);
    set(key + '|' + target);
    say(
      backup
        ? 'Backup test sent. Inspect both edges and feed.'
        : 'Inspect both edges, print density and feed. Narrow the width if clipping occurs.',
    );
  };
  return (
    <View style={s.col}>
      <Button
        small
        light
        title={expanded ? 'Close calibration' : backup ? 'Calibrate backup' : 'Calibrate primary'}
        onPress={() => toggle(!expanded)}
      />
      {expanded && (
        <>
          <Text style={s.small}>
            1 · Match the paper to the printer. Use the same roll and model on both routes. Cutting
            requires a cutter.
          </Text>
          <Tabs
            value={dots}
            set={size}
            items={Object.fromEntries(
              Array.from(new Set([max, max - 16, max - 32, max - 64, current || max])).map((w) => [
                w,
                w + ' dots',
              ]),
            )}
          />
          <Tabs
            value={weight}
            set={tone}
            items={{
              [String((backup ? check.backupDensity : check.density) ?? 165)]: String(
                (backup ? check.backupDensity : check.density) ?? 165,
              ),
              135: 'Lighter',
              165: 'Standard',
              195: 'Darker',
            }}
          />
          <Text style={s.cap}>Feed lines</Text>
          <Tabs
            value={feed}
            set={setFeed}
            items={Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, String(i + 1)]))}
          />
          <Tabs value={cut} set={setCut} items={{ yes: 'Feed & cut', no: 'Feed only' }} />
          <Text style={s.small}>
            2 · Print a test on every configured printer using these settings.
          </Text>
          <Text style={s.small}>{verified.startsWith(key + '|') ? 'Sent' : 'Test required'}</Text>
          <Button title={backup ? 'Test backup' : 'Test primary'} onPress={test} />
          {!!note && <Text style={s.small}>{note}</Text>}
          {verified.startsWith(key + '|') && (
            <Button
              title="Looks correct · Save calibration"
              onPress={async () => {
                await printer.applyCalibration(
                  id,
                  backup,
                  verified.split('|')[1],
                  +dots,
                  +weight,
                  cut === 'yes',
                  +feed,
                );
                set('');
                say('Calibration saved for this route.');
                refresh();
              }}
            />
          )}
        </>
      )}
    </View>
  );
}
function Diagnostics({ policy }: { policy: any }) {
  const { client, o } = useWork();
  const { routes, data, refresh } = usePrinterChecks();
  const metrics = stats(client.history(o));
  const [, mark] = useState(0);
  if (!printer) return null;
  return (
    <>
      <Text style={s.h}>{outletName(o)}</Text>
      <Text style={s.small}>
        1 · Configure a route and roll. 2 · Check both printers. 3 · Print a test ticket and inspect
        both edges before enabling silent printing.
      </Text>
      {routes.map((route) => {
        const id = client.printerKey(o, route);
        const check = data.get(route);
        const paper =
          policy?.documents?.find(
            (p: any) =>
              p.kind === (route === 'bar' ? 'bot' : route === 'kitchen' ? 'kot' : 'sales'),
          )?.paper ||
          policy?.paper ||
          '';
        const fingerprint = JSON.stringify([id, check, paper]);
        const guide = check && printerGuide(check.status, paper, check.standby);
        return (
          <View style={s.card} key={route}>
            <Text style={s.h}>
              {pretty(route)} printer
              {client.profile?.routes.some((r) => r.outletId === o.id && r.route === route)
                ? ' · QR Admin'
                : ''}
            </Text>
            {guide && (
              <View style={s.col}>
                <Text style={s.cap}>{guide.profile}</Text>
                <Text accessibilityLiveRegion="polite" style={s.text}>
                  {guide.action}
                </Text>
              </View>
            )}
            <Text style={s.text}>{check?.status ?? 'Checking printer…'}</Text>
            <View style={s.row}>
              <Button
                small
                light
                title="Configure"
                onPress={() => {
                  mark((v) => v + 1);
                  printer.settingsFor(id);
                }}
              />
              <Button small light title="Check connection" onPress={refresh} />
            </View>
            {!!check && (
              <>
                <Text style={s.small}>Primary · {check.primary || 'Android system'}</Text>
                <Text style={s.small}>
                  Backup · {check.backup} {check.standby}
                </Text>
                {!!check.primary && (
                  <Calibration key={fingerprint} id={id} check={check} refresh={refresh} />
                )}
                {!!check.backup && (
                  <>
                    <Text style={s.small}>Backup · {check.backupDots} dots</Text>
                    <Calibration
                      key={'secondary' + fingerprint}
                      id={id}
                      check={check}
                      backup
                      refresh={refresh}
                    />
                  </>
                )}
                {!!check.ids && (
                  <Text selectable style={s.small}>
                    Device IDs · {check.ids}
                  </Text>
                )}
                {!!paper && (
                  <Text style={s.small}>
                    Hotel · {paper} {rollAdvice(check.status, paper)}
                  </Text>
                )}
                {!!check.primary && (
                  <Text style={s.cap}>
                    {check.verified && (!check.backup || check.backupVerified)
                      ? 'Test ticket confirmed'
                      : 'Silent printing requires a confirmed test ticket on each printer.'}
                  </Text>
                )}
              </>
            )}
          </View>
        );
      })}
      <Text style={s.h}>Print diagnostics</Text>
      <Text style={s.small}>
        After a jam or power loss, inspect History before retrying. Resolve uncertain output as
        found or missing. Never collect payment again.
      </Text>
      <Text style={s.small}>
        {metrics.samples} timed jobs · Median {metrics.medianMs ?? '—'} ms · P95{' '}
        {metrics.p95Ms ?? '—'} ms · {metrics.unresolved} to review
      </Text>
      <Button
        light
        title="Share anonymous diagnostics"
        onPress={async () => {
          try {
            const file = new File(Paths.cache, 'print-health.json');
            file.write(
              JSON.stringify(
                {
                  metrics,
                  routes: routes
                    .map((r) => client.printerHealth.get(client.printerKey(o, r)))
                    .filter(Boolean),
                },
                null,
                2,
              ),
            );
            await Sharing.shareAsync(file.uri, { mimeType: 'application/json' });
          } catch {
            Alert.alert('Sharing unavailable');
          }
        }}
      />
    </>
  );
}
function Records({ available }: { available: Extra[] }) {
  const { client, o, online } = useWork();
  const [chosen, pick] = useState<Extra>(),
    [input, edit] = useState(''),
    [query, search] = useState(''),
    [preview, show] = useState('');
  const kind = chosen && available.includes(chosen) ? chosen : available[0];
  const base = '/staff/mobile/printing/' + o.id + '/records/' + kind;
  const { data, status } = useFeed(kind ? base + '?q=' + encodeURIComponent(query) : '');
  if (!kind) return <Text style={s.small}>No delivery or stock slips available.</Text>;
  return (
    <>
      <Choice
        label="Document"
        items={available.map((id) => ({ id, name: additional[id] }))}
        value={kind}
        set={(v) => {
          pick(v as Extra);
          edit('');
          search('');
        }}
      />
      <Field
        label="Order number or stock reference"
        maxLength={80}
        value={input}
        onChangeText={edit}
      />
      <View style={s.row}>
        <Button small title="Search" onPress={() => search(input.trim())} />
        <Button
          small
          light
          title="Clear"
          onPress={() => {
            edit('');
            search('');
          }}
        />
      </View>
      {status}
      <Text style={s.small}>Up to 50 recent records · {outletName(o)}</Text>
      {data?.length === 0 && <Text style={s.text}>No matching records.</Text>}
      {data?.map((row: any) => {
        const path = base + '/' + row.id + '/pdf';
        return (
          <View style={s.card} key={row.id}>
            <Text style={s.h}>{row.title}</Text>
            <Text style={s.small}>{new Date(row.at).toLocaleString(formats())}</Text>
            <View style={s.row}>
              <Button
                small
                light
                disabled={!online}
                title="Preview"
                onPress={async () => show(await client.pdf(path))}
              />
              <Button
                small
                light
                disabled={!online}
                title="Share PDF"
                onPress={() => client.document(path, true)}
              />
              <Button
                small
                disabled={!online}
                busyTitle="Printing…"
                title="Print"
                onPress={() =>
                  client.print(o, () => client.extra(o, kind, row.id, path + '?print=1'))
                }
              />
            </View>
          </View>
        );
      })}
      {!!preview && <Preview uri={preview} close={() => show('')} />}
    </>
  );
}
export function Centre({ initial, close }: { initial: string; close: () => void }) {
  const { client, o, access, online, refresh } = useWork();
  const allowed = kinds(access);
  const policy = useFeed('/staff/mobile/printing/' + o.id, 30000);
  const styles: { kind: string; paper: string; copies: number }[] = policy.data?.documents ?? [];
  const available = styles
    .map((v) => v.kind)
    .filter((k) =>
      ['room', 'dispatch', 'receive', 'transfer', 'count', 'waste'].includes(k),
    ) as Extra[];
  const [kind, pick] = useState<Kind>(allowed[0] ?? 'sales');
  const [paper, size] = useState('default'),
    [ref, enter] = useState(initial),
    [preview, show] = useState(''),
    [copy, mark] = useState(false),
    [tab, select] = useState(allowed.length ? 'Document' : 'Slips');
  const [busy, wait] = useState(false);
  const [historyLimit, expandHistory] = useState(50);
  const [lookup, find] = useState(''),
    [queue, filter] = useState('all');
  const fixed = forcedA4(kind);
  const preset = styles.find((r) => r.kind === kind);
  const output = async (mode: Output) => {
    wait(true);
    const opts = { paper: paper === 'default' ? '' : paper, forceCopy: copy };
    try {
      if (mode === 'preview') {
        const uri = await client.issue(o, ref.trim(), kind, mode, opts);
        if (uri) show(uri);
      } else if (mode === 'save') {
        const file = await client.issue(o, ref.trim(), kind, mode, opts);
        if (file) Alert.alert('Saved to Downloads', file);
      } else if (mode === 'share') await client.issue(o, ref.trim(), kind, mode, opts);
      else await client.print(o, () => client.issue(o, ref.trim(), kind, mode, opts));
    } finally {
      wait(false);
    }
  };
  const disabled = !online || !ref.trim() || busy;
  const zone = client.hotelZone(o);
  const history = client
    .history(o)
    .filter((j) =>
      [j.kind, j.ref, j.route, j.reason, j.state]
        .join(' ')
        .toLowerCase()
        .includes(lookup.trim().toLowerCase()),
    )
    .filter(
      (j) =>
        queue === 'all' ||
        (queue === 'review'
          ? !!client.read(o, 'review-print:' + j.id)
          : /failed|cancelled|mismatch/i.test(j.state)),
    )
    .filter((j) => allowed.includes(j.kind as Kind) || styles.some((d) => d.kind === j.kind));
  return (
    <Sheet
      title="Print centre"
      close={() => {
        if (!busy) close();
      }}
    >
      <Text style={s.cap}>{outletName(o)}</Text>
      <View style={s.row}>
        {[
          ...(allowed.length ? ['Document'] : []),
          ...(available.length || !allowed.length ? ['Slips'] : []),
          'History',
          'Printers',
          'Policy',
        ].map((t) => (
          <Button
            small
            key={t}
            title={t}
            disabled={busy}
            light={tab !== t}
            onPress={() => select(t)}
          />
        ))}
      </View>
      {tab === 'Slips' ? (
        <>
          {policy.status}
          <Records available={available} />
        </>
      ) : tab === 'Policy' ? (
        <>
          {policy.status}
          {policy.data && (
            <>
              <Text style={s.h}>
                QR Admin · {policy.data.paper} · {policy.data.margin} mm margin
              </Text>
              <Text style={s.text}>
                Automatic ·{' '}
                {Object.entries(policy.data.automatic)
                  .map(([k, v]) => pretty(k) + ' ' + (v ? 'on' : 'off'))
                  .join(' · ')}
              </Text>
              <Text style={s.small}>
                Automatic receipts also require this device’s receipt switch. Kitchen and bar queues
                run on the server.
              </Text>
              {styles.map((d) => (
                <View key={d.kind} style={s.card}>
                  <Text style={s.text}>
                    {documents[d.kind as Kind] ?? additional[d.kind as Extra]}
                  </Text>
                  <Text style={s.small}>
                    {d.paper} · {d.copies} {d.copies === 1 ? 'copy' : 'copies'}
                  </Text>
                </View>
              ))}
            </>
          )}
        </>
      ) : tab === 'Document' ? (
        <>
          <Field label="Order number" value={ref} onChangeText={enter} maxLength={100} />
          <Amend reference={ref} />
          {(kind === 'check' || kind === 'auto') && (
            <Text style={s.small}>
              Guest checks print twice on first issue. Reprints produce one marked copy.
            </Text>
          )}
          <Choice
            label="Document"
            items={allowed.map((id) => ({ id, name: documents[id] }))}
            value={kind}
            set={(v) => {
              pick(v as Kind);
              size('default');
            }}
          />
          {preset && (
            <Text style={s.small}>
              Hotel default · {preset.paper} · {preset.copies}{' '}
              {preset.copies === 1 ? 'copy' : 'copies'}
            </Text>
          )}
          {fixed ? (
            <Text style={s.text}>A4 · Share PDF or use system printing</Text>
          ) : (
            <Choice
              label="Paper"
              items={options(['default', '58mm', '76mm', '80mm', ...sheets])}
              value={paper}
              set={size}
            />
          )}
          <Button
            small
            light={!copy}
            title={copy ? 'Marked reprint selected' : 'Mark as reprint'}
            onPress={() => mark(!copy)}
          />
          <Text style={s.small}>
            {online
              ? 'Repeated print jobs require a reason. Check the paper before sending a second copy.'
              : 'Reconnect to generate documents. Open a saved bill from the cashier workspace.'}
          </Text>
          <View style={s.row}>
            {printer?.preview && (
              <Button
                flex
                small
                light
                title="Preview"
                disabled={disabled}
                onPress={() => output('preview')}
              />
            )}
            <Button
              flex
              small
              light
              title="Share PDF"
              disabled={disabled}
              onPress={() => output('share')}
            />
            {Platform.OS === 'android' && Number(Platform.Version) >= 29 && (
              <Button
                small
                light
                title="Save PDF"
                disabled={disabled}
                onPress={() =>
                  Alert.alert(
                    'Save PDF',
                    'The file will remain in Downloads after sign-out. Only save on an approved device.',
                    [
                      { text: 'Cancel' },
                      {
                        text: 'Save PDF',
                        onPress: () =>
                          void output('save').catch((e) => Alert.alert('Save PDF', e.message)),
                      },
                    ],
                  )
                }
              />
            )}
          </View>
          <Button
            busyTitle="Printing…"
            title={fixed || sheets.includes(paper) ? 'System print' : 'Print document'}
            disabled={disabled}
            onPress={() => output('print')}
          />
          {!fixed && !sheets.includes(paper) && (
            <Button
              small
              light
              busyTitle="Printing…"
              title="Use system print dialog"
              disabled={disabled}
              onPress={() => output('system')}
            />
          )}
        </>
      ) : tab === 'History' ? (
        <>
          <Text style={s.small}>
            Up to 500 recent jobs at this outlet. Repeat protection continues beyond this list.
            Check the paper to confirm delivery.
          </Text>
          <Field label="Find a print job" value={lookup} onChangeText={find} />
          <Tabs
            items={{ all: 'All jobs', review: 'Check output', failed: 'Interrupted' }}
            value={queue}
            set={filter}
          />
          <Text style={s.small}>
            {client.records(o, 'receipt-queue:').length} queued ·{' '}
            {client.records(o, 'review-print:').length} to review in Sync centre
          </Text>
          {client
            .records(o, 'local-print:')
            .reverse()
            .filter(
              ({ value: v }) =>
                (!lookup ||
                  [v.ref, v.route, v.result]
                    .join(' ')
                    .toLowerCase()
                    .includes(lookup.toLowerCase())) &&
                (queue === 'all' || (!v.checkedAt && /Check paper|unconfirmed/i.test(v.result))),
            )
            .slice(0, 40)
            .map(({ value: v, ref }) => (
              <View style={s.card} key={ref}>
                <Text style={s.h}>
                  {v.route} · {v.width ? v.width + ' mm' : 'System'} · {v.result}
                </Text>
                <Text style={s.small}>
                  {v.ref} · {new Date(v.at).toLocaleString()} · ×{v.attempt}
                </Text>
                {v.checkedAt ? (
                  <Text style={s.small}>Checked · {new Date(v.checkedAt).toLocaleString()}</Text>
                ) : (
                  /Check paper|unconfirmed/i.test(v.result) && (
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
                                client.confirmPaper(o, ref, v);
                                refresh();
                              },
                            },
                          ],
                        )
                      }
                    />
                  )
                )}
              </View>
            ))}
          {client.records(o, 'split-output:').map(({ ref, value }) => (
            <View key={ref} style={s.card}>
              <Text style={s.h}>Check paper · {value.number}</Text>
              <Text style={s.small}>
                {value.route} · {new Date(value.at).toLocaleString()} · Output unconfirmed. Check
                the station before requesting a copy in Split orders.
              </Text>
              <Button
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
          {online && <Register key={o.id} />}
          {!!client.read(o, 'print-results')?.length && (
            <Button
              small
              disabled={!online}
              title="Sync print status"
              onPress={() => client.flushResults(o)}
            />
          )}
          {!history.length && <Text style={s.text}>No recent print jobs.</Text>}
          {history.length > historyLimit && (
            <Button
              light
              small
              title="Show 50 more jobs"
              onPress={() => expandHistory(historyLimit + 50)}
            />
          )}
          {history.slice(0, historyLimit).map((j) => (
            <View key={j.id} style={s.card}>
              <Text style={s.text}>
                {documents[j.kind as Kind] ?? additional[j.kind as Extra]} · {j.ref}
              </Text>
              <Text style={s.small}>
                {new Date(j.at).toLocaleString(formats(), { timeZone: zone || undefined })} ·{' '}
                {zone || 'Device time'} · {j.route}
              </Text>
              <Text style={s.text}>
                {j.resolution} {j.elapsedMs != null ? ' · ' + j.elapsedMs + ' ms' : ''}
                {j.state}
                {j.copies === 2 && j.kind === 'check' ? ' · 2 × guest check' : ''}
                {j.reason ? ' · ' + j.reason : ''}
              </Text>
              {allowed.includes(j.kind as Kind) ? (
                <Button
                  small
                  light
                  title="Prepare marked copy"
                  onPress={() => {
                    pick(j.kind as Kind);
                    enter(j.ref);
                    mark(true);
                    size('default');
                    select('Document');
                  }}
                />
              ) : (
                <Text style={s.small}>Reopen the original record to print a marked copy.</Text>
              )}
            </View>
          ))}
        </>
      ) : (
        <Diagnostics policy={policy.data} />
      )}
      {!!preview && <Preview uri={preview} close={() => show('')} />}
    </Sheet>
  );
}
type Site = {
  id: string;
  today: string;
  finance: boolean;
  hotel: boolean;
  shift: boolean;
  zone: string;
  archive: { id: string; kind: string; createdAt: string }[];
};
export function FinalShift({ id, variance }: { id: string; variance: string }) {
  const { client, o } = useWork();
  const { data, status } = useFeed('/staff/pos-summary/options');
  const site: Site | undefined = data?.find((v: Site) => v.id === o.id);
  const [view, set] = useState(false);
  const finish = () => client.close();
  if (view && site) return <Summary site={site} final={id} close={finish} />;
  return (
    <Sheet title="Till closed" close={finish}>
      <Text style={s.h}>Variance {variance}</Text>
      {status}
      <Text style={s.text}>
        Review the final shift report before signing out. You can reopen it from Daily summary.
      </Text>
      {site &&
        (site.archive.some((r) => r.id === id) ? (
          <Button title="Final shift report" onPress={() => set(true)} />
        ) : (
          <Text style={s.small}>
            Final report unavailable. Check closed shifts in Daily summary.
          </Text>
        ))}
      <Button light title="Sign out" onPress={finish} />
    </Sheet>
  );
}
function Summary({ site, close, final }: { site: Site; close: () => void; final?: string }) {
  const { client, o, online } = useWork();
  const [mode, choose] = useState(final ? 'archive' : 'mine'),
    [start, from] = useState(site.today),
    [end, to] = useState(site.today),
    [id, pick] = useState(final ?? site.archive[0]?.id ?? '');
  const [report, set] = useState<Report>(),
    [busy, wait] = useState(false),
    [preview, show] = useState('');
  const [detail, details] = useState<ReportType>('full');
  const dated = !['shift', 'archive'].includes(mode);
  const modes = [
    { id: 'mine', name: 'My activity' },
    ...(!client.profile?.outletId ? [{ id: 'mine_all', name: 'All my outlets' }] : []),
    ...(site.shift ? [{ id: 'shift', name: 'Current till shift' }] : []),
    ...(site.finance ? [{ id: 'outlet', name: 'Outlet' }] : []),
    ...(site.hotel ? [{ id: 'hotel', name: 'Whole property' }] : []),
    ...(site.archive.length ? [{ id: 'archive', name: 'Closed shifts and days' }] : []),
  ];
  const loadSummary = async (issue?: string) => {
    if (
      dated &&
      (!dateRange(start, end) ||
        end > site.today ||
        Date.parse(end) - Date.parse(start) > 30 * 86400000)
    )
      throw Error('Choose up to 31 days, ending today or earlier.');
    wait(true);
    try {
      const r = await client.api(
        '/staff/pos-summary?print=1' +
          (issue ? '&issue=' + issue + '&variant=' + (issue === 'xlsx' ? 'full' : detail) : '') +
          '&site=' +
          o.id +
          '&mode=' +
          mode +
          (dated
            ? '&start=' + start + '&end=' + end
            : mode === 'archive'
              ? '&id=' + encodeURIComponent(id)
              : ''),
      );
      if (!issue) set(r);
      return r;
    } finally {
      wait(false);
    }
  };
  const generate = () => {
    details('full');
    return loadSummary();
  };
  const exportFile = async (r: Report, format: 'pdf' | 'xlsx' | 'print' | 'preview') => {
    if (format !== 'preview') r = await loadSummary(format);
    const uri =
      format === 'xlsx'
        ? dataUrl(await sheet(r), 'xlsx')
        : dataUrl(
            await documentPdf(
              r,
              detail,
              format === 'print' || format === 'preview' ? r.paper : 'a4',
            ),
          );
    if (client.closed || Date.now() >= client.deadline) throw Error('Sign in again');
    if (format === 'preview') show(uri);
    else if (format === 'print')
      await client.print(o, () =>
        client.extra(
          o,
          'summary',
          mode === 'archive' ? id : mode + '-' + start + '-' + end,
          uri,
          sheets.includes(r.paper),
          r.zone,
          r.marked,
        ),
      );
    else await client.output(uri, true, format);
  };
  return (
    <Sheet title={final ? 'Final shift · Close to sign out' : 'Daily summary'} close={close}>
      <Text style={s.cap}>
        {outletName(o)} · {site.zone}
      </Text>
      {!report ? (
        busy ? (
          <Text style={s.text}>Preparing report…</Text>
        ) : (
          <>
            {!final && <Choice label="Scope" items={modes} value={mode} set={choose} />}
            {dated && (
              <>
                <Field label="From · YYYY-MM-DD" value={start} onChangeText={from} />
                <Field label="Through · YYYY-MM-DD" value={end} onChangeText={to} />
              </>
            )}
            {!final && mode === 'archive' && (
              <Choice
                label="Final report"
                items={site.archive.map((a) => ({
                  id: a.id,
                  name:
                    pretty(a.kind) +
                    ' · ' +
                    new Date(a.createdAt).toLocaleString(formats(), { timeZone: site.zone }),
                }))}
                value={id}
                set={pick}
              />
            )}
            <Button disabled={!online} title="View summary" onPress={generate} />
          </>
        )
      ) : (
        <>
          <Text style={s.h}>{heading(report)}</Text>
          <Text style={s.small}>
            {report.property} · {report.outlet} · {report.operator}
          </Text>
          <Text style={s.text}>{period(report)}</Text>
          <Choice
            label="Report contents"
            value={detail}
            set={(v) => details(v as ReportType)}
            items={Object.entries(reportTypes)
              .filter(([k]) => k !== 'pending' || !report.bills?.some((b) => b.due === undefined))
              .map(([id, name]) => ({ id, name }))}
          />
          <View style={s.row}>
            <Button small light title="Change period" onPress={() => set(undefined)} />
            {printer?.preview && (
              <Button small light title="Preview" onPress={() => exportFile(report, 'preview')} />
            )}
            <Button small light title="PDF" onPress={() => exportFile(report, 'pdf')} />
            <Button small light title="Excel" onPress={() => exportFile(report, 'xlsx')} />
            <Button
              small
              busyTitle="Printing…"
              title={'Print · ' + report.paper}
              onPress={() => exportFile(report, 'print')}
            />
          </View>
          <Text style={s.cap}>
            {report.totals.orders} orders · {report.totals.cancelled} cancelled or void
          </Text>
          {fields(report).map(([k, v]) => (
            <View key={k} style={s.row}>
              <Text style={[s.small, s.fill]}>{k}</Text>
              <Text style={s.text}>{money(v, report.currency)}</Text>
            </View>
          ))}
          <Text style={s.h}>Items sold</Text>
          {report.items.map((row, i) => (
            <View key={i} style={s.row}>
              <Text style={[s.text, s.fill]}>
                {row.qty} × {row.name}
              </Text>
              <Text style={s.text}>{money(row.amount, report.currency)}</Text>
            </View>
          ))}
          <Text style={s.small}>
            PDF and Excel include the order and payment breakdown. Room postings are excluded from
            collections.
          </Text>
        </>
      )}
      {!!preview && <Preview uri={preview} close={() => show('')} />}
    </Sheet>
  );
}

export function Tools({ initial = '', compact = false }: { initial?: string; compact?: boolean }) {
  const { o, client, access, online } = useWork();
  const [open, set] = useState(''),
    [site, load] = useState<Site>();
  const canReport =
    access.pages.some((p) => p.to === '/assisted-orders') || access.has('accountant');
  return (
    <View style={s.row}>
      {(!!kinds(access).length || access.has('runner')) && (
        <Button
          flex
          small
          light
          icon={<Printer size={16} color={green} />}
          title="Print centre"
          onPress={() => set('print')}
        />
      )}
      {canReport && (
        <Button
          flex
          small
          light
          icon={<ChartColumn size={16} color={green} />}
          disabled={!online}
          title="Daily summary"
          onPress={async () => {
            const options: Site[] = await client.api('/staff/pos-summary/options');
            const current = options.find((v) => v.id === o.id);
            if (!current) throw Error('No report access for this outlet.');
            load(current);
            set('report');
          }}
        />
      )}
      {!compact && (
        <Button
          small
          flex
          light
          title="Staff guide"
          icon={<BookOpen color={green} size={16} />}
          onPress={() => set('guide')}
        />
      )}
      {open === 'print' && <Centre initial={initial} close={() => set('')} />}
      {open === 'report' && site?.id === o.id && <Summary site={site} close={() => set('')} />}
      {open === 'guide' && <Guide close={() => set('')} />}
    </View>
  );
}

function Register() {
  const { o } = useWork();
  const [open, toggle] = useState(false),
    [input, edit] = useState(''),
    [query, search] = useState(''),
    [page, move] = useState(0);
  const { data, status } = useFeed(
    open
      ? '/staff/mobile/printing/' +
          o.id +
          '/register?q=' +
          encodeURIComponent(query) +
          '&page=' +
          page
      : '',
    30000,
  );
  return (
    <View style={s.card}>
      <Button
        light
        small
        title={open ? 'Hide outlet register' : 'Outlet print register'}
        onPress={() => toggle(!open)}
      />
      {open && (
        <>
          <Text style={s.small}>
            {data?.all ? 'All authorized operators' : 'Your activity'} · {outletName(o)}. A
            reservation records an attempt. Check the paper before issuing a copy.
          </Text>
          <Field
            label="Order number or ID"
            maxLength={100}
            value={input}
            onChangeText={edit}
            onSubmitEditing={() => {
              move(0);
              search(input.trim());
            }}
          />
          <View style={s.row}>
            <Button
              small
              title="Search register"
              onPress={() => {
                move(0);
                search(input.trim());
              }}
            />
            <Button
              small
              light
              title="Clear"
              onPress={() => {
                move(0);
                search('');
                edit('');
              }}
            />
          </View>
          {status}
          {data?.rows?.length === 0 && <Text style={s.small}>No matching entries</Text>}
          {data?.rows?.map((row: any) => (
            <View key={row.id}>
              <Text style={s.text}>
                {row.ref} · {pretty(row.kind)} · {pretty(row.action)}
              </Text>
              <Text style={s.small}>
                {[
                  new Date(row.at).toLocaleString(formats()),
                  row.operator,
                  row.source,
                  row.route,
                  row.reason,
                  row.outcome,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
          ))}
          <View style={s.row}>
            <Button light small title="Previous" disabled={!page} onPress={() => move(page - 1)} />
            <Text style={s.small}>{page + 1}</Text>
            <Button
              small
              title="Next"
              disabled={!data?.more || page >= 500}
              onPress={() => move(page + 1)}
            />
          </View>
        </>
      )}
    </View>
  );
}
