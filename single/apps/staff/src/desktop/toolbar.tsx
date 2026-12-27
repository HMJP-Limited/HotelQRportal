import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Ellipsis, LockKeyhole, MonitorCog, Maximize2, Scan, Wrench } from 'lucide-react';

import { pos, deskSetting, receiptPrinter, usesXp80 } from './bridge.js';
import { mobileWorkspaces } from '../lib/mobile.js';
import { type StaffIdentity } from '../lib/auth.js';

import { api, ApiError } from '../lib/api.js';
import './toolbar.css';

export function DesktopActions({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return (
    <div
      ref={root}
      className="pos-header-more"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape' && root.current?.contains(event.target as Node)) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="staff-shell-icon"
        aria-label="More header actions"
        aria-expanded={open}
        aria-controls={id}
        title="More header actions"
        onClick={() => setOpen(!open)}
      >
        <Ellipsis aria-hidden />
      </button>
      <div
        id={id}
        className="pos-header-more__panel"
        aria-label="More header actions"
        hidden={!open}
        onClickCapture={(event) => {
          if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target))
            return;
          const action = event.target.closest('button:not(:disabled), a[href]');
          if (action?.matches('button') && action.closest('.rpt-inbox--inline')) return;
          if (action) {
            trigger.current?.focus();
            setOpen(false);
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function LockTerminal() {
  return (
    <button
      type="button"
      className="staff-shell-icon"
      aria-label="Lock terminal"
      title="Lock terminal or switch operator (F12)"
      onClick={() => void pos!.lock()}
    >
      <LockKeyhole aria-hidden />
    </button>
  );
}

export function TerminalSettings({ user }: { user: StaffIdentity }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [printers, set] = useState<string[]>([]),
    [message, tell] = useState('');
  const [history, setHistory] = useState<Awaited<ReturnType<NonNullable<typeof pos>['jobs']>>>([]);
  const [display, setDisplay] = useState('');
  useEffect(() => {
    const update = () => setDisplay(innerWidth + ' × ' + innerHeight);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const links = mobileWorkspaces(user);
  const config = {
    name: deskSetting('name'),
    printer: receiptPrinter(),
    start: deskSetting('start'),
  };
  useEffect(() => {
    if (!pos || pos.practice) return;
    const terminal = pos;
    let active = true;
    const report = async () => {
      try {
        const jobs = await terminal.jobs(user.id);
        if (!active) return;
        await api('/api/v1/staff/mobile/terminal', {
          method: 'POST',
          body: JSON.stringify({
            version: terminal.version,
            pendingPrints: jobs.filter((job) => job.state === 'check output').length,
          }),
          signal: AbortSignal.timeout(10000),
        });
      } catch (error) {
        // Connectivity loss should preserve the operator's draft. Explicit revocation locks the till.
        if (active && error instanceof ApiError && [401, 403].includes(error.status))
          void terminal.lock();
      }
    };
    void report();
    const timer = window.setInterval(report, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user.id]);
  return (
    <>
      <button
        type="button"
        className="staff-shell-icon"
        aria-label="POS terminal"
        title="POS terminal"
        onClick={() => {
          ref.current?.showModal();
          void pos!
            .jobs(user.id)
            .then(setHistory)
            .catch(() => tell('Print history unavailable.'));
          void pos!
            .printers()
            .then(set)
            .catch(() => tell('Unable to list printers.'));
        }}
      >
        <MonitorCog aria-hidden />
        <span>POS terminal</span>
      </button>
      {createPortal(
        <dialog ref={ref} className="terminal-settings" aria-label="POS terminal">
          <form method="dialog">
            <h2>POS terminal</h2>
            <small>LadyLynx POS v{pos!.version} · Shared computer · Managed by QR Admin</small>
            <div className="terminal-columns">
              <section>
                <h3>Software updates</h3>
                {!pos!.practice && <DesktopUpdates />}
                <h3>Display</h3>
                <button type="button" onClick={() => void pos!.fullscreen()}>
                  <Maximize2 size={17} /> Toggle full screen · F11
                </button>
                <button type="button" onClick={() => void pos!.kiosk()}>
                  <Scan size={17} />
                  Toggle kiosk mode
                </button>
                <small>F11 exits kiosk mode. Windows access policies are managed separately.</small>
              </section>
              <section>
                <h3>Device &amp; printing</h3>
                <dl>
                  <dt>Terminal</dt>
                  <dd>{config.name}</dd>
                  <dt>Automatic layout · usable area</dt>
                  <dd>{display}</dd>
                  <dt>Start workspace</dt>
                  <dd>{links.find((l) => l.to === config.start)?.title || 'Automatic by role'}</dd>
                  <dt>Cash orders during interruptions</dt>
                  <dd>
                    {sessionStorage.getItem('pos.cash') === 'true'
                      ? 'Queue only if cash is enabled at checkout'
                      : 'Drafts only'}
                  </dd>
                  <dt>Receipt printer</dt>
                  <dd>
                    {config.printer} ·{' '}
                    {printers.some((name) => name.toLowerCase() === config.printer.toLowerCase())
                      ? 'Installed'
                      : 'Check Windows queue'}
                  </dd>
                </dl>
                <details>
                  <summary>Installed printers ({printers.length})</summary>
                  {printers.map((printer) => (
                    <p key={printer}>{printer}</p>
                  ))}
                  <small>Copy the exact printer name to QR Admin → POS Terminals.</small>
                </details>
                <small>
                  {usesXp80()
                    ? 'Bills print directly. Confirmed payments print automatically when enabled in QR Admin. Paper size and design come from QR Admin.'
                    : /^Microsoft Print to PDF/i.test(config.printer)
                      ? 'Choose where to save the receipt PDF.'
                      : 'Use Print to send the receipt to your selected printer.'}{' '}
                  Kitchen and cash drawer routes use outlet equipment settings.
                </small>
                <details>
                  <summary>My recent print jobs ({history.length})</summary>
                  {history.map((job) => (
                    <p key={job.at}>
                      {job.ref} · {new Date(job.at).toLocaleString()} · {job.state} {job.printer}{' '}
                      {job.reason}
                      {job.state === 'check output' && (
                        <button
                          type="button"
                          onClick={() => {
                            void pos!
                              .checkPrint(user.id, job.at)
                              .then(setHistory)
                              .catch(() =>
                                tell(
                                  'Cannot update this job. Wait for printing to finish and try again.',
                                ),
                              );
                          }}
                        >
                          Mark output checked
                        </button>
                      )}
                    </p>
                  ))}
                  <small>
                    Check the paper first. If missing, open the original document and choose Paper
                    or printer fault to issue a marked copy. Reviews are kept through updates.
                  </small>
                </details>
                {message && <p role="status">{message}</p>}
              </section>
            </div>
            <button>Done</button>
          </form>
        </dialog>,
        document.body,
      )}
    </>
  );
}

type Release = {
  state: string;
  target?: string;
  candidate?: string;
  requested?: boolean;
  phase?: string;
  percent?: number;
  notes?: string;
  rollback?: boolean;
  window?: string;
};
const progress: Record<string, string> = {
  current: 'This terminal is up to date.',
  approval: 'The hotel owner must approve this update in QR Admin → Software Updates.',
  paused: 'Updates are paused in QR Admin.',
  sync: 'Waiting for the Windows service to report this installation.',
  failed: 'Windows could not prepare the update. Ask the owner to retry in QR Admin.',
  recovered: 'Windows restored the previous version. Ask the owner to retry in QR Admin.',
  installing: 'Installation in progress.',
  unavailable: 'This release or its recovery package needs review in QR Admin.',
  shift: 'Close open till shifts before installing.',
  printing: 'Wait for active printing to finish. Saved reviews can wait.',
};
function DesktopUpdates() {
  const [release, setRelease] = useState<Release>();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [watch, setWatch] = useState(false);
  const [started, setStarted] = useState(false);
  const [canStart, setCanStart] = useState(false);
  const endpoint = '/api/v1/staff/pos-updates/';
  async function check(mode: 'check' | 'approval' | 'start' | 'inspect' | 'install') {
    if (busy) return;
    setBusy(true);
    try {
      const next = await api<Release>(endpoint + (mode === 'approval' ? 'request' : 'available'), {
        ...(mode === 'approval'
          ? { method: 'POST', body: JSON.stringify({ version: release?.candidate }) }
          : {}),
        signal: AbortSignal.timeout(10000),
      });
      setRelease(next);
      const same = next.target && next.target === release?.target;
      const install = mode === 'install' && next.state === 'ready' && same;
      const start = mode === 'start' && same;
      const local =
        next.target || next.state === 'sync'
          ? await pos!.update(
              install
                ? 'install'
                : start || (next.state === 'sync' && mode === 'check')
                  ? 'request'
                  : 'inspect',
              next.target || '',
            )
          : '';
      const waiting = local.startsWith('Waiting');
      const running = Boolean(
        waiting && (start || (same && started) || next.phase === 'downloading'),
      );
      setStarted(running);
      setCanStart(Boolean(next.target && waiting && !running));
      setStatus(
        next.requested
          ? 'Request sent. Waiting for the hotel owner to approve in QR Admin.'
          : next.state === 'scheduled'
            ? 'Installation window · ' + next.window
            : progress[next.state] ||
              (waiting && !running
                ? 'Ready to download. You can keep working while Windows verifies the files.'
                : local),
      );
      setWatch(
        Boolean(
          next.requested ||
          next.state === 'sync' ||
          running ||
          (next.target && next.state !== 'ready'),
        ),
      );
    } catch {
      setStatus(
        mode === 'approval'
          ? 'Could not confirm your request. Check for updates again.'
          : 'Could not check for updates. Check your connection and try again.',
      );
      setWatch(false);
      setStarted(false);
      setRelease(undefined);
    } finally {
      setBusy(false);
    }
  }
  async function repair() {
    if (busy || !pos?.repairUpdater) return;
    setBusy(true);
    setWatch(false);
    setRepairing(true);
    setStatus('Checking the installed repair tool…');
    try {
      setStatus(await pos.repairUpdater());
    } catch {
      setStatus(
        'Unable to start repair. Close POS, then open HotelQR Updater Repair from Windows Start.',
      );
    } finally {
      setRepairing(false);
      setBusy(false);
    }
  }
  const inspect = useEffectEvent(() => {
    if (document.querySelector('.terminal-settings[open]')) void check('inspect');
    else setWatch(false);
  });
  useEffect(() => {
    if (!watch || busy) return;
    const timer = setTimeout(() => inspect(), 8000);
    return () => clearTimeout(timer);
  }, [watch, busy]);
  return (
    <div className="pos-release">
      <button type="button" disabled={busy} onClick={() => void check('check')}>
        {busy && !repairing ? 'Checking…' : 'Check for updates'}
      </button>
      {pos?.repairUpdater && (
        <>
          <button
            type="button"
            className="pos-repair"
            disabled={busy}
            onClick={() => void repair()}
          >
            <Wrench size={16} aria-hidden="true" /> Repair updater
          </button>
          <small>
            For update problems only. Requires a Windows administrator and closes POS. No download
            needed.
          </small>
        </>
      )}
      {release?.candidate && <strong>Available · {release.candidate}</strong>}
      {release?.target && (
        <>
          <strong>
            {release.rollback ? 'Rollback' : 'Approved update'} · {release.target}
          </strong>
          <small>{release.notes}</small>
          {release.phase === 'downloading' && release.percent != null && (
            <div role="status">
              <progress max={100} value={release.percent} />{' '}
              {release.percent === 100
                ? 'Checking recovery copy'
                : release.percent + '% downloaded'}
            </div>
          )}
          <small>
            Leave Windows on. When safe, an idle POS will give 60 seconds’ notice and reopen at
            sign-in after updating.
          </small>
        </>
      )}
      <div role="status">
        {status === 'staged' ? 'Verified and ready. Save your work before closing POS.' : status}
      </div>
      {release?.candidate && !release.requested && (
        <button type="button" disabled={busy} onClick={() => void check('approval')}>
          {release.state === 'approval' ? 'Request update' : 'Request retry'}
        </button>
      )}
      {release?.state === 'failed' && (
        <small>IT can check C:\Program Files\HotelQR Updates\update.log for details.</small>
      )}
      {release?.target && canStart && (
        <button type="button" disabled={busy} onClick={() => void check('start')}>
          {release.rollback ? 'Start rollback download' : 'Start update'}
        </button>
      )}
      {started && (
        <small>Windows is preparing the update and the recovery copy. You can keep working.</small>
      )}
      {release?.state === 'ready' && status === 'staged' && (
        <button type="button" disabled={busy} onClick={() => void check('install')}>
          Close POS and install {release.target}
        </button>
      )}
    </div>
  );
}
