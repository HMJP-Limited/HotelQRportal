import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Monitor, Palette, RotateCcw, Save, Type } from 'lucide-react';
import {
  DeskPolicySchema,
  defaultDeskPolicy,
  deskColours,
  deskThemes,
  paletteIds,
  staffPalettes,
  STAFF_PORTAL_THEMES,
  typeSections,
  type DeskPolicy,
  type DeskTheme,
  type DeskRule,
} from '@hotelqr/contracts';
import { ownerApi } from './api.js';
import './display-policy.css';

type Section = keyof typeof typeSections;
type Props = {
  propertyId: string;
  onDirty: (dirty: boolean) => void;
  onBusy: (busy: boolean) => void;
};
const fonts = (
  <>
    <option value="technical">Technical · Oxanium</option>
    <option value="inter">UI sans · Inter</option>
  </>
);
export function DisplayPolicy({ propertyId, onDirty, onBusy }: Props) {
  const client = useQueryClient();
  const url = '/api/v1/staff/appearance/policy/' + propertyId,
    queryKey = ['display-policy', propertyId];
  const policy = useQuery({
    queryKey,
    queryFn: async ({ signal }) =>
      DeskPolicySchema.parse(
        (await ownerApi<{ policy: unknown }>(url + '?groups=1', { signal })).policy,
      ),
  });
  const [draft, edit] = useState<DeskPolicy>();
  const [id, select] = useState<DeskTheme>('accounts');
  const save = useMutation({
    mutationFn: async (body: DeskPolicy) =>
      DeskPolicySchema.parse(await ownerApi(url, { method: 'POST', body: JSON.stringify(body) })),
    onMutate: () => onBusy(true),
    onSettled: () => onBusy(false),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, data);
      edit(undefined);
      onDirty(false);
    },
  });
  const value = draft ?? policy.data;
  if (!value)
    return policy.isError ? (
      <button onClick={() => void policy.refetch()}>Retry loading appearance settings</button>
    ) : (
      <p>Loading appearance settings…</p>
    );
  const rule = value.themes[id],
    c = deskColours(rule, true);
  function update(next: Partial<DeskPolicy>) {
    save.reset();
    edit({ ...value!, ...next });
    onDirty(true);
  }
  function set(next: Partial<DeskRule>) {
    update({ themes: { ...value!.themes, [id]: { ...rule, ...next } } });
  }
  return (
    <section className="desk-policy">
      <div className="dp-actions">
        <div>
          <h2>Workspace appearance</h2>
          <p>Changes apply to Staff Web and desktop POS at this hotel.</p>
        </div>
        <button
          type="button"
          disabled={save.isPending || !draft}
          onClick={() => {
            edit(undefined);
            onDirty(false);
            save.reset();
            void policy.refetch();
          }}
        >
          <RotateCcw /> Discard
        </button>
        <button
          type="button"
          className="dp-save"
          disabled={!draft || save.isPending}
          onClick={() => save.mutate(value)}
        >
          <Save />
          {save.isPending ? 'Saving…' : 'Save appearance'}
        </button>
      </div>
      {save.isError && (
        <p role="alert">
          Could not save. Check your connection or discard the draft to reload the latest settings.
        </p>
      )}
      {save.isSuccess && (
        <p role="status">Appearance saved. Connected workspaces refresh within one minute.</p>
      )}
      <fieldset disabled={save.isPending}>
        <div className="dp-card">
          <h3>
            <Monitor />
            Workspace defaults
          </h3>
          <div className="dp-grid">
            <label>
              Default management workspace
              <select
                value={value.workspace}
                onChange={(e) => update({ workspace: e.target.value as DeskPolicy['workspace'] })}
              >
                <option value="automatic">By workspace · Accounts or Stores</option>
                <option value="accounts">Accounts</option>
                <option value="stores">Stores</option>
              </select>
            </label>
          </div>
          <h4>Themes by portal group</h4>
          <p>
            Staff Web and desktop use these assignments. A blank override inherits the workspace or
            staff dashboard default.
          </p>
          <div className="dp-grid">
            {(Object.keys(typeSections) as Section[])
              .filter((group) => group !== 'manager')
              .map((group) => {
                const management = [
                  'accountant',
                  'manager',
                  'director',
                  'supervisor',
                  'stock_keeper',
                ].includes(group);
                const options = management
                  ? deskThemes.filter((t) => t.id === 'accounts' || t.id === 'stores')
                  : STAFF_PORTAL_THEMES;
                return (
                  <label key={group}>
                    {typeSections[group]} theme
                    <select
                      value={value.groupThemes[group] ?? ''}
                      onChange={(e) => {
                        const groupThemes = { ...value.groupThemes };
                        if (e.target.value) groupThemes[group] = e.target.value as DeskTheme;
                        else delete groupThemes[group];
                        update({ groupThemes });
                      }}
                    >
                      <option value="">Inherit default</option>
                      {options.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
          </div>
        </div>
        <div className="dp-card">
          <h3>
            <Palette />
            Theme details
          </h3>
          <div className="dp-split">
            <div>
              <label>
                Design to configure
                <select value={id} onChange={(e) => select(e.target.value as DeskTheme)}>
                  {deskThemes.map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="dp-swatches" role="group" aria-label="Colour palette">
                {paletteIds.map((key) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={rule.palette === key}
                    onClick={() => set({ palette: key })}
                  >
                    <i
                      style={{
                        background: staffPalettes[key].rail,
                        borderRight: '10px solid ' + staffPalettes[key].action,
                      }}
                    />
                    {staffPalettes[key].name}
                    {rule.palette === key && <Check />}
                  </button>
                ))}
              </div>
              <div className="dp-grid">
                <label>
                  Desktop menu
                  <select
                    value={rule.menu}
                    onChange={(e) => set({ menu: e.target.value as DeskRule['menu'] })}
                  >
                    <option value="colour">Match sidebar</option>
                    <option value="white">White</option>
                    {paletteIds.map((key) => (
                      <option key={key} value={key}>
                        {staffPalettes[key].name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Header
                  <select
                    value={rule.header}
                    onChange={(e) => set({ header: e.target.value as DeskRule['header'] })}
                  >
                    <option value="colour">Match sidebar</option>
                    <option value="white">White</option>
                  </select>
                </label>
                <label>
                  Display mode
                  <select
                    value={rule.mode}
                    onChange={(e) => set({ mode: e.target.value as DeskRule['mode'] })}
                  >
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                  </select>
                </label>
                <label>
                  Spacing
                  <select
                    value={rule.density}
                    onChange={(e) => set({ density: e.target.value as DeskRule['density'] })}
                  >
                    <option value="regular">Regular</option>
                    <option value="compact">Compact</option>
                  </select>
                </label>
              </div>
            </div>
            <div>
              <div
                className="dp-preview"
                aria-label="Desktop appearance preview"
                style={{
                  background: c.page,
                  color: c.ink,
                  fontFamily:
                    value.typography === 'technical'
                      ? 'Oxanium, sans-serif'
                      : 'Inter Variable, sans-serif',
                }}
              >
                <div style={{ background: c.menu, color: c.menuText }}>
                  File&emsp; Orders&emsp; Reports <span>—&emsp;□&emsp;×</span>
                </div>
                <div
                  style={{
                    background: c.header,
                    color: c.headerText,
                    paddingBlock: rule.density === 'compact' ? 6 : 15,
                  }}
                >
                  ◉&emsp;Hotel POS <span>Online</span>
                </div>
                <div style={{ background: c.rail, color: '#fff' }}>
                  Overview
                  <br />
                  Orders
                  <br />
                  Shifts
                </div>
                <div>
                  <strong>Daily sales</strong>
                  <article style={{ background: c.paper, borderColor: c.line }}>
                    <small style={{ color: c.muted }}>Net collected</small>
                    <b style={{ color: c.brand }}>₦28,500.00</b>
                    <span style={{ background: c.action, color: '#fff' }}>View report</span>
                  </article>
                </div>
              </div>
              <p>
                Desktop preview · sample data. Matching bands use a contrasting header. The menu
                colour also applies to the window controls on supported terminals.
              </p>
            </div>
          </div>
          <button type="button" onClick={() => set(defaultDeskPolicy().themes[id])}>
            Reset this design
          </button>
        </div>
        <div className="dp-card">
          <h3>
            <Type />
            Typography
          </h3>
          <p>
            Technical uses Oxanium for headings and menus. UI sans uses Inter throughout. Both use
            aligned Inter figures for amounts and IBM Plex Mono for identifiers.
          </p>
          <label>
            Hotel default
            <select
              value={value.typography}
              onChange={(e) => update({ typography: e.target.value as DeskPolicy['typography'] })}
            >
              {fonts}
            </select>
          </label>
          <div className="dp-grid dp-types">
            {(Object.keys(typeSections) as Section[]).map((k) => (
              <label key={k}>
                {typeSections[k]}
                <select
                  value={value.sections[k] ?? ''}
                  onChange={(e) => {
                    const sections = { ...value.sections };
                    if (e.target.value) sections[k] = e.target.value as DeskPolicy['typography'];
                    else delete sections[k];
                    update({ sections });
                  }}
                >
                  <option value="">Hotel default</option>
                  {fonts}
                </select>
              </label>
            ))}
          </div>
        </div>
      </fieldset>
    </section>
  );
}
