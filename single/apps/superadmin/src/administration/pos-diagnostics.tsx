import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, ShieldCheck } from 'lucide-react';
import { ownerApi } from '../api.js';
import { accessDate } from './access-ui.js';

const repair = 'HotelQR-POS-RC35-Updater-Repair-x64.exe';
const checksum = 'c7e53103f14b5c4d5c70df32c1ac520768a622b18e1eeb3d9849a1e48bfc1587';
export function RepairDownload() {
  return (
    <section className="sw-repair" aria-label="Signed updater repair utility">
      <div className="sw-repair-info">
        <h3>
          <ShieldCheck size={19} aria-hidden="true" /> Windows updater repair
        </h3>
        <p>
          RC35 includes <strong>POS terminal → Repair updater</strong>. If POS cannot open, choose
          <strong> HotelQR Updater Repair</strong> from Windows Start. The separate download works
          with RC26–RC35 Standard and Legacy.
        </p>
      </div>
      <div className="sw-file">
        <a
          className="sw-installer"
          href={'https://updates.ternopildew.com/downloads/' + checksum + '/' + repair}
          download={repair}
          referrerPolicy="no-referrer"
        >
          <Download size={17} aria-hidden="true" />
          Download signed repair utility
        </a>
        <span className="sw-filename">{repair}</span>
      </div>
      <details>
        <summary>Repair instructions and SHA-256 checksums</summary>
        <p>
          Finish transactions, sync pending work and check print jobs. For the built-in tool, start
          from Home or an empty order. For the download, close POS in all Windows sessions and
          verify the file first. Confirm the hotel CA with IT. A Windows administrator must approve
          repair. It restores the service and hotel certificates without changing the POS version or
          terminal approval.
        </p>
        <p>File SHA-256</p>
        <code>{checksum}</code>
        <p>Hotel software CA SHA-256</p>
        <code>d2e9fb3aa5099c1fec02c9bf56baca838b744b343091354fc31e2e6fe68b63bf</code>
        <p>
          Run diagnostics in Software Updates and review the results before retrying. Older PCs need
          this one-time repair for failure reporting because automatic updates keep the existing
          service.
        </p>
      </details>
    </section>
  );
}

type Step = { utc: number; stage: string; code: string; value: number; file: string | null };
type Entry = {
  receivedAt: string;
  report: { id: string; version: string; outcome: string; events: Step[] };
};
type Logs = { reports: Entry[]; pending: string | null };
const stages: Record<string, string> = {
  check: 'Server check',
  target: 'Update file',
  recovery: 'Recovery file',
  restore: 'Recovery',
  rollback: 'Rollback',
  manifest: 'Release signature',
  install: 'Installation',
  readiness: 'Safety checks',
  diagnostics: 'Diagnostics',
};
const messages: Record<string, string> = {
  start: 'Started',
  hash: 'SHA-256 verified',
  noCache: 'No cached packages',
  verified: 'Publisher and timestamp verified',
  missingTimestamp: 'Missing timestamp',
  unexpectedSigner: 'Unexpected signing certificate',
  complete: 'Completed',
  download: 'Downloading from update server',
  fallback: 'Trying staff portal',
  tls: 'TLS connection failed',
  integrity: 'Integrity check failed',
  network: 'Network error',
  storage: 'Storage error',
  publisher: 'Publisher check failed',
  service: 'Update service error',
  timeout: 'Timed out',
};
export function describe({ code, value }: Step) {
  switch (code) {
    case 'root':
      return 'Hotel root CA ' + (value ? 'present' : 'missing');
    case 'publisherStore':
      return 'Trusted publisher ' + (value ? 'present' : 'missing');
    case 'signature':
      return (
        'Windows signature · ' +
        ([
          'Valid',
          'Unknown error',
          'Unsigned',
          'Hash mismatch',
          'Not trusted',
          'Unsupported format',
          'Incompatible',
        ][value] ?? value)
      );
    case 'chain':
      return (
        'Certificate chain · ' +
        ((
          {
            1: 'Expired or not yet valid',
            4: 'Revoked',
            8: 'Invalid signature',
            32: 'Untrusted root',
            64: 'Revocation status unknown',
            65536: 'Incomplete chain',
            16777216: 'Revocation server offline',
          } as Record<number, string>
        )[value] ?? 'Windows flag ' + value)
      );
    case 'web':
      return (
        'Connection · ' +
        ((
          {
            1: 'DNS failure',
            2: 'Cannot connect',
            7: 'HTTP error',
            9: 'Trust failure',
            10: 'TLS failure',
            14: 'Timed out',
          } as Record<number, string>
        )[value] ?? 'Windows status ' + value)
      );
    case 'http':
      return 'HTTP ' + value;
    case 'installerExit':
      return 'Installer exit code ' + value;
    case 'powershell':
      return 'PowerShell exit code ' + value;
    default:
      return (
        (messages[code] ?? code) + (value ? ' · 0x' + (value >>> 0).toString(16).toUpperCase() : '')
      );
  }
}
export function guidance(events: Step[]) {
  const has = (code: string, value?: number) =>
    events.some((e) => e.code === code && (value === undefined || e.value === value));
  if (
    has('unexpectedSigner') ||
    has('missingTimestamp') ||
    has('signature', 3) ||
    has('integrity') ||
    has('chain', 4)
  )
    return 'Stop and have IT verify the release and its signature before retrying.';
  if (has('http', 403) || has('http', 401))
    return 'Check terminal approval in POS Terminals. Confirm the computer is registered to this hotel.';
  if (has('chain', 1)) return 'Check the PC clock and certificate validity dates with IT.';
  if (has('root', 0) || has('chain', 32) || has('chain', 65536))
    return 'Ask IT to verify the certificate chain. Use the signed repair on a managed PC if hotel certificates are missing.';
  if (has('web', 1)) return 'Check DNS for the staff portal and update server on this PC.';
  if (has('network') || has('tls') || has('timeout'))
    return 'Check the network, system clock and access to the staff portal and update server.';
  if (has('storage')) return 'Check disk space and service access to Program Files.';
  if (has('publisher') || has('powershell') || has('publisherStore', 0))
    return 'Verify the Windows certificate stores and PowerShell policy with hotel IT before retrying.';
  if (has('service') || (has('installerExit') && !has('installerExit', 0)))
    return 'Check the installer exit code and recovery result with IT before retrying.';
  if (has('noCache'))
    return 'No local installer was available to test. The certificate check alone does not verify a release.';
  return '';
}
function download(entry: Entry) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(entry, null, 2)], { type: 'application/json' }),
  );
  link.download = 'POS-update-' + entry.report.id + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function TerminalLog({
  path,
  name,
  close,
  request,
  busy,
  status,
  problem,
}: {
  path: string;
  name: string;
  close: () => void;
  request: () => Promise<boolean>;
  busy: boolean;
  status: string;
  problem?: string;
}) {
  const section = useRef<HTMLElement>(null);
  const [selected, choose] = useState('');
  const query = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<Logs>(path),
    refetchInterval: 5000,
  });
  useEffect(() => {
    section.current?.focus();
  }, []);
  const logs = query.data?.reports ?? [];
  const entry = logs.find((l) => l.report.id === selected) ?? logs[0];
  const advice = entry && guidance(entry.report.events);
  return (
    <section
      className="sw-box sw-diagnostics"
      tabIndex={-1}
      ref={section}
      aria-label="Terminal diagnostics"
    >
      <div className="sw-line">
        <div>
          <small>TERMINAL DIAGNOSTICS</small>
          <h2>{name}</h2>
        </div>
        <button onClick={close}>Close diagnostics</button>
      </div>
      <div className="sw-line">
        <strong>{status}</strong>
        <button
          disabled={busy || !!query.data?.pending}
          onClick={async () => {
            if (await request()) {
              choose('');
              await query.refetch();
            }
          }}
        >
          Run diagnostics
        </button>
      </div>
      {problem && <p>{problem}</p>}
      {query.data?.pending && (
        <p role="status">
          Requested {accessDate(query.data.pending)}. The updater checks certificates and cached
          files at its next poll. Requests expire after 24 hours.
        </p>
      )}
      {query.isError ? (
        <p role="alert">
          Unable to load diagnostics. <button onClick={() => query.refetch()}>Retry</button>
        </p>
      ) : query.isPending ? (
        <p role="status">Loading diagnostics…</p>
      ) : !entry ? (
        <p>
          No reports received yet. Reporting requires the RC33 update service or later. Older
          failures have only a summary.
        </p>
      ) : (
        <>
          <div className="sw-line">
            <label>
              Report received{' '}
              <select
                aria-label="Report received"
                value={entry.report.id}
                onChange={(e) => choose(e.target.value)}
              >
                {logs.map(({ report: r, receivedAt }) => (
                  <option key={r.id} value={r.id}>
                    {accessDate(receivedAt)} · {r.outcome.replace('_', ' ')} · {r.version}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={() => download(entry)}>
              <Download size={15} /> Download log
            </button>
          </div>
          {advice && (
            <div className="sw-advice">
              <strong>Recommended action</strong>
              <p>{advice}</p>
            </div>
          )}
          <div className="sw-table">
            <table>
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>Stage</th>
                  <th>Result</th>
                  <th>File SHA-256</th>
                </tr>
              </thead>
              <tbody>
                {entry.report.events.map((event, i) => (
                  <tr key={i}>
                    <td>{new Date(event.utc * 1000).toISOString().slice(11, 19)}</td>
                    <td>{stages[event.stage]}</td>
                    <td>{describe(event)}</td>
                    <td title={event.file ?? undefined}>{event.file?.slice(0, 12) ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <small>
        Last 100 reports · 30-day retention · Refreshes every 5 seconds. Offline PCs send queued
        reports when they reconnect.
      </small>
      <RepairDownload />
    </section>
  );
}
