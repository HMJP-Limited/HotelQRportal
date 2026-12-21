import { LoadingSkeleton } from '@hotelqr/auth-ui/loading-skeleton';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';

const storage = 'hotelqr.staff.mcp.intent';
type Intent = { kind: 'connect' | 'action'; value: string; until: number };
export function captureMcpIntent() {
  const url = new URL(location.href);
  const request = url.searchParams.get('mcp_connect'),
    id = url.searchParams.get('mcp_action');
  if ((request && request.length <= 8000) || (id && /^[0-9a-f-]{36}$/i.test(id))) {
    sessionStorage.setItem(
      storage,
      JSON.stringify({
        kind: request ? 'connect' : 'action',
        value: request ?? id,
        until: Date.now() + 300000,
      }),
    );
    url.searchParams.delete('mcp_connect');
    url.searchParams.delete('mcp_action');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
}
function intent(): Intent | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(storage) ?? 'null');
    return value?.until > Date.now() ? value : null;
  } catch {
    return null;
  }
}
type Connection = {
  client: string;
  redirect: string;
  propertyWide: boolean;
  groups: string[];
  outlets: { id: string; name: string }[];
};
type Action = {
  client: string;
  tool: string;
  status: string;
  expiresAt: string;
  input: unknown;
  requiresStepUp?: boolean;
  preview: unknown;
};
export function McpDialog() {
  const [pending, setPending] = useState(intent),
    [connection, setConnection] = useState<Connection>(),
    [action, setAction] = useState<Action>(),
    [outlet, select] = useState(''),
    [error, fail] = useState(''),
    [busy, setBusy] = useState(false),
    [code, setCode] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!pending) return;
    let live = true;
    ref.current?.showModal();
    (async () => {
      if (pending.kind === 'connect') {
        const value = await api<Connection>('/api/v1/staff/mcp/connection', {
          method: 'POST',
          body: JSON.stringify({ request: pending.value }),
        });
        if (live) {
          setConnection(value);
          if (value.outlets.length === 1) select(value.outlets[0]!.id);
        }
      } else {
        const value = await api<Action>('/api/v1/staff/mcp/actions/' + pending.value);
        if (live) setAction(value);
      }
    })().catch((e) => {
      if (live) fail(e.message);
    });
    return () => {
      live = false;
    };
  }, [pending]);
  const close = () => {
    sessionStorage.removeItem(storage);
    ref.current?.close();
    setPending(null);
  };
  if (!pending) return null;
  const verify =
    action &&
    (action.requiresStepUp ??
      [
        'decide_manager_action',
        'request_correction',
        'apply_check_split',
        'publish_outlet_prices',
        'close_business_day',
        'confirm_collection',
      ].includes(action.tool));
  const send = async (allow: boolean) => {
    if (busy) return;
    setBusy(true);
    fail('');
    try {
      if (pending.kind === 'connect') {
        const result = await api<{ redirect: string }>('/api/v1/staff/mcp/consent', {
          method: 'POST',
          body: JSON.stringify({
            request: pending.value,
            allow,
            outletId: outlet === 'property' ? null : outlet || null,
          }),
        });
        close();
        location.assign(result.redirect);
      } else {
        let headers: Record<string, string> = {};
        if (allow && verify) {
          const result = await api<{ stepUpToken: string }>('/api/v1/auth/mfa/step-up', {
            method: 'POST',
            body: JSON.stringify(code.trim() ? { code: code.trim() } : {}),
          });
          headers = { 'x-step-up-token': result.stepUpToken };
        }
        const updated = await api<Partial<Action>>('/api/v1/staff/mcp/actions/' + pending.value, {
          method: 'POST',
          headers,
          body: JSON.stringify({ approve: allow }),
        });
        setAction((v) => (v ? { ...v, ...updated } : v));
        setCode('');
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog
      className="staff-mcp-dialog"
      ref={ref}
      aria-labelledby="staff-mcp-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <h2 id="staff-mcp-title">
        {pending.kind === 'connect' ? 'Connect a staff assistant' : 'Review assistant request'}
      </h2>
      {connection && (
        <>
          <p>
            <strong>{connection.client}</strong> is requesting access to{' '}
            {connection.groups.join(', ')}.
          </p>
          <p>
            After approval, return to <strong>{new URL(connection.redirect).host}</strong>.
          </p>
          <label>
            Service scope
            <select value={outlet} onChange={(e) => select(e.target.value)}>
              <option value="">Select scope</option>
              {connection.outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
              {connection.propertyWide && <option value="property">Property-wide access</option>}
            </select>
          </label>
        </>
      )}
      {action && (
        <>
          <p>
            {action.client} · <strong>{action.tool.replaceAll('_', ' ')}</strong>
          </p>
          <p>
            Status <strong>{action.status}</strong> · Expires{' '}
            {new Date(action.expiresAt).toLocaleTimeString()}
          </p>
          <details open>
            <summary>Review details</summary>
            <pre>{JSON.stringify(action.preview, null, 2)}</pre>
          </details>
          <details>
            <summary>Exact requested values</summary>
            <pre>{JSON.stringify(action.input, null, 2)}</pre>
          </details>
          {verify && action.status === 'pending' && (
            <label>
              Authenticator or recovery code
              <input
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {!connection && !action && !error && <LoadingSkeleton label="Loading request…" />}
      <footer>
        {(connection || action?.status === 'pending') && (
          <>
            <button disabled={busy || (!!connection && !outlet)} onClick={() => void send(true)}>
              {connection ? 'Allow connection' : 'Confirm action'}
            </button>
            <button disabled={busy} onClick={() => void send(false)}>
              Decline
            </button>
          </>
        )}
        <button disabled={busy} onClick={close}>
          Close
        </button>
      </footer>
    </dialog>
  );
}
