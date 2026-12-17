import React, { useState } from 'react';
import { NativeModules, Text, View, Image } from 'react-native';
import { Printer, ChartColumn, BookOpen } from 'lucide-react-native';
import { Button, Field, Choice, Sheet, s, useWork, green, money, pretty } from './ui';
import {
  dataUrl,
  documents,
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
  const [page, set] = useState(0);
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
          <Image
            accessibilityLabel="Document page"
            source={{ uri: data.uri }}
            resizeMode="contain"
            style={{ width: '100%', aspectRatio: data.aspect }}
          />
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

function Diagnostics() {
  const { access } = useWork();
  const [details, set] = useState<Record<string, string>>({});
  if (!printer) return null;
  const allowed = kinds(access);
  const routes: Route[] = [];
  if (allowed.includes('sales')) routes.push('receipt');
  if (allowed.includes('kot')) routes.push('kitchen');
  if (allowed.includes('bot')) routes.push('bar');
  return (
    <>
      {routes.map((route) => (
        <View key={route} style={s.card}>
          <Text style={s.h}>{pretty(route)} printer</Text>
          <Text style={s.small}>
            {details[route] || 'Choose a printer, match the roll size and send a test ticket.'}
          </Text>
          <View style={s.row}>
            <Button
              small
              light
              title="Configure"
              onPress={() => {
                set({});
                printer.settingsFor(route);
              }}
            />
            <Button
              small
              light
              title="Check connection"
              onPress={async () => {
                const result = await printer.printerStatus(route);
                set((prev) => ({ ...prev, [route]: result }));
              }}
            />
          </View>
        </View>
      ))}
    </>
  );
}
function Centre({ initial, close }: { initial: string; close: () => void }) {
  const { client, o, access, online } = useWork();
  const allowed = kinds(access);
  const [kind, pick] = useState<Kind>(allowed[0]!);
  const [paper, size] = useState('default'),
    [ref, enter] = useState(initial),
    [preview, show] = useState(''),
    [copy, mark] = useState(false),
    [tab, select] = useState('Document');
  const [busy, wait] = useState(false);
  const fixed = forcedA4(kind);
  const output = async (mode: Output) => {
    wait(true);
    const opts = { paper: paper === 'default' ? '' : paper, forceCopy: copy };
    try {
      if (mode === 'preview') {
        const uri = await client.issue(o, ref.trim(), kind, mode, opts);
        if (uri) show(uri);
      } else if (mode === 'share') await client.issue(o, ref.trim(), kind, mode, opts);
      else await client.print(o, () => client.issue(o, ref.trim(), kind, mode, opts));
    } finally {
      wait(false);
    }
  };
  const disabled = !online || !ref.trim() || busy;
  const history = client.history(o).filter((j) => allowed.includes(j.kind));
  return (
    <Sheet
      title="Print centre"
      close={() => {
        if (!busy) close();
      }}
    >
      <Text style={s.cap}>{o.nameI18n.en}</Text>
      <View style={s.row}>
        {['Document', 'History', 'Printers'].map((t) => (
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
      {tab === 'Document' ? (
        <>
          <Field label="Order number" value={ref} onChangeText={enter} maxLength={100} />
          <Choice
            label="Document"
            items={allowed.map((id) => ({ id, name: documents[id] }))}
            value={kind}
            set={(v) => {
              pick(v as Kind);
              size('default');
            }}
          />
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
          </View>
          <Button
            title={fixed || sheets.includes(paper) ? 'System print' : 'Print document'}
            disabled={disabled}
            onPress={() => output('print')}
          />
          {!fixed && !sheets.includes(paper) && (
            <Button
              small
              light
              title="Use system print dialog"
              disabled={disabled}
              onPress={() => output('system')}
            />
          )}
        </>
      ) : tab === 'History' ? (
        <>
          <Text style={s.small}>
            Last 50 jobs for your account at this outlet on this device. Check the paper to confirm
            delivery.
          </Text>
          {!history.length && <Text style={s.text}>No recent print jobs.</Text>}
          {history.map((j) => (
            <View key={j.id} style={s.card}>
              <Text style={s.text}>
                {documents[j.kind]} · {j.ref}
              </Text>
              <Text style={s.small}>
                {new Date(j.at).toLocaleString()} · {j.route}
              </Text>
              <Text style={s.text}>
                {j.state}
                {j.reason ? ' · ' + j.reason : ''}
              </Text>
              <Button
                small
                light
                title="Prepare marked copy"
                onPress={() => {
                  pick(j.kind);
                  enter(j.ref);
                  mark(true);
                  size('default');
                  select('Document');
                }}
              />
            </View>
          ))}
        </>
      ) : (
        <Diagnostics />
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
function Summary({ site, close }: { site: Site; close: () => void }) {
  const { client, o, online } = useWork();
  const [mode, choose] = useState('mine'),
    [start, from] = useState(site.today),
    [end, to] = useState(site.today),
    [id, pick] = useState(site.archive[0]?.id ?? '');
  const [report, set] = useState<Report>(),
    [busy, wait] = useState(false),
    [preview, show] = useState('');
  const dated = !['shift', 'archive'].includes(mode);
  const modes = [
    { id: 'mine', name: 'My activity' },
    ...(site.shift ? [{ id: 'shift', name: 'Current till shift' }] : []),
    ...(site.finance ? [{ id: 'outlet', name: 'Outlet' }] : []),
    ...(site.hotel ? [{ id: 'hotel', name: 'Whole property' }] : []),
    ...(site.archive.length ? [{ id: 'archive', name: 'Closed shifts and days' }] : []),
  ];
  const generate = async () => {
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
        '/staff/pos-summary?site=' +
          o.id +
          '&mode=' +
          mode +
          (dated
            ? '&start=' + start + '&end=' + end
            : mode === 'archive'
              ? '&id=' + encodeURIComponent(id)
              : ''),
      );
      set(r);
    } finally {
      wait(false);
    }
  };
  const exportFile = async (r: Report, format: 'pdf' | 'xlsx' | 'print' | 'preview') => {
    const uri =
      format === 'xlsx'
        ? dataUrl(await sheet(r), 'xlsx')
        : dataUrl(await documentPdf(r, format !== 'print', format === 'print' ? r.paper : 'a4'));
    if (client.closed || Date.now() >= client.deadline) throw Error('Sign in again');
    if (format === 'preview') show(uri);
    else if (format === 'print')
      await client.print(o, () =>
        client.output(uri, false, 'pdf', 'receipt', sheets.includes(r.paper)),
      );
    else await client.output(uri, true, format);
  };
  return (
    <Sheet title="Daily summary" close={close}>
      <Text style={s.cap}>
        {o.nameI18n.en} · {site.zone}
      </Text>
      {!report ? (
        busy ? (
          <Text style={s.text}>Preparing report…</Text>
        ) : (
          <>
            <Choice label="Scope" items={modes} value={mode} set={choose} />
            {dated && (
              <>
                <Field label="From · YYYY-MM-DD" value={start} onChangeText={from} />
                <Field label="Through · YYYY-MM-DD" value={end} onChangeText={to} />
              </>
            )}
            {mode === 'archive' && (
              <Choice
                label="Final report"
                items={site.archive.map((a) => ({
                  id: a.id,
                  name:
                    pretty(a.kind) +
                    ' · ' +
                    new Date(a.createdAt).toLocaleString('en-GB', { timeZone: site.zone }),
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
          <View style={s.row}>
            <Button small light title="Change period" onPress={() => set(undefined)} />
            {printer?.preview && (
              <Button small light title="Preview" onPress={() => exportFile(report, 'preview')} />
            )}
            <Button small light title="PDF" onPress={() => exportFile(report, 'pdf')} />
            <Button small light title="Excel" onPress={() => exportFile(report, 'xlsx')} />
            <Button
              small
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
      {!!kinds(access).length && (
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
