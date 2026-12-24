import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PanelsTopLeft, MonitorCog } from 'lucide-react';
import {
  posHeaderLabels,
  PosHeaderLayoutSchema,
  type PosHeaderLayout,
  type PosHeaderPolicyEdit,
} from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import { AccessState, useAccessMutation } from './access-ui.js';
import './pos-header-settings.css';

type Terminal = { id: string; terminal?: { name?: string } | null };
const layouts = PosHeaderLayoutSchema.options;
const describe: Record<PosHeaderLayout, string> = {
  command_row: 'Show the menu below the status header.',
  title_bar: 'Put the menu beside the Windows controls.',
  compact: 'Open the command groups from one Menu button.',
};

export function PosHeaderSettings({
  propertyId,
  terminals,
}: {
  propertyId: string;
  terminals?: Terminal[];
}) {
  const path = '/api/v1/superadmin/mobile/' + propertyId + '/header-layout';
  const client = useQueryClient();
  const saved = useQuery({
    queryKey: [path],
    queryFn: () => ownerApi<PosHeaderPolicyEdit>(path),
    enabled: !!propertyId,
  });
  const [draft, configure] = useState<PosHeaderPolicyEdit>();
  const save = useAccessMutation(
    (value: PosHeaderPolicyEdit) =>
      ownerApi<PosHeaderPolicyEdit>(path, {
        method: 'PUT',
        body: JSON.stringify(value),
      }),
    (value) => {
      client.setQueryData([path], value);
      configure(undefined);
    },
  );
  const configured = draft ?? saved.data;
  const active = [...(terminals ?? [])].sort(
    (a, b) =>
      (a.terminal?.name ?? '').localeCompare(b.terminal?.name ?? '') || a.id.localeCompare(b.id),
  );
  const stale = draft && saved.data?.revision !== draft.revision;
  const edit = (updated: PosHeaderPolicyEdit) => {
    save.reset();
    configure(updated);
  };
  return (
    <section
      className="staff-panel ops-plan pos-header-settings"
      aria-labelledby="pos-header-settings-title"
    >
      <h2 id="pos-header-settings-title">
        <PanelsTopLeft size={20} aria-hidden /> POS header layout
      </h2>
      <p>
        Set the hotel default or choose a different layout for an approved Windows till. Signed-in
        tills on RC48.23 or later apply changes at their next check-in.
      </p>
      <AccessState
        error={saved.error}
        loading={saved.isPending}
        retry={() => void saved.refetch()}
      />
      {configured && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft || !terminals || stale) return;
            const overrides = Object.fromEntries(
              active.flatMap(({ id }) => (draft.overrides[id] ? [[id, draft.overrides[id]]] : [])),
            );
            void save.run({ ...draft, overrides });
          }}
        >
          <fieldset disabled={save.isPending}>
            <legend>Hotel-wide default</legend>
            <div className="pos-header-options">
              {layouts.map((value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="pos-header-default"
                    checked={configured.defaultLayout === value}
                    onChange={() => edit({ ...configured, defaultLayout: value })}
                  />
                  <span>
                    <strong>{posHeaderLabels[value]}</strong>
                    <small>{describe[value]}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset disabled={save.isPending || !terminals}>
            <legend>Per-terminal overrides</legend>
            {!terminals && <p role="status">Waiting for the approved terminals list.</p>}
            {terminals && !active.length && <p>Approved Windows tills will appear here.</p>}
            {active.map(({ id, terminal }) => (
              <label className="pos-header-terminal" key={id}>
                <MonitorCog size={18} aria-hidden />
                <span>
                  <strong>{terminal?.name || 'Windows terminal'}</strong>
                  <small>{id.slice(0, 8)}</small>
                </span>
                <select
                  aria-label={
                    'Header layout for ' +
                    (terminal?.name || 'Windows terminal') +
                    ' · ' +
                    id.slice(0, 8)
                  }
                  value={configured.overrides[id] ?? ''}
                  onChange={(event) => {
                    const overrides = { ...configured.overrides };
                    const choice = PosHeaderLayoutSchema.safeParse(event.target.value).data;
                    if (choice) overrides[id] = choice;
                    else delete overrides[id];
                    edit({ ...configured, overrides });
                  }}
                >
                  <option value="">
                    Use hotel default · {posHeaderLabels[configured.defaultLayout]}
                  </option>
                  {layouts.map((value) => (
                    <option key={value} value={value}>
                      {posHeaderLabels[value]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
          <div className="pos-header-settings-footer">
            {draft && (
              <button
                className="policy-secondary"
                type="button"
                disabled={save.isPending}
                onClick={() => {
                  save.reset();
                  configure(undefined);
                  void saved.refetch();
                }}
              >
                Reload settings
              </button>
            )}
            <button type="submit" disabled={!draft || !terminals || save.isPending || !!stale}>
              Save header layouts
            </button>
            {save.isSuccess && <span role="status">Header layouts saved.</span>}
            {save.isError && <span role="alert">{save.error.message}</span>}
            {stale && (
              <span role="alert">
                The saved policy has changed. Reload the latest settings before editing.
              </span>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
