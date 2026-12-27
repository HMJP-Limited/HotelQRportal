import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Tags, CalendarDays, Eye, BarChart3 } from 'lucide-react';
import {
  PromotionCampaignSchema,
  type PromotionCampaign,
  type PromoChannel,
} from '@hotelqr/contracts';
import { ownerApi } from '../api.js';
import './promotion-campaigns.css';

type Choice = { id: string; name: string };
type Campaign = {
  id: string;
  revision: number;
  settings: PromotionCampaign;
  uses: number;
  spentMinor: string;
};
type Workspace = {
  timeZone: string;
  baseCurrency: string;
  campaigns: Campaign[];
  outlets: Choice[];
  products: (Choice & { outlets: string[] })[];
};
type Preview = {
  currency: string;
  promotion?: { name: string; amountMinor: string };
  listMinor: number;
  netMinor: number;
};
type ReportRow = {
  id: string;
  name: string;
  channel: PromoChannel;
  outlet: string;
  currency: string;
  orders: number;
  inactive: number;
  list: string;
  discounts: string;
  net: string;
};
const channels = { guest_qr: 'Guest QR', guest_app: 'Rewards app', staff: 'Staff POS and web' };
const menus = [
  { id: 'food', name: 'Food Menu' },
  { id: 'drinks', name: 'Drink Menu' },
  { id: 'services', name: 'Services' },
];
const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const blank: PromotionCampaign = {
  name: '',
  enabled: false,
  code: null,
  kind: 'percent',
  value: 1000,
  outletIds: [],
  menuSections: [],
  menuItemIds: [],
  channels: [],
  startsAt: null,
  endsAt: null,
  daysOfWeek: [],
  dailyStart: null,
  dailyEnd: null,
  minimumMinor: null,
  maximumMinor: null,
  maxUses: null,
  budgetMinor: null,
};
const money = (amount: string | number, currency: string) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(Number(amount) / 100);
const toggle = <T,>(items: T[], item: T) =>
  items.includes(item) ? items.filter((v) => v !== item) : [...items, item];
const minor = (value: string) => (value === '' ? null : Math.round(Number(value) * 100));

function Selection({
  label,
  choices,
  value,
  change,
}: {
  label: string;
  choices: Choice[];
  value: string[];
  change: (ids: string[]) => void;
}) {
  return (
    <label>
      {label}
      <select
        multiple
        value={value}
        size={Math.min(Math.max(choices.length, 3), 6)}
        onChange={(e) => change(Array.from(e.target.selectedOptions, (option) => option.value))}
      >
        {choices.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function Fields({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="promotion-card">
      <h2>
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

export function PromotionCampaigns({ propertyId }: { propertyId: string }) {
  const url = '/api/v1/admin/properties/' + propertyId + '/promotions';
  const q = useQuery({ queryKey: [url], queryFn: () => ownerApi<Workspace>(url) });
  const [selected, select] = useState<string | undefined>();
  const [report, showReport] = useState(false);
  const data = q.data;
  const saved = data?.campaigns.find((campaign) => campaign.id === selected);
  return (
    <div className="owner-page admin-workspace promotion-workspace">
      <header>
        <h1>Promotions</h1>
        <p>
          Schedule automatic offers or create promo codes for specific outlets, menus, items and
          order channels.
        </p>
      </header>
      <div className="promotion-nav">
        <button
          type="button"
          onClick={() => {
            select(undefined);
            showReport(false);
          }}
        >
          <Plus size={16} /> New campaign
        </button>
        <button type="button" aria-pressed={report} onClick={() => showReport(!report)}>
          <BarChart3 size={16} /> Campaign report
        </button>
      </div>
      {q.isError && <p role="alert">{q.error.message}</p>}
      {!data && !q.isError && <p>Loading campaigns…</p>}
      {data &&
        (report ? (
          <CampaignReport url={url} />
        ) : (
          <div className="promotion-layout">
            <aside className="promotion-card" aria-label="Saved campaigns">
              <h2>Campaigns</h2>
              <button type="button" aria-pressed={!selected} onClick={() => select(undefined)}>
                New campaign
              </button>
              {data.campaigns.map((campaign) => (
                <button
                  type="button"
                  key={campaign.id}
                  aria-pressed={campaign.id === selected}
                  onClick={() => select(campaign.id)}
                >
                  <strong>{campaign.settings.name}</strong>
                  <small>
                    {campaign.settings.enabled ? 'Enabled' : 'Paused'} ·{' '}
                    {campaign.settings.code ?? 'Automatic'} · {campaign.uses} issued
                  </small>
                </button>
              ))}
            </aside>
            <CampaignEditor
              key={(saved?.id ?? 'new') + ':' + (saved?.revision ?? 0)}
              saved={saved}
              data={data}
              url={url}
              onSaved={select}
            />
          </div>
        ))}
    </div>
  );
}

function CampaignEditor({
  saved,
  data,
  url,
  onSaved,
}: {
  saved?: Campaign;
  data: Workspace;
  url: string;
  onSaved: (id: string) => void;
}) {
  const [draft, set] = useState<PromotionCampaign>(saved?.settings ?? blank);
  const [codeMode, setCodeMode] = useState(Boolean(draft.code));
  const [error, setError] = useState('');
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (settings: PromotionCampaign) =>
      ownerApi<{ id: string }>(url + (saved ? '/' + saved.id : ''), {
        method: saved ? 'PUT' : 'POST',
        body: JSON.stringify({ revision: saved?.revision ?? 0, settings }),
      }),
    onSuccess: async (entry) => {
      await client.invalidateQueries({ queryKey: [url] });
      onSaved(entry.id);
    },
  });
  const change = (patch: Partial<PromotionCampaign>) => {
    setError('');
    set({ ...draft, ...patch });
  };
  const cashInput = (label: string, key: 'minimumMinor' | 'maximumMinor' | 'budgetMinor') => (
    <label>
      {label} ({data.baseCurrency})
      <input
        type="number"
        min="0.01"
        step="0.01"
        value={draft[key] === null ? '' : draft[key] / 100}
        onChange={(e) => change({ [key]: minor(e.target.value) })}
      />
    </label>
  );

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const checked = PromotionCampaignSchema.safeParse(draft);
          if (!checked.success) {
            setError(checked.error.issues[0]?.message ?? 'Check campaign details.');
            return;
          }
          save.mutate(checked.data);
        }}
      >
        <Fields title={saved ? 'Campaign details' : 'New campaign'} icon={<Tags size={20} />}>
          <div className="promotion-grid">
            <label>
              Campaign name
              <input
                required
                maxLength={100}
                value={draft.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </label>
            <label>
              Application
              <select
                value={codeMode ? 'code' : 'automatic'}
                onChange={(e) => {
                  setCodeMode(e.target.value === 'code');
                  change({ code: e.target.value === 'code' ? '' : null });
                }}
              >
                <option value="automatic">Automatic</option>
                <option value="code">Requires a promo code</option>
              </select>
            </label>
            {codeMode && (
              <label>
                Promo code
                <input
                  required
                  minLength={3}
                  maxLength={32}
                  value={draft.code ?? ''}
                  placeholder="WEEKEND10"
                  autoComplete="off"
                  onChange={(e) => change({ code: e.target.value.toUpperCase() })}
                />
              </label>
            )}
            <label>
              Discount type
              <select
                value={draft.kind}
                onChange={(e) =>
                  change({ kind: e.target.value as PromotionCampaign['kind'], value: 1000 })
                }
              >
                <option value="percent">Percentage</option>
                <option value="fixed">Fixed amount</option>
              </select>
            </label>
            <label>
              {draft.kind === 'percent' ? 'Percentage (%)' : 'Amount (' + data.baseCurrency + ')'}
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                max={draft.kind === 'percent' ? 100 : undefined}
                value={draft.value ? draft.value / 100 : ''}
                onChange={(e) => change({ value: minor(e.target.value) ?? 0 })}
              />
            </label>
            <label className="promotion-check">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => change({ enabled: e.target.checked })}
              />{' '}
              Enable campaign
            </label>
          </div>
        </Fields>
        <Fields title="Eligibility" icon={<Tags size={19} />}>
          <p>
            Leave a selection empty to include all entries in that group. Selections in different
            groups must all match.
          </p>
          <div className="promotion-grid">
            <Selection
              label="Outlets"
              choices={data.outlets}
              value={draft.outletIds}
              change={(outletIds) => change({ outletIds })}
            />
            <Selection
              label="Menus"
              choices={menus}
              value={draft.menuSections}
              change={(menuSections) =>
                change({ menuSections: menuSections as PromotionCampaign['menuSections'] })
              }
            />
            <Selection
              label="Products"
              choices={data.products}
              value={draft.menuItemIds}
              change={(menuItemIds) => change({ menuItemIds })}
            />
            <Selection
              label="Order channels"
              choices={Object.entries(channels).map(([id, name]) => ({ id, name }))}
              value={draft.channels}
              change={(value) => change({ channels: value as PromoChannel[] })}
            />
          </div>
        </Fields>
        <Fields title="Schedule and limits" icon={<CalendarDays size={20} />}>
          <p>
            Times use {data.timeZone}. A daily window that ends before it starts runs across
            midnight.
          </p>
          <div className="promotion-grid">
            <label>
              Start date and time
              <input
                type="datetime-local"
                value={draft.startsAt ?? ''}
                onChange={(e) => change({ startsAt: e.target.value || null })}
              />
            </label>
            <label>
              End date and time
              <input
                type="datetime-local"
                value={draft.endsAt ?? ''}
                onChange={(e) => change({ endsAt: e.target.value || null })}
              />
            </label>
            <label>
              Daily start
              <input
                type="time"
                value={draft.dailyStart ?? ''}
                onChange={(e) => change({ dailyStart: e.target.value || null })}
              />
            </label>
            <label>
              Daily end
              <input
                type="time"
                value={draft.dailyEnd ?? ''}
                onChange={(e) => change({ dailyEnd: e.target.value || null })}
              />
            </label>
            {cashInput('Minimum eligible subtotal', 'minimumMinor')}
            {cashInput('Maximum discount per order', 'maximumMinor')}
            {cashInput('Total discount budget', 'budgetMinor')}
            <label>
              Redemption limit
              <input
                type="number"
                min="1"
                step="1"
                value={draft.maxUses ?? ''}
                onChange={(e) =>
                  change({ maxUses: e.target.value ? Number(e.target.value) : null })
                }
              />
            </label>
          </div>
          <fieldset>
            <legend>Days of the week</legend>
            <div className="promotion-nav">
              {days.map((day, index) => (
                <label className="promotion-check" key={day}>
                  <input
                    type="checkbox"
                    checked={draft.daysOfWeek.includes(index)}
                    onChange={() => change({ daysOfWeek: toggle(draft.daysOfWeek, index) })}
                  />
                  {day}
                </label>
              ))}
            </div>
          </fieldset>
          {saved && (
            <p>
              {saved.uses} redemptions issued · {money(saved.spentMinor, data.baseCurrency)} in
              discounts
            </p>
          )}
        </Fields>
        <footer className="promotion-nav">
          <button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save campaign'}
          </button>
          {(error || save.error) && <span role="alert">{error || save.error?.message}</span>}
        </footer>
      </form>
      <OfferPreview url={url} draft={draft} data={data} />
    </div>
  );
}

function OfferPreview({
  url,
  draft,
  data,
}: {
  url: string;
  draft: PromotionCampaign;
  data: Workspace;
}) {
  const [outlet, choose] = useState(data.outlets[0]?.id ?? '');
  const products = data.products.filter((p) => p.outlets.includes(outlet));
  const [channel, useChannel] = useState<PromoChannel>('guest_qr');
  const [items, setItems] = useState<{ id: string; quantity: number }[]>([]);
  const preview = useMutation({
    mutationFn: () =>
      ownerApi<Preview>(url + '/preview', {
        method: 'POST',
        body: JSON.stringify({
          outlet,
          channel,
          items,
          settings: PromotionCampaignSchema.parse(draft),
        }),
      }),
  });
  return (
    <Fields title="Preview an order" icon={<Eye size={19} />}>
      <p>Check the offer on current menu prices before saving. Previewing uses no redemptions.</p>
      <div className="promotion-grid">
        <label>
          Preview outlet
          <select
            value={outlet}
            onChange={(e) => {
              choose(e.target.value);
              setItems([]);
              preview.reset();
            }}
          >
            {data.outlets.map((row) => (
              <option value={row.id} key={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Preview channel
          <select
            value={channel}
            onChange={(e) => {
              useChannel(e.target.value as PromoChannel);
              preview.reset();
            }}
          >
            {Object.entries(channels).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Preview products
          <select
            multiple
            size={4}
            value={items.map((i) => i.id)}
            onChange={(e) => {
              setItems(
                Array.from(
                  e.target.selectedOptions,
                  (option) =>
                    items.find((item) => item.id === option.value) ?? {
                      id: option.value,
                      quantity: 1,
                    },
                ),
              );
              preview.reset();
            }}
          >
            {products.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        {items.map((item) => (
          <label key={item.id}>
            {products.find((p) => p.id === item.id)?.name} quantity
            <input
              type="number"
              min="1"
              max="99"
              value={item.quantity}
              onChange={(e) => {
                const quantity = Number(e.target.value);
                setItems(items.map((row) => (row.id === item.id ? { ...row, quantity } : row)));
                preview.reset();
              }}
            />
          </label>
        ))}
      </div>
      <button
        type="button"
        disabled={!items.length || preview.isPending}
        onClick={() => preview.mutate()}
      >
        Preview savings
      </button>
      {preview.error && <p role="alert">{preview.error.message}</p>}
      {preview.data && (
        <p role="status">
          {preview.data.promotion
            ? preview.data.promotion.name +
              ' saves ' +
              money(preview.data.promotion.amountMinor, preview.data.currency)
            : 'This campaign adds no savings to the sample order.'}
          {' · '}Item subtotal {money(preview.data.netMinor, preview.data.currency)}
        </p>
      )}
    </Fields>
  );
}

function CampaignReport({ url }: { url: string }) {
  const [from, start] = useState('');
  const [through, end] = useState('');
  const params = new URLSearchParams({ from, through });
  const report = useQuery({
    queryKey: [url, 'report', from, through],
    queryFn: () => ownerApi<{ rows: ReportRow[]; timeZone: string }>(url + '/report?' + params),
  });
  return (
    <Fields title="Campaign report" icon={<BarChart3 size={20} />}>
      <p>
        Amounts are item subtotals for issued orders. Pending checkouts and reversed orders are
        counted in their own column.
      </p>
      <div className="promotion-grid">
        <label>
          From
          <input type="date" value={from} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          Through
          <input type="date" value={through} onChange={(e) => end(e.target.value)} />
        </label>
      </div>
      {report.error && <p role="alert">{report.error.message}</p>}
      {report.data &&
        (report.data.rows.length ? (
          <div className="promotion-report">
            <table>
              <thead>
                <tr>
                  {[
                    'Campaign',
                    'Outlet',
                    'Channel',
                    'Issued',
                    'Checkout pending or reversed',
                    'List subtotal',
                    'Discounts',
                    'Net subtotal',
                  ].map((name) => (
                    <th scope="col" key={name}>
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.data.rows.map((row) => (
                  <tr key={[row.id, row.name, row.outlet, row.channel, row.currency].join(':')}>
                    <th scope="row">{row.name}</th>
                    <td>{row.outlet}</td>
                    <td>{channels[row.channel]}</td>
                    <td>{row.orders}</td>
                    <td>{row.inactive}</td>
                    <td>{money(row.list, row.currency)}</td>
                    <td>{money(row.discounts, row.currency)}</td>
                    <td>{money(row.net, row.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No campaign redemptions in this period.</p>
        ))}
    </Fields>
  );
}
