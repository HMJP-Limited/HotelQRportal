import { useEffect, useState } from 'react';
import {
  OUTLET_DOCUMENTS,
  OutletRuleSchema,
  supportsAutomatic,
  printEvents,
  type PrintEvent,
  type OutletDocument,
  type OutletRule,
} from '@hotelqr/contracts';
import { ownerApi } from './api.js';
import './outlet-print-rules.css';
type Config = {
  outlets: { id: string; name: string; revision: number; rules: OutletRule[] }[];
  printers: string[];
};
const events = { manual: 'Manual print', automatic: 'Automatic print', reprint: 'Reprint' };
const keys = (Object.keys(OUTLET_DOCUMENTS) as OutletDocument[]).filter(
  (k) => !['folio', 'digital', 'reconciliation'].includes(k),
);
const deviceDialog = (kind: string) =>
  ['receive', 'transfer', 'count', 'waste', 'dispatch', 'room'].includes(kind);
export function OutletPrintRules({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/admin/properties/' + propertyId + '/print-management/rules';
  const [data, set] = useState<Config>(),
    [site, pick] = useState(''),
    [kind, choose] = useState<OutletDocument>('sales'),
    [event, when] = useState<PrintEvent>('manual'),
    [draft, edit] = useState<OutletRule | null>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [message, tell] = useState('');
  useEffect(() => {
    set(undefined);
    edit(undefined);
    tell('');
    fail('');
    let live = true;
    ownerApi<Config>(path)
      .then((d) => {
        if (live) {
          set(d);
          pick(d.outlets[0]?.id ?? '');
        }
      })
      .catch(() => {
        if (live) fail('Could not load outlets. Refresh this page.');
      });
    return () => {
      live = false;
    };
  }, [path]);
  const outlet = data?.outlets.find((o) => o.id === site);
  const saved = outlet?.rules.find((r) => r.kind === kind && r.event === event);
  const rule = draft === undefined ? saved : draft;
  const change = (k: OutletDocument, e: PrintEvent, id = site) => {
    if (draft !== undefined && !window.confirm('Discard the unsaved rule?')) return;
    pick(id);
    choose(k);
    when(e === 'automatic' && !supportsAutomatic(k) ? 'manual' : e);
    edit(undefined);
    fail('');
    tell('');
  };
  async function save() {
    if (!outlet || busy) return;
    const parsed = rule ? OutletRuleSchema.safeParse(rule) : null;
    if (parsed && !parsed.success) {
      fail('Enter a physical Windows queue name or a valid gateway printer ID.');
      return;
    }
    const rules = outlet.rules.filter((r) => r !== saved);
    if (parsed?.success) rules.push(parsed.data);
    wait(true);
    fail('');
    tell('');
    try {
      const d = await ownerApi<Config>(path, {
        method: 'PUT',
        body: JSON.stringify({ outletId: site, revision: outlet.revision, rules }),
      });
      set(d);
      edit(undefined);
      tell('Saved for ' + outlet.name + '.');
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Could not save. Reload and try again.');
    } finally {
      wait(false);
    }
  }
  return (
    <section className="outlet-rules">
      <h1>Outlet Print Rules</h1>
      <p>
        Choose when a document prints, how many copies to send and which printer to use. Unchanged
        settings follow the hotel template and terminal defaults.
      </p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!data ? (
        !error && 'Loading outlets…'
      ) : !outlet ? (
        'No outlets available.'
      ) : (
        <>
          <fieldset disabled={busy}>
            <div className="or-grid">
              <label>
                Outlet
                <select value={site} onChange={(e) => change(kind, event, e.target.value)}>
                  {data.outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Printout type
                <select
                  value={kind}
                  onChange={(e) => change(e.target.value as OutletDocument, event)}
                >
                  {keys.map((k) => (
                    <option key={k} value={k}>
                      {OUTLET_DOCUMENTS[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                When
                <select value={event} onChange={(e) => change(kind, e.target.value as PrintEvent)}>
                  {printEvents
                    .filter((e) => e !== 'automatic' || supportsAutomatic(kind))
                    .map((e) => (
                      <option value={e} key={e}>
                        {events[e]}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Copies
                <select
                  value={rule?.copies ?? 'inherit'}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    edit(
                      e.target.value === 'inherit'
                        ? null
                        : {
                            kind,
                            event,
                            copies: n,
                            printer: n ? (rule?.printer ?? null) : null,
                            gateway: n ? (rule?.gateway ?? null) : null,
                          },
                    );
                  }}
                >
                  <option value="inherit">Use hotel default</option>
                  <option value="0">Do not print</option>
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'copy' : 'copies'}
                    </option>
                  ))}
                </select>
              </label>
              {rule && rule.copies > 0 && !deviceDialog(kind) && (
                <>
                  <label>
                    Windows printer
                    <input
                      list="or-printers"
                      maxLength={128}
                      placeholder="Terminal default"
                      value={rule.printer ?? ''}
                      onChange={(e) => edit({ ...rule, printer: e.target.value || null })}
                    />
                  </label>
                  <datalist id="or-printers">
                    {data.printers.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                  {event === 'automatic' && ['kot', 'bot'].includes(kind) && (
                    <label>
                      Gateway printer ID
                      <input
                        maxLength={64}
                        placeholder="Existing station route"
                        value={rule.gateway ?? ''}
                        onChange={(e) => edit({ ...rule, gateway: e.target.value || null })}
                      />
                    </label>
                  )}
                </>
              )}
            </div>
            <p>
              Use the exact installed Windows queue name. If unavailable, the job stops. A gateway
              ID only applies to an existing kitchen or bar gateway. Browser and mobile printer
              selection stays with the device.
            </p>
            <button className="or-save" disabled={draft === undefined} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save rule'}
            </button>
          </fieldset>
          <h2>Saved rules · {outlet.name}</h2>
          {!outlet.rules.length && <p>This outlet uses the hotel defaults.</p>}
          {outlet.rules.map((r) => (
            <button
              disabled={busy}
              className="or-row"
              key={r.kind + r.event}
              onClick={() => change(r.kind, r.event)}
            >
              <strong>{OUTLET_DOCUMENTS[r.kind]}</strong>
              <span>{events[r.event]}</span>
              <span>
                {r.copies
                  ? r.copies +
                    ' × ' +
                    (deviceDialog(r.kind) ? 'Device printer' : r.printer || 'Terminal default') +
                    (r.gateway ? ' / ' + r.gateway : '')
                  : 'Do not print'}
              </span>
            </button>
          ))}
        </>
      )}
    </section>
  );
}
