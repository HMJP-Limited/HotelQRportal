import { ServiceTeams } from './service-teams.js';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Printer, Radio, Save } from 'lucide-react';
import { ownerApi } from '../api.js';
import { AccessState } from './access-ui.js';
import './equipment.css';

const destinations = {
  kitchen: 'Kitchen / fallback',
  bar: 'Bar',
  cashier: 'Counter receipts',
  terminal: 'POS terminal',
};
const stationNames = ['general', 'hot', 'cold', 'bar', 'pastry'];
type Kitchen = { id: string; name: string; stations: string[]; printer: string | null };
type Routes = {
  kitchens?: Kitchen[];
  enabled: boolean;
  desktopKitchen?: boolean;
  drawer: boolean;
  stations: { station: string; printer: string }[];
} & Record<keyof typeof destinations, string | null>;
type Outlet = {
  name: string;
  id: string;
  failed: number;
  pending: number;
  routes: Routes;
  revision: number;
};
export function Equipment({ propertyId }: { propertyId: string }) {
  const path = '/api/v1/superadmin/properties/' + propertyId + '/equipment';
  const query = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<Outlet[]>(path),
    enabled: !!propertyId,
  });
  return (
    <section className="equipment policy-saved-card">
      <header>
        <span className="policy-eyebrow">Printer management</span>
        <h2>Outlet routing · Kitchens and printers</h2>
        <p>
          Use the device names configured on your hotel gateway. Leave the kitchen blank for the
          hotel default. Unassigned stations use the kitchen destination. Billing and terminal
          delivery are opt-in.
        </p>
        <button className="policy-secondary" onClick={() => void query.refetch()}>
          <Radio size={16} /> Refresh job counts
        </button>
      </header>
      <AccessState
        error={query.error}
        loading={query.isPending}
        retry={() => void query.refetch()}
      />
      {query.data?.map((o) => (
        <RouteEditor key={o.id} outlet={o} path={path + '/' + o.id} refresh={query.refetch} />
      ))}
      {query.data?.length === 0 && <p>No outlets are configured.</p>}
    </section>
  );
}
function RouteEditor({
  outlet: o,
  path,
  refresh,
}: {
  outlet: Outlet;
  path: string;
  refresh: () => Promise<unknown>;
}) {
  const [edit, set] = useState<{ revision: number; routes: Routes } | null>(null);
  const [message, tell] = useState(''),
    [busy, wait] = useState(false);
  const r = edit?.routes ?? o.routes;
  const kitchens = r.kitchens ?? [];
  const updateKitchen = (id: string, patch: Partial<Kitchen>) =>
    change({ kitchens: kitchens.map((k) => (k.id === id ? { ...k, ...patch } : k)) });
  const invalid = kitchens.some(
    (k) =>
      !k.name.trim() ||
      kitchens.some(
        (other) =>
          other.id !== k.id && other.name.trim().toLowerCase() === k.name.trim().toLowerCase(),
      ),
  );
  const printers = [
    ...new Set(
      [
        o.routes.kitchen,
        ...(o.routes.kitchens ?? []).map((k) => k.printer),
        o.routes.bar,
        o.routes.cashier,
        ...o.routes.stations.map((s) => s.printer),
      ].filter(Boolean),
    ),
  ];
  const change = (patch: Partial<Routes>) => {
    set({ revision: edit?.revision ?? o.revision, routes: { ...r, ...patch } });
    tell('');
  };
  async function action(test?: { printer: string; print: boolean }) {
    wait(true);
    tell('');
    try {
      const result = await ownerApi<{ status: string }>(path + (test ? '/test' : ''), {
        method: 'POST',
        body: JSON.stringify(test ?? edit),
      });
      if (test) tell(test.printer + ' · ' + result.status);
      else {
        await refresh();
        set(null);
        tell('Saved for new orders.');
      }
    } catch (e) {
      tell(e instanceof Error ? e.message : 'Could not contact gateway.');
    } finally {
      wait(false);
    }
  }
  return (
    <details>
      <summary>
        <strong>{o.name}</strong>
        <span>
          {o.routes.enabled ? 'Automatic tickets' : 'Tickets off'} · {o.pending} queued · {o.failed}{' '}
          failed {edit ? ' · Unsaved' : ''}
        </span>
      </summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid) void action();
        }}
      >
        <fieldset disabled={busy}>
          <section className="kitchen-routing">
            <div className="equipment-actions">
              <strong>Kitchens · {kitchens.length}</strong>
              <button
                type="button"
                className="policy-secondary"
                disabled={kitchens.length >= 30}
                onClick={() =>
                  change({
                    kitchens: [
                      ...kitchens,
                      { id: crypto.randomUUID(), name: '', printer: null, stations: [] },
                    ],
                  })
                }
              >
                + Create kitchen
              </button>
            </div>
            <p>
              Assign product stations to a kitchen for {o.name}. Changes apply to open and new
              tickets. Unassigned lines remain in the outlet queue. A kitchen printer overrides the
              station printer on the hotel gateway.
            </p>
            {kitchens.map((k) => (
              <article key={k.id}>
                <div className="equipment-fields">
                  <label className="studio-field">
                    Kitchen name
                    <input
                      required
                      maxLength={60}
                      placeholder="e.g. Main kitchen"
                      value={k.name}
                      onChange={(e) => updateKitchen(k.id, { name: e.target.value })}
                    />
                  </label>
                  <label className="studio-field">
                    Gateway printer (optional)
                    <input
                      pattern="[A-Za-z0-9._\-]+"
                      maxLength={64}
                      placeholder="Use existing routing"
                      value={k.printer ?? ''}
                      onChange={(e) => updateKitchen(k.id, { printer: e.target.value || null })}
                    />
                  </label>
                  <button
                    type="button"
                    className="policy-secondary"
                    onClick={() => change({ kitchens: kitchens.filter((a) => a.id !== k.id) })}
                  >
                    Remove kitchen
                  </button>
                </div>
                <div
                  className="equipment-actions"
                  role="group"
                  aria-label={'Stations for ' + k.name}
                >
                  {stationNames.map((station) => {
                    const owner = kitchens.find(
                      (a) => a.id !== k.id && a.stations.includes(station),
                    );
                    return (
                      <label key={station}>
                        <input
                          type="checkbox"
                          checked={k.stations.includes(station)}
                          disabled={!!owner}
                          onChange={(e) =>
                            updateKitchen(k.id, {
                              stations: e.target.checked
                                ? [...k.stations, station]
                                : k.stations.filter((s) => s !== station),
                            })
                          }
                        />{' '}
                        {station} {owner && '(' + owner.name + ')'}
                      </label>
                    );
                  })}
                </div>
                {!k.stations.length && (
                  <small>
                    No lines routed yet. Select at least one station to show this kitchen in the
                    queue.
                  </small>
                )}
              </article>
            ))}
            {invalid && <p role="alert">Enter a unique name for each kitchen.</p>}
            <button type="submit" className="policy-secondary" disabled={!edit || invalid}>
              <Save size={16} /> Save kitchens and routes
            </button>
          </section>
          <label>
            <input
              type="checkbox"
              checked={r.enabled}
              onChange={(e) => change({ enabled: e.target.checked })}
            />{' '}
            Print preparation tickets automatically
          </label>
          <label>
            <input
              type="checkbox"
              disabled={!r.enabled}
              checked={!!r.desktopKitchen}
              onChange={(e) => change({ desktopKitchen: e.target.checked })}
            />{' '}
            Allow automatic kitchen copies on Windows POS
          </label>
          <p>
            Leave the hotel printer gateway disabled for Windows printing. Install and test the
            kitchen printer on one dedicated POS. Printing starts automatically when kitchen staff
            open Kitchen for this outlet in RC48.370 or later. Keep that page open. Only new kitchen
            tickets print. Split tickets use their own preparation routes.
          </p>
          <div className="equipment-fields">
            {(Object.keys(destinations) as (keyof typeof destinations)[]).map((k) => (
              <label key={k} className="studio-field">
                {destinations[k]}
                <input
                  maxLength={64}
                  placeholder={
                    k === 'kitchen' ? 'Hotel default' : k === 'bar' ? 'Kitchen' : 'Unassigned'
                  }
                  value={r[k] ?? ''}
                  onChange={(e) =>
                    change({
                      [k]: e.target.value || null,
                      ...(k === 'cashier' && !e.target.value ? { drawer: false } : {}),
                    })
                  }
                />
              </label>
            ))}
          </div>
          <label>
            <input
              type="checkbox"
              checked={r.drawer}
              disabled={!r.cashier}
              onChange={(e) => change({ drawer: e.target.checked })}
            />{' '}
            Open counter drawer after confirmed cash collection
          </label>
          <p>
            Route paid services to a dedicated gateway printer using the exact station code{' '}
            <code>housekeeping</code> for towels, <code>spa</code> for spa bookings or{' '}
            <code>reception</code> for concierge. Use <code>maintenance</code> and{' '}
            <code>laundry</code> for the respective teams. Leave these unassigned for queue-only
            fulfilment. Service items never fall back to the kitchen printer.
          </p>
          {r.stations.map((row, i) => (
            <div className="equipment-fields" key={i}>
              {(['station', 'printer'] as const).map((field) => (
                <label className="studio-field" key={field}>
                  {field === 'station' ? 'Station or department code' : 'Printer name'}
                  <input
                    required
                    maxLength={64}
                    value={row[field]}
                    onChange={(e) =>
                      change({
                        stations: r.stations.map((s, n) =>
                          n === i ? { ...row, [field]: e.target.value } : s,
                        ),
                      })
                    }
                  />
                </label>
              ))}
              <button
                className="policy-secondary"
                type="button"
                onClick={() => change({ stations: r.stations.filter((_, n) => n !== i) })}
              >
                Remove
              </button>
            </div>
          ))}
          <div className="equipment-actions">
            <button
              className="policy-secondary"
              type="button"
              onClick={() => change({ stations: [...r.stations, { station: '', printer: '' }] })}
            >
              + Station override
            </button>
            <button type="submit" className="policy-secondary" disabled={!edit || invalid}>
              <Save size={16} /> Save routes
            </button>
            {edit && (
              <button
                type="button"
                className="policy-secondary"
                onClick={() => {
                  set(null);
                  tell('');
                  void refresh();
                }}
              >
                Discard changes
              </button>
            )}
          </div>
          {printers.map(
            (printer) =>
              printer && (
                <div className="equipment-actions" key={printer}>
                  <Printer size={16} />
                  <strong>{printer}</strong>
                  <button
                    type="button"
                    className="policy-secondary"
                    onClick={() => void action({ printer, print: false })}
                  >
                    Check status
                  </button>
                  <button
                    type="button"
                    className="policy-secondary"
                    onClick={() => void action({ printer, print: true })}
                  >
                    Print test ticket
                  </button>
                </div>
              ),
          )}
          {message && <strong role="status">{message}</strong>}
        </fieldset>
      </form>
      <ServiceTeams outlet={o.id} />
    </details>
  );
}
