import { currentUser } from '../lib/auth.js';
import { shiftSync, shifts, refreshFinance } from './offline-ledger.js';
import { syncCash } from '../lib/order-outbox.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CloudOff, RefreshCw, X, WifiOff, Store } from 'lucide-react';
import { api } from '../lib/api.js';
import type { StaffIdentity } from '../lib/auth.js';
import type { Outlet } from '../features/assisted-orders/page.js';
import { pos, vault } from './bridge.js';
import { usePosConnection } from './connection.js';
import {
  blocked,
  catalogueImages,
  downloadImages,
  endpoint,
  fetchMenu,
  fresh,
  menuKey,
  restrictMenus,
  savedMenu,
} from './catalogue.js';
import './sync-centre.css';

const format = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Africa/Lagos',
});
const empty: Outlet[] = [];
function queue(user: string) {
  try {
    let pending = 0,
      review = 0;
    for (const key of pos!.keys('hotelqr.outbox.' + user + '.')) {
      const row = JSON.parse(vault.getItem(key) || 'null');
      if (!row || row.number) continue;
      if (row.failure || Date.now() - row.at > 8 * 3600000) review++;
      else pending++;
    }
    const finance = shifts(user).filter((s) => !s.result);
    return {
      pending,
      review,
      finance: finance.length,
      submitted: finance.filter((s) => s.submitted).length,
    };
  } catch {
    return null;
  }
}
export function SyncCentre({ user, online }: { user: StaffIdentity; online: boolean }) {
  const connection = usePosConnection()!;
  const client = useQueryClient();
  const modal = useRef<HTMLDialogElement>(null);
  const [batch, next] = useState(0);
  const [manual, setManual] = useState(false);
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState(() => queue(user.id));
  const [attempt, attempted] = useState('');
  const [printer, showPrinter] = useState('');
  const [retry, tryAgain] = useState(0);
  const [now, time] = useState(Date.now);
  const [progress, setProgress] = useState({ done: 0, saved: 0 });
  const list = useQuery({
    queryKey: ['assisted-outlets', user.id],
    queryFn: ({ signal }) => api<Outlet[]>(endpoint, { signal }),
    enabled: online,
    refetchInterval: 300000,
    retry: 1,
  });
  const outlets = blocked(list.error) ? empty : (list.data ?? empty);
  const menus = useQueries({
    queries: outlets.map((o) => ({
      queryKey: menuKey(user.id, o.id),
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchMenu(user, o.id, signal),
      enabled: online,
      refetchInterval: 300000,
      retry: 1,
    })),
  });
  useEffect(() => {
    if (!online || !list.isSuccess) return;
    let active = true;
    const replay = async () => {
      try {
        await syncCash(user.id);
        if (!active || currentUser()?.id !== user.id) return;
        const state = queue(user.id);
        if (state && !state.pending && !state.review) await shiftSync(user);
        if (active)
          attempted(
            !state
              ? 'Cannot read the queue. Check storage before continuing.'
              : state.pending || state.review
                ? 'Review saved orders before shift upload.'
                : 'Orders checked · ' + format.format(Date.now()),
          );
      } catch {
        if (active) attempted('Sync interrupted. Your pending records remain on this till.');
      } finally {
        if (active && currentUser()?.id === user.id) setCounts(queue(user.id));
      }
    };
    void replay();
    const timer = setInterval(() => void replay(), 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [online, list.isSuccess, user.id, retry]);
  useEffect(() => {
    if (!open || !pos) return;
    let active = true;
    void Promise.all([pos.printers(), pos.jobs(user.id)])
      .then(([names, history]) => {
        if (active)
          showPrinter(
            (names.length ? names.join(', ') : 'No printer queue detected') +
              ' · ' +
              history.filter((j) => j.state === 'check output').length +
              ' to check in My recent print jobs',
          );
      })
      .catch(() => {
        if (active) showPrinter('Printer status unavailable');
      });
    return () => {
      active = false;
    };
  }, [open, user.id, retry]);
  useEffect(() => {
    if (!online || !list.isSuccess) return;
    const refresh = () => void Promise.allSettled(outlets.map((o) => refreshFinance(user, o)));
    refresh();
    const timer = setInterval(refresh, 60000);
    return () => clearInterval(timer);
  }, [online, list.isSuccess, outlets, user.id]);
  const previous = useRef(online);
  useEffect(() => {
    if (online && !previous.current) {
      void client.invalidateQueries({ queryKey: ['assisted-outlets', user.id] });
      void client.invalidateQueries({ queryKey: ['assisted-menu', user.id] });
    }
    previous.current = online;
  }, [online, client, user.id]);
  useEffect(() => {
    if (list.isSuccess || blocked(list.error)) {
      try {
        restrictMenus(user, outlets);
        vault.setItem('hotelqr.catalogue.' + user.id + '.directory', JSON.stringify(outlets));
      } catch {
        /* Sign-out can revoke storage mid-refresh. */
      }
    }
  }, [list.isSuccess, list.error, outlets, user.id]);
  useEffect(() => {
    const refresh = () => {
      setCounts(queue(user.id));
      time(Date.now());
    };
    const timer = setInterval(refresh, 60000);
    window.addEventListener('hotelqr:outbox', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('hotelqr:outbox', refresh);
    };
  }, [user.id]);
  const versions = menus.map((m) => (blocked(m.error) ? '-' : m.data?.snapshot?.version)).join(',');
  const images = useMemo(
    () => catalogueImages(menus.flatMap((m) => (m.data && !blocked(m.error) ? [m.data] : []))),
    [versions],
  );
  useEffect(() => {
    if (!online || !images.length) return;
    const controller = new AbortController();
    setProgress({ done: 0, saved: 0 });
    void downloadImages(images, controller.signal, (done, saved) => setProgress({ done, saved }));
    return () => controller.abort();
  }, [images, batch, online]);
  async function refresh() {
    setManual(true);
    try {
      const result = await list.refetch({ cancelRefetch: false });
      if (result.isSuccess)
        await Promise.all(
          result.data.map((o) =>
            client.refetchQueries(
              { queryKey: menuKey(user.id, o.id), exact: true },
              { cancelRefetch: false },
            ),
          ),
        );
      next((n) => n + 1);
    } finally {
      setManual(false);
    }
  }
  const rows = outlets.map((o, i) => {
    const query = menus[i];
    const data = blocked(query.error) ? undefined : query.data;
    return { o, data, error: query.isError, snapshot: data?.snapshot };
  });
  const ready = rows.filter(
    (r) => r.snapshot?.stored && fresh(r.snapshot.at, Math.max(now, r.snapshot.at)) && !r.error,
  ).length;
  const problem = list.isError || rows.some((r) => r.error || r.snapshot?.stored === false);
  const working = manual || list.isFetching || menus.some((m) => m.isFetching);
  const state = online
    ? 'Online'
    : connection.state === 'offline'
      ? 'Offline'
      : 'Server unavailable';
  const issues = problem || (progress.done === images.length && progress.saved < images.length);
  const label = online ? (issues ? 'Check sync' : 'Online') : state;
  return (
    <>
      <button
        type="button"
        className={
          'pos-sync-trigger ' + (!online ? 'pos-link-alert' : issues ? 'needs-review' : '')
        }
        aria-label="Synchronisation Centre"
        title={label + ' · Synchronisation Centre'}
        onClick={() => {
          setOpen(true);
          setCounts(queue(user.id));
          modal.current?.showModal();
        }}
      >
        {online ? <RefreshCw size={16} /> : <WifiOff size={16} />}
        <span>{label}</span>
      </button>
      {createPortal(
        <dialog
          className="pos-sync"
          aria-label="Synchronisation Centre"
          ref={modal}
          onClose={() => setOpen(false)}
        >
          {open && (
            <>
              <header>
                <div>
                  <small>HOTELQR POS</small>
                  <h2>Synchronisation Centre</h2>
                </div>
                <button
                  type="button"
                  aria-label="Close synchronisation"
                  onClick={() => modal.current?.close()}
                >
                  <X size={20} />
                </button>
              </header>
              <div className="sync-scroll">
                <section
                  className={'sync-state ' + (!online || issues ? 'attention' : '')}
                  role="status"
                >
                  {online ? <CheckCircle2 /> : <CloudOff />}
                  <div>
                    <strong>{state}</strong>
                    <p>
                      {!online
                        ? 'Use saved menus for drafts. Reconnect to confirm prices and payments.'
                        : working
                          ? 'Checking menus and prices…'
                          : problem
                            ? 'Some menus could not be refreshed. Check outlet details and retry.'
                            : !outlets.length
                              ? 'No ordering outlets assigned.'
                              : progress.done < images.length
                                ? 'Saving product photos in the background…'
                                : issues
                                  ? 'Some photos are unavailable. Sync again to retry.'
                                  : 'Your menus and prices are up to date.'}
                    </p>
                  </div>
                </section>
                <div className="sync-stats">
                  <div>
                    Menus saved
                    <strong>
                      {ready} / {outlets.length}
                    </strong>
                  </div>
                  <div>
                    Product photos
                    <strong>
                      {Math.min(progress.saved, images.length)} / {images.length}
                    </strong>
                  </div>
                  <div>
                    Queued orders<strong>{counts?.pending ?? '—'}</strong>
                  </div>
                  <div>
                    Needs review<strong>{counts?.review ?? '—'}</strong>
                  </div>
                </div>
                <section className="sync-note" aria-label="Recovery checks">
                  <strong>Before updating</strong>
                  <p>
                    {online
                      ? attempt || 'Checking saved work…'
                      : 'Offline · saved work will retry on reconnect.'}
                  </p>
                  <p>
                    {counts
                      ? counts.finance +
                        ' offline shifts pending · ' +
                        counts.submitted +
                        ' awaiting review'
                      : 'Check local storage'}
                  </p>
                  <p>{printer}</p>
                  <button
                    type="button"
                    disabled={!online || !list.isSuccess}
                    onClick={() => {
                      attempted('Checking…');
                      tryAgain((n) => n + 1);
                    }}
                  >
                    Retry queued work
                  </button>
                </section>
                <div className="sync-heading">
                  <b>Assigned outlets</b>
                  <small>Last menu sync · Lagos time</small>
                </div>
                {rows.map(({ o, error, data, snapshot }, i) => {
                  const local =
                    !snapshot && !blocked(menus[i].error) ? savedMenu(user, o.id) : undefined;
                  const saved = snapshot ?? local?.snapshot;
                  return (
                    <div key={o.id} className="sync-outlet">
                      <Store size={18} />
                      <div>
                        <b>{o.name}</b>
                        <small>
                          {(data ?? local)?.items.length ?? 0} items
                          {saved ? ' · v' + saved.version.slice(0, 8) : ''}
                        </small>
                      </div>
                      <span>
                        {!o.open
                          ? 'Closed'
                          : blocked(menus[i].error)
                            ? 'Access denied'
                            : error
                              ? 'Retry needed'
                              : saved?.stored === false
                                ? 'Storage error'
                                : !saved
                                  ? 'Waiting'
                                  : !fresh(saved.at)
                                    ? 'Expired'
                                    : data?.paused
                                      ? 'Paused'
                                      : 'Saved'}
                      </span>
                      <time>{saved?.stored ? format.format(saved.at) : '—'}</time>
                    </div>
                  );
                })}
                <p className="sync-note">
                  Saved menus expire after 24 hours. Sync includes prices, VAT, service charges,
                  rooms, tables and managed product photos.
                </p>
                {!!(counts?.review || counts?.pending) && (
                  <p className="sync-note">
                    Check Order → Saved for unpaid orders and local tickets. Menu sync does not
                    submit payments.
                  </p>
                )}
              </div>
              <footer>
                <button onClick={() => modal.current?.close()}>Done</button>
                {online ? (
                  <button className="sync-action" disabled={working} onClick={() => void refresh()}>
                    <RefreshCw size={16} />
                    {manual ? 'Synchronising…' : 'Sync menu & prices'}
                  </button>
                ) : (
                  <button
                    className="sync-action"
                    disabled={connection.busy}
                    onClick={connection.retry}
                  >
                    {connection.busy ? 'Checking…' : 'Check connection'}
                  </button>
                )}
              </footer>
            </>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}
