import { GuideLibrary } from '@hotelqr/report-ui/guides';
import { People } from '@hotelqr/report-ui/people';
import { DeskTable, Metrics } from './desk-table.js';
import { ShiftBalances, balancePages, useBalanceRights } from '../features/shift-balances.js';
import { Activity, type TradingDay } from './activity.js';
import { ShiftReports } from '../features/shift-reports.js';
import { RoleFrame } from './role-frame.js';
import { useDeskTools } from './desk-tools.js';
import { canSee } from '../lib/portal-policy.js';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { FinanceControl, StockControl } from './control.js';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  Boxes,
  LayoutDashboard,
  ArrowRightLeft,
  PackagePlus,
  PackageMinus,
  ScanLine,
  ShoppingCart,
  ChartColumn,
  Tags,
  ScrollText,
  Scale,
  FileCheck,
  HandCoins,
  Receipt,
  BookMarked,
  Landmark,
  Files,
  Wallet,
  Banknote,
  CalendarCheck,
  Search,
  Bell,
  ChevronRight,
  TriangleAlert,
  Clock,
  Warehouse,
  Building2,
  ClipboardCheck,
  BookOpen,
  type LucideIcon,
} from 'lucide-react';

import { type StaffIdentity } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { pos } from '../desktop/bridge.js';
import { useSkuProperties } from '../lib/sku-properties.js';
import { useControlHotels } from '../lib/hotel-controls.js';
import { storePages } from '../lib/store-pages.js';
import { StoreBoard, StoreEditor, type StoreData } from '../features/store-board.js';
import { AccountRegister } from './account-register.js';
import { FinanceOperations } from '../features/finance/page.js';
import { HotelControls } from '../features/hotel-controls.js';
import { Metric, Graph, Health, Rack, num } from './visuals.js';
import './dashboard.css';

const DailyReview = lazy(async () => ({
  default: (await import('./daily-review.js')).DailyReview,
}));
const FinancialReview = lazy(async () => ({
  default: (await import('./financial-review.js')).FinancialReview,
}));
const InventoryOnboarding = lazy(async () => ({
  default: (await import('./inventory-onboarding.js')).InventoryOnboarding,
}));
const Rollout = lazy(async () => ({ default: (await import('./rollout.js')).Rollout }));
type Props = { user: StaffIdentity; finance: boolean; signOut: () => Promise<void> };
type FinanceScope = {
  properties: { id: string; name: string }[];
  outlets: { id: string; propertyId: string; nameI18n: { en?: string } }[];
};
type Accounts = {
  activity?: TradingDay[];
  hotel: { timeZone: string; baseCurrency: string };
  day: string;
  today: string;
  series: { date: string; sales: number; matched: number }[];
  stats: { id: string; name: string; sales: number; due: number; orders: number }[];
  payments: {
    location: string;
    providerRef?: string | null;
    id: string;
    number: string;
    method: string;
    at: string;
    amount: number;
    settled: number;
    reference: string | null;
    status: string;
    diff: number;
    outlet: string;
  }[];
  openDays: { name: string; date: string }[];
  expenses: { status: string; count: number; amount: number }[];
};
type Document = StoreData['records'][number];
type Entry = {
  id: string;
  ref: string;
  name: string;
  location: string;
  value: string;
  state: string;
  detail: string;
  tone: string;
  open: () => void;
  out: boolean;
};
import { workspaceLabel, type Nav } from './navigation.js';
const accounting = ['accountant', 'manager', 'group_admin', 'property_admin'];
const base = '/api/v1/admin/finance';
const caption = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ');
export function RoleWorkspace(props: Props) {
  const { user, finance } = props,
    sku = useSkuProperties(user.id),
    controls = useControlHotels(user.id);
  const dir = useQuery({
    queryKey: ['finance-workspace', user.id],
    queryFn: () => api<FinanceScope>(base + '/workspace'),
    enabled: finance,
    retry: 1,
    refetchInterval: 60000,
  });
  const route = useRouterState({
    select: (s) => s.location.search as { propertyId?: string; workspaceOutlet?: string },
  });
  const hotel = route.propertyId,
    scope = route.workspaceOutlet;
  const navigate = useNavigate();
  const setScope = (propertyId: string, workspaceOutlet?: string) =>
    void navigate({
      to: finance ? '/accounts' : '/stores',
      search: { propertyId, workspaceOutlet } as never,
    });
  const hotels = (finance ? dir.data?.properties : sku.data?.filter((s) => s.inventory)) || [];
  const property = hotels.find((h) => h.id === hotel) || hotels[0];
  const p = property?.id || '';
  const outlets = dir.data?.outlets.filter((o) => o.propertyId === p) || [];
  const all =
    user.grants?.some(
      (g) => g.propertyId === p && !g.outletId && g.tasks.includes('finance.read'),
    ) ||
    user.roles.some(
      (r) =>
        accounting.includes(r.role) &&
        !r.outletId &&
        (r.propertyId === p || r.role === 'group_admin'),
    );
  const outlet = outlets.find((o) => o.id === scope)?.id || (!all ? outlets[0]?.id : '') || '';
  const query = finance ? dir : sku;
  return (
    <>
      {property && !query.isError && (!finance || all || outlet) ? (
        <Workspace
          key={p + outlet}
          {...props}
          p={p}
          name={property.name}
          outlet={outlet}
          canStock={!sku.isError && !!sku.data?.some((h) => h.id === p && h.inventory)}
          controls={!controls.isError && !!controls.data?.some((h) => h.id === p)}
          selectors={
            <>
              {hotels.length > 1 && (
                <label>
                  Hotel
                  <select
                    className="filter"
                    value={p}
                    onChange={(e) => {
                      setScope(e.target.value);
                    }}
                  >
                    {hotels.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {finance && (
                <label>
                  Outlet
                  <select
                    className="filter"
                    value={outlet}
                    onChange={(e) => setScope(p, e.target.value)}
                  >
                    {all && <option value="">Entire hotel</option>}
                    {outlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.nameI18n.en || o.id}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          }
        />
      ) : (
        <div className="tdx web">
          <main>
            <section className="box">
              <h1>{finance ? 'Accounting' : 'Storekeeping'}</h1>
              <p>
                {query.isPending
                  ? 'Checking access…'
                  : query.isError
                    ? 'Could not load workspace access.'
                    : 'This workspace is outside your assigned access.'}
              </p>
              <Link to="/" search={{ operations: 1 }}>
                Staff home
              </Link>{' '}
              · <button onClick={() => query.refetch()}>Retry</button> ·{' '}
              <button onClick={props.signOut}>Sign out</button>
            </section>
          </main>
        </div>
      )}
    </>
  );
}
function Workspace({
  user,
  finance: f,
  signOut,
  p,
  name,
  outlet,
  canStock,
  controls,
  selectors,
}: Props & {
  p: string;
  name: string;
  outlet: string;
  canStock: boolean;
  controls: boolean;
  selectors: ReactNode;
}) {
  const client = useQueryClient(),
    desk = !!pos;
  const navigate = useNavigate();
  const route = useRouterState({
    select: (s) => s.location.search as { view?: unknown; record?: unknown },
  });
  const page = typeof route.view === 'string' ? route.view : 'home';
  const focus = typeof route.record === 'string' ? route.record : '';
  const panel = [
    'actions',
    'receive',
    'counts',
    'bank',
    'sales',
    'close',
    'search',
    'detail',
    'alerts',
    'scan',
    'balance',
  ].includes(page)
    ? page
    : '';
  const [days, setDays] = useState(7),
    [day, setDay] = useState(''),
    [search, find] = useState(''),
    [tab, filter] = useState(0),
    [index, move] = useState(0),
    [bucket, group] = useState(-1),
    [receiptId, chooseReceipt] = useState('');
  const [editor, edit] = useState<{
    initial?: Record<string, string>;
    doc?: Document;
    form: StoreData['forms'][number];
  }>();
  const path = '/api/v1/staff/sku/' + p + '/stores';
  const stock = useQuery({
    queryKey: ['stores', p, user.id, 'dashboard'],
    queryFn: () => api<StoreData>(path + '?dashboard=1'),
    enabled:
      canStock &&
      (!f ||
        [
          'actions',
          'detail',
          'inventory-onboarding',
          'financial-statements',
          'daily-review',
        ].includes(page) ||
        page === 'control' ||
        !!editor),
    refetchInterval: 60000,
    retry: 1,
    gcTime: 0,
  });
  const params = new URLSearchParams({
    propertyId: p,
    days: String(days),
    ...(outlet && { outletId: outlet }),
    ...(day && { day }),
  });
  const finance = useQuery({
    queryKey: ['accounts', user.id, p, outlet, day, days],
    queryFn: () => api<Accounts>(base + '/dashboard?' + params),
    enabled: f,
    refetchInterval: 60000,
    retry: 1,
    gcTime: 0,
  });
  const launchAccess = useQuery({
    queryKey: ['rollout-access', user.id, p],
    queryFn: () =>
      api<{ visible: boolean; financial: boolean; inventory: boolean }>(
        '/api/v1/staff/hotel-controls/' + p + '/rollout/access',
      ),
    enabled: !outlet,
    retry: false,
  });
  const data = f ? finance : stock;
  const a = finance.isError ? undefined : finance.data,
    s = canStock && !stock.isError ? stock.data : undefined,
    d = s?.dashboard;
  const go = (id: string, record?: string, incurred?: string) => {
    find('');
    void navigate({
      to: f ? '/accounts' : '/stores',
      search: {
        propertyId: p,
        workspaceOutlet: outlet || undefined,
        view: id,
        record,
        incurred,
      } as never,
    });
  };
  const open = go;
  useEffect(() => {
    edit(undefined);
    find('');
  }, [page, focus]);
  const form = (form: StoreData['forms'][number], doc?: Document) => {
    edit({ form, doc });
  };
  const docs = (s?.records || [])
      .slice()
      .sort(
        (x, y) =>
          Number(y.late) - Number(x.late) ||
          Number(!!y.actions.length) - Number(!!x.actions.length) ||
          x.date.localeCompare(y.date),
      ),
    products = new Map(s?.products.map((i) => [i.id, i]));
  const amount = (n: number) =>
    new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: a?.hotel.baseCurrency || 'NGN',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(n / 100);
  const sum = (key: 'sales' | 'due') => a?.stats.reduce((v, r) => v + r[key], 0) || 0;
  const payments = a?.payments || [],
    unmatched = payments.filter((t) => t.status !== 'Matched');
  const match = a?.series.at(-1)?.matched || 0;
  const health = d?.health || [],
    bands = [
      health.filter((h) => !h.low && h.free > 0),
      health.filter((h) => h.low && h.free > 0),
      health.filter((h) => h.free <= 0),
    ];
  const alerts = [...bands[2]!, ...bands[1]!];
  const progress = d?.binProgress.find((b) => b.total > b.done) || d?.binProgress[0];
  const cycle =
    docs.find((r) => r.id === progress?.document) ||
    docs.find((r) => r.open && /Count|Round|Stocktake/.test(r.kind));
  const date = a?.day || s?.today;
  const series = f
    ? (a?.series || []).map((t) => ({ date: t.date, first: t.sales, second: t.matched }))
    : Array.from({ length: days }, (_, i) => {
        const date = new Date(Date.parse(s?.today || '2000-01-01') - (days - 1 - i) * 86400000)
          .toISOString()
          .slice(0, 10);
        const row = d?.movement?.find((m) => m.day === date);
        return { date, first: row?.received || 0, second: row?.issued || 0 };
      });
  const inspect = (id: string) => {
    go('detail', id);
  };
  const rows: Entry[] = f
    ? payments.map((t) => ({
        id: t.id,
        ref: t.number,
        name: t.method === 'manual_pos' ? 'Manual POS' : caption(t.method),
        location: t.outlet,
        value: amount(t.amount),
        state: t.status,
        detail: t.reference || '',
        tone: t.status === 'Matched' ? 'good' : t.status === 'Review' ? 'danger' : 'warning',
        open: () => inspect(t.id),
        out: t.status === 'Matched',
      }))
    : docs
        .filter((r) => r.open)
        .map((r) => ({
          id: r.id,
          ref: r.ref,
          name: caption(r.kind),
          location: r.location,
          value: r.details.quantity || r.details.qty || r.product || '—',
          state: r.state,
          detail: r.product,
          tone: r.late ? 'danger' : r.actions.length ? 'warning' : 'good',
          open: () => inspect(r.id),
          out: /Issue|Shipment|Dispatch|Transfer|Pick|Request/.test(r.kind),
        }));
  const visible = rows.filter(
    (r) =>
      !tab ||
      (f
        ? tab === 2
          ? r.out
          : !r.out
        : tab === 2
          ? r.out
          : /Order|Intake|Receipt|Receive|Unload|Return/.test(r.name)),
  );
  const start = index < visible.length ? index : 0;
  const selectedReceipt =
    payments.find(
      (t) => t.id === receiptId && visible.slice(start, start + 6).some((row) => row.id === t.id),
    ) ?? payments.find((t) => t.id === visible[start]?.id);
  const payment = payments.find((x) => x.id === focus),
    doc = docs.find((x) => x.id === focus);
  const books =
    canStock &&
    !outlet &&
    user.roles.some(
      (r) =>
        r.propertyId === p &&
        !r.outletId &&
        ['accountant', 'group_admin', 'property_admin'].includes(r.role),
    );
  const registers: Nav[] = books
    ? [
        ['Payables', 'Payables', Receipt],
        ['Journal', 'Journal', BookMarked],
        ['Trial balance', 'Trial balance', Scale],
        ['Supplier statements', 'Supplier statements', ScrollText],
        ['Petty cash', 'Petty cash', HandCoins],
        ['Accounting entries', 'Accounting entries', BookOpen],
        ['Valuation', 'Inventory valuation', Boxes],
        ['Asset values', 'Assets', Warehouse],
        ['Pending', 'Pending approvals', ClipboardCheck],
      ]
    : [];
  const balanceRights = useBalanceRights(p);
  const financeNav: Nav[] = [
    ['sales', 'Sales', Banknote],
    ['staff-shifts', 'Staff shifts', Clock],
    ['bank', 'Banking', Landmark],
    ...registers.slice(0, 1),
    ['expenses', 'Expenses', Files],
    ['cash', 'Cash desk', Wallet],
    ['planning', 'Budgets', ChartColumn],
    ['close', 'Review close', CalendarCheck],
    ...(!outlet &&
    user.roles.some(
      (r) =>
        r.propertyId === p &&
        !r.outletId &&
        ['accountant', 'property_admin', 'group_admin'].includes(r.role),
    )
      ? [['distributions', 'Paystack approvals', FileCheck] as Nav]
      : []),
    ...(user.roles.some(
      (r) => r.role === 'group_admin' || (r.propertyId === p && r.role === 'property_admin'),
    )
      ? [['setup', 'Categories & suppliers', Tags] as Nav]
      : []),
    ...registers.slice(1),
    ['overview', 'Finance reports', ChartColumn],
  ];
  const receiving = /^(Intake|Receive|Unload|Deliver|Accept|Inspect)$/;
  const canReceive =
    !d?.blind &&
    (s?.forms.some((t) => receiving.test(t.action)) ||
      docs.some((doc) => doc.actions.some((t) => receiving.test(t.action))));
  const storeNav: Nav[] = [
    ['scan', 'Scan SKU', ScanLine],
    ['alerts', 'Stock alerts', TriangleAlert],
    ['levels', 'Inventory', Boxes],
    ['movements', 'Movements', ArrowRightLeft],
    ...(canReceive ? [['receive', 'Receive', PackagePlus] as Nav] : []),
    ['counts', 'Counts', ScanLine],
    ['purchasing', 'Purchases', ShoppingCart],
    ['reports', 'Reports', ChartColumn],
    ['documents', 'Documents', Files],
    ['shifts', 'Handovers', Clock],
    ['setup', 'Setup', Warehouse],
  ];
  const native = user.roles.some(
    (r) => accounting.includes(r.role) && (r.role === 'group_admin' || r.propertyId === p),
  );
  const duty = useQuery({
    queryKey: ['desk-duty', user.id, p],
    queryFn: () =>
      api<{ state: string; zone: string; shift: { startsAt: string; endsAt: string } | null }>(
        '/api/v1/staff/properties/' + p + '/shift-duty',
      ),
    refetchInterval: 60000,
    retry: false,
    enabled: user.roles.some((r) => r.propertyId === p),
  });
  const shift = duty.data?.state === 'active' ? duty.data.shift : null;
  const stamp = (iso: string) =>
    new Date(iso).toLocaleString('en-GB', {
      timeZone: duty.data?.zone,
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  const allowed = f
    ? user.roles.some(
        (r) =>
          r.propertyId === p &&
          ['accountant', 'group_admin', 'property_admin'].includes(r.role) &&
          (!r.outletId || r.outletId === outlet),
      )
    : !!d && !d.blind;
  const tools = useDeskTools(
    p,
    user,
    f,
    outlet,
    page,
    go,
    !f && (!d || !!d.blind),
    a?.day || '',
    focus,
  );
  const label = workspaceLabel(user.roles, p, f);
  const management = label === 'Hotel Manager';
  const nav: Nav[] = [
    [
      'home',
      management ? 'Management dashboard' : f ? 'Accounts dashboard' : 'Stores dashboard',
      LayoutDashboard,
    ],
    ...balancePages
      .filter(([, , , view]) =>
        view === 'mine'
          ? balanceRights?.mine
          : view === 'verify'
            ? balanceRights?.verify
            : balanceRights?.team,
      )
      .map(([id, label, icon]): Nav => [id, label, icon]),
    ...(!outlet && launchAccess.data?.financial
      ? [['daily-review', 'Daily reconciliation', CalendarCheck] as Nav]
      : []),
    ...(!outlet && launchAccess.data?.inventory
      ? [['inventory-onboarding', 'Inventory onboarding', Boxes] as Nav]
      : []),
    ...(!outlet && launchAccess.data?.visible
      ? [['rollout', 'Parallel operations', CalendarCheck] as Nav]
      : []),
    ...(!outlet && launchAccess.data?.financial
      ? [['financial-statements', 'Financial statements', FileCheck] as Nav]
      : []),
    ...(!outlet && launchAccess.data?.financial
      ? [['certification', 'Opening certification', FileCheck] as Nav]
      : []),
    ['search', f ? 'Find receipts' : 'Find stock & documents', Search],
    ...(allowed
      ? [['control', f ? 'Financial control' : 'Stock planning', ClipboardCheck] as Nav]
      : []),
    ...(f
      ? financeNav.filter(
          ([id]) => native || !['cash', 'planning', 'expenses', 'overview'].includes(id),
        )
      : !d
        ? []
        : d.blind
          ? storeNav.filter(([id]) => ['counts', 'documents'].includes(id))
          : storeNav),
    ...(controls && (f || (d && !d.blind))
      ? [['controls', 'Hotel controls', BookOpen] as Nav]
      : []),
    ...((f ? books : !!s?.forms.length)
      ? [['actions', f ? 'Accounting forms' : 'New document', Files] as Nav]
      : []),
    ['guides', 'Guide library', BookOpen] as Nav,
    ['people', 'People & Payroll', BookOpen] as Nav,
    ...tools.pages,
  ];
  const run = go;
  const shortcuts = (e: KeyboardEvent) => {
    if (
      e.defaultPrevented ||
      editor ||
      document.querySelector('dialog[open]') ||
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement
    )
      return;
    const id =
      e.key === 'F2'
        ? f
          ? 'bank'
          : 'scan'
        : e.key === 'F4' && !e.altKey
          ? f
            ? 'close'
            : 'receive'
          : '';
    if (id && nav.some(([key]) => key === id)) {
      e.preventDefault();
      open(id);
    }
  };
  useEffect(() => {
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  });
  const shell = 'tdx web' + (f ? ' fin' : '');
  const title = f ? 'Accounts' : 'Stores';
  const register = registers.find(([id]) => id === page);
  const current = storePages.find((t) => t.id === page);
  const editorPanel = editor && s && (
    <main className="staff-page ops-workspace stock-board">
      <StoreEditor
        data={s}
        doc={editor.doc}
        initial={editor.initial}
        path={path}
        form={editor.form}
        close={() => edit(undefined)}
        saved={() => {
          edit(undefined);
          void client.invalidateQueries({ queryKey: ['inventory-onboarding', p] });
          void client.invalidateQueries({ queryKey: ['statements', p] });
          void client.invalidateQueries({ queryKey: ['trade-control'] });
          void client.invalidateQueries({ queryKey: ['stores', p] });
          void data.refetch();
        }}
      />
    </main>
  );
  const actions = {
    data: s,
    go,
    launch: (key: string, initial?: Record<string, string>) => {
      const form = s?.forms.find((t) => t.action === key);
      if (form) edit({ form, initial });
    },
  };
  const currentLabel = nav.find(([id]) => id === page)?.[1];
  const permitted =
    !!currentLabel || page === 'detail' || (page === 'balance' && !f && !!d && !d.blind);
  const frame = (body: ReactNode) => (
    <RoleFrame
      finance={f}
      property={p}
      hotel={name}
      user={user}
      signOut={signOut}
      go={go}
      page={page}
      title={
        currentLabel ||
        (page === 'detail' ? 'Record details' : page === 'balance' ? 'Stock balances' : title)
      }
      nav={nav}
      unread={tools.unread}
      other={f ? canStock : canSee(user, '/accounts', p)}
      tools={
        <div className="workbar">
          <div className="workbar-title">
            <span>{f ? <Building2 /> : <Warehouse />}</span>
            <div>
              <strong>{label}</strong>
              <small>{shift ? 'Shift ends ' + stamp(shift.endsAt) : name}</small>
            </div>
          </div>
          <div className="workbar-tools">
            {selectors}
            {f &&
              !tools.content &&
              !register &&
              ['sales', 'bank', 'close', 'search', 'overview', 'expenses', 'detail'].includes(
                page,
              ) && (
                <label>
                  Report date
                  <input type="date" value={date || ''} onChange={(e) => setDay(e.target.value)} />
                </label>
              )}
            <button
              type="button"
              onClick={() => go('search')}
              title={f ? 'Find receipts' : 'Find stock & documents'}
            >
              <Search />
              <span>{f ? 'Receipts' : 'Find stock'}</span>
            </button>
            {((d && !d.blind) || f) && (
              <button
                type="button"
                title={f ? 'Review unmatched receipts' : 'Stock alerts'}
                onClick={() => go(f ? 'bank' : 'alerts')}
              >
                <Bell />
                <span>{f ? 'Review' : 'Alerts'}</span>
                <b>{f ? unmatched.length : alerts.length}</b>
              </button>
            )}
          </div>
        </div>
      }
    >
      <Suspense fallback={<p role="status">Loading workspace…</p>}>{body}</Suspense>
    </RoleFrame>
  );
  if (!permitted)
    return frame(
      <main className="staff-page">
        <p>
          {data.isPending ? 'Checking access…' : 'This page is unavailable for the selected scope.'}
        </p>
        <button onClick={() => go('home')}>Return to dashboard</button>
      </main>,
    );
  if (page === 'guides') return frame(<GuideLibrary key={p + user.id} property={p} api={api} />);
  if (page === 'people') return frame(<People key={p + user.id} property={p} api={api} />);
  if (page === 'daily-review')
    return frame(
      <>
        <DailyReview
          p={p}
          key={p + user.id}
          user={user.id}
          go={go}
          match={
            s?.forms.some((t) => t.action === 'BankBatch')
              ? (initial) => actions.launch('BankBatch', initial)
              : undefined
          }
        />
        {editorPanel}
      </>,
    );
  if (page === 'financial-statements')
    return frame(
      <>
        <FinancialReview
          key={p + user.id + focus}
          user={user.id}
          p={p}
          week={focus}
          match={
            s?.forms.some((t) => t.action === 'BankBatch')
              ? (initial) => actions.launch('BankBatch', initial)
              : undefined
          }
        />
        {editorPanel}
      </>,
    );
  if (page === 'inventory-onboarding')
    return frame(
      <>
        <InventoryOnboarding
          key={p + user.id}
          user={user.id}
          p={p}
          canConfigure={canSee(user, '/duty-stock', p)}
          {...actions}
        />
        {editorPanel}
      </>,
    );
  if (page === 'rollout' || page === 'certification')
    return frame(
      <Rollout
        go={go}
        approval={page === 'certification'}
        key={p + user.id + page}
        p={p}
        user={user.id}
        finance={f}
      />,
    );
  if (tools.content)
    return frame(
      <div key={page} className="role-section">
        {tools.content}
      </div>,
    );
  if (page !== 'home' && !panel)
    return frame(
      <div className="role-section" key={page}>
        {balancePages.some(([id]) => page === id) ? (
          <ShiftBalances key={p + page + outlet} page={page} property={p} outlet={outlet} />
        ) : page === 'staff-shifts' && f ? (
          <ShiftReports
            initialId={focus}
            key={focus + outlet}
            property={p}
            outlet={outlet}
            initialFrom={a?.activity?.[0]?.date}
            initialTo={a?.day}
          />
        ) : page === 'control' && allowed ? (
          <>
            {f ? (
              a ? (
                <FinanceControl
                  url={
                    base +
                    '/dashboard?control=1&propertyId=' +
                    p +
                    (outlet ? '&outletId=' + outlet : '')
                  }
                  user={user.id}
                  day={a.day}
                  receipts={a.payments}
                  actions={actions}
                  controls={controls && books}
                  close={
                    <section>
                      <h3>Daily closing</h3>
                      <p>
                        {a.day} ·{' '}
                        {a.payments.filter((t) => t.diff !== 0 || t.status === 'Review').length}{' '}
                        payments to review · {a.openDays.length} open business days
                      </p>
                      {a.openDays.map((o) => (
                        <div key={o.name + o.date}>
                          {o.date} · {o.name}
                        </div>
                      ))}
                      <button onClick={() => go('cash')}>Review tills and reconcile</button>
                    </section>
                  }
                />
              ) : (
                <p>Financial dashboard unavailable</p>
              )
            ) : (
              <StockControl actions={actions} />
            )}
            {editorPanel}
          </>
        ) : page === 'controls' && controls ? (
          <main className="staff-page ops-workspace hctrl">
            <HotelControls hotel={p} user={user.id} initialArea="Accounts" />
          </main>
        ) : f && !register && page !== 'controls' && financeNav.some(([id]) => id === page) ? (
          <FinanceOperations
            openPage={go}
            hotel={p}
            initialOutlet={outlet}
            initialTab={page}
            initialDate={a?.day}
          />
        ) : register && books ? (
          <AccountRegister
            path={path}
            id={register[0]}
            title={register[1]}
            user={user.id}
            day={a?.today || ''}
            go={go}
          />
        ) : current && canStock ? (
          <main className="staff-page ops-workspace stock-board" data-store={current.id}>
            <StoreBoard id={p} user={user.id} page={current} />
          </main>
        ) : (
          <p>Access unavailable</p>
        )}
      </div>,
    );
  const viewBand = (i: number) => {
    group(i);
    open('balance');
  };
  const line = (name: string, detail: string, Icon: LucideIcon, action: () => void, key = name) => (
    <button key={key} className="row" onClick={action}>
      <span className="ico">
        <Icon />
      </span>
      <span className="grow">
        <b>{name}</b>
        <small>{detail}</small>
      </span>
      <ChevronRight />
    </button>
  );
  const closeChecks = (
    <>
      {line('Bank reconciliation', unmatched.length + ' receipts to check', Landmark, () =>
        open('bank'),
      )}
      {native &&
        line('Cash handover', a?.openDays.length + ' open outlet days · current', Wallet, () =>
          go('cash'),
        )}
      {native &&
        line(
          'Expenses',
          a?.expenses.map((e) => e.count + ' ' + e.status).join(' · ') ||
            'No expenses on this date',
          Files,
          () => go('expenses'),
        )}
      {line('Sales register', amount(sum('due')) + ' due on delivered sales', Banknote, () =>
        open('sales'),
      )}
    </>
  );
  const queue = (
    <section className="box tablebox">
      <div className="head">
        <h2>{f ? 'Review queue' : 'Today’s tasks'}</h2>
        <div className="tabs">
          {['All ' + rows.length, ...(f ? ['Review', 'Matched'] : ['Inbound', 'Outbound'])].map(
            (n, i) => (
              <button
                key={i}
                className={tab === i ? 'on' : ''}
                onClick={() => {
                  filter(i);
                  move(0);
                }}
              >
                {n}
              </button>
            ),
          )}
        </div>
      </div>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              {[
                'Reference',
                f ? 'Method' : 'Document',
                'Location',
                f ? 'Amount' : 'Qty / item',
                'Status',
                '',
              ].map((n) => (
                <th key={n}>{n}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.slice(start, start + 6).map((r) => (
              <tr
                key={r.id}
                tabIndex={0}
                aria-selected={f ? r.id === selectedReceipt?.id : undefined}
                onClick={f ? () => chooseReceipt(r.id) : r.open}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  if (f) chooseReceipt(r.id);
                  else r.open();
                }}
              >
                <td className="id" title={r.ref}>
                  {r.ref}
                </td>
                <td>
                  <b>{r.name}</b>
                </td>
                <td>{r.location}</td>
                <td className="price">{r.value}</td>
                <td>
                  <span className={'tag ' + r.tone}>
                    <i className="dot" />
                    {r.state}
                  </span>
                </td>
                <td>
                  {f ? (
                    <button
                      type="button"
                      aria-label={'Open ' + r.ref}
                      onKeyDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        r.open();
                      }}
                    >
                      <ChevronRight />
                    </button>
                  ) : (
                    <ChevronRight />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!visible.length && (
        <p className="empty">
          {f ? 'No receipts in this view.' : 'No open documents in this view.'}
        </p>
      )}
      <div className="info between">
        <small>
          {visible.length ? start + 1 : 0}–{Math.min(start + 6, visible.length)} of {visible.length}
        </small>
        {visible.length > 6 && (
          <>
            <button disabled={!start} onClick={() => move(start - 6)}>
              Previous
            </button>
            <button disabled={start + 6 >= visible.length} onClick={() => move(start + 6)}>
              Next
            </button>
          </>
        )}
        <button className="link" onClick={() => (f ? open('bank') : go('documents'))}>
          {f ? 'Review' : 'All documents'} ↗
        </button>
      </div>
    </section>
  );
  const count = (
    <section className="box cycle">
      <div className="head">
        <h2>Cycle count</h2>
        <span className="tag good">{cycle?.ref || 'Inventory'}</span>
      </div>
      {progress?.total ? (
        <Rack done={progress.done} total={progress.total} />
      ) : (
        <p className="empty">
          {cycle ? cycle.product + ' · ' + cycle.state : 'No bin count in progress.'}
        </p>
      )}
      <button className="primary full" onClick={() => (cycle ? inspect(cycle.id) : open('counts'))}>
        <ScanLine />
        {cycle ? 'Continue count' : 'Count workspace'}
      </button>
    </section>
  );
  const bank = selectedReceipt ? (
    <section className="box match">
      <div className="head">
        <h2>Match details</h2>
        <Landmark size={18} />
      </div>
      <div className="rec">
        <div className="between">
          <b>{selectedReceipt.number}</b>
          <span className={'tag ' + (selectedReceipt.status === 'Matched' ? 'good' : 'warning')}>
            {selectedReceipt.status}
          </span>
        </div>
        <h3>{selectedReceipt.outlet}</h3>
        <small>
          {caption(selectedReceipt.method)} · {a?.day}
        </small>
      </div>
      <div className="finline between">
        Gross amount<b>{amount(selectedReceipt.amount)}</b>
      </div>
      <div className="finline between">
        Matched amount<b>{amount(selectedReceipt.settled)}</b>
      </div>
      <div className="finline between">
        Difference<b>{amount(selectedReceipt.diff)}</b>
      </div>
      <button className="primary full" onClick={() => inspect(selectedReceipt.id)}>
        Review match
      </button>
    </section>
  ) : (
    <section className="box match">
      <div className="head">
        <h2>Receipt matching</h2>
        <Landmark size={20} />
      </div>
      <div className="rec">
        <h3>Matched amount</h3>
        <div className="number">{amount(match)}</div>
      </div>
      {['Matched', 'Partial', 'Unmatched', 'Review'].map((n) => (
        <div className="finline between" key={n}>
          {n}
          <b>{payments.filter((t) => t.status === n).length}</b>
        </div>
      ))}
      <button className="primary full" onClick={() => open('bank')}>
        Review matches
      </button>
    </section>
  );
  const stockAlerts = alerts.slice(0, 3).map((h) => ({
    title: products.get(h.item)?.name || h.item,
    detail: h.location + ' · ' + num(h.free) + ' available',
    action: () => viewBand(h.free <= 0 ? 2 : 1),
  }));
  const notifications = f
    ? unmatched.slice(0, 3).map((t) => ({
        title: t.number,
        detail: t.status + ' · ' + amount(t.diff),
        action: () => inspect(t.id),
      }))
    : stockAlerts;
  const pattern =
    panel === 'counts'
      ? /Count|Stocktake|Round|Recount/i
      : panel === 'receive'
        ? receiving
        : f
          ? /Bank|Settlement|Payment|Invoice|Vendor|Supplier|Payable|Ledger|Journal|Clos|Cash|Credit|Bill|Deposit|Post|Match|Reconcile|Expense|Tax|Allocat|Account|Entry|GuestAdvance|Company|SpreadCost|Period|Petty|StatementCase/i
          : /.*/;
  const options =
    s?.forms.filter((t) =>
      pattern.test(panel === 'receive' ? t.action : t.action + ' ' + t.label),
    ) || [];
  const tasks = docs.flatMap((r) =>
    r.actions
      .filter(
        (t) =>
          (f && pattern.test(r.kind)) ||
          pattern.test(panel === 'receive' ? t.action : t.action + ' ' + t.label),
      )
      .map((t) => ({ t, r })),
  );
  const has = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase());
  const results = rows.filter((r) =>
    has([r.ref, r.name, r.location, r.state, r.detail, r.value].join(' ')),
  );
  const bankRows = [...results.filter((r) => !r.out), ...results.filter((r) => r.out)];
  const recordTable = (items: Entry[]) => (
    <DeskTable
      label={f ? 'Receipts' : 'Documents'}
      headers={[
        f ? 'Receipt' : 'Document',
        f ? 'Method' : 'Type',
        'Outlet',
        'Status',
        f ? 'Amount' : 'Quantity',
      ]}
      numeric={[4]}
      rows={items.map((r) => ({
        key: r.id,
        cells: [
          <button className="ws-link" onClick={r.open}>
            {r.ref}
          </button>,
          r.name,
          r.location,
          <span className={'ws-tag ' + (r.out ? 'good' : 'watch')}>{r.state}</span>,
          r.value,
        ],
      }))}
    />
  );
  const hits =
    s?.products.filter(
      (i) =>
        !!search.trim() &&
        (has(i.name + ' ' + i.sku) || d?.codes?.some((c) => c.item === i.id && has(c.code))),
    ) || [];
  const panelTitles: Record<string, string> = {
    search: f ? 'Find receipts' : 'Find stock & documents',
    scan: 'Scan SKU',
    detail: doc?.ref || payment?.number || 'Record',
    balance: 'Stock by location',
    actions: f ? 'Finance documents' : 'New document',
    receive: 'Receive goods',
    counts: 'Stock counts',
    bank: 'Bank reconciliation',
    sales: 'Sales by outlet',
    close: 'Review close',
    alerts: 'Stock alerts',
  };
  return frame(
    <>
      <div className={shell}>
        {!panel && (
          <main>
            <div className="hero">
              <div>
                <div className="eyebrow">
                  {f ? <Building2 /> : <Warehouse />}
                  <span className="place">{outlet ? a?.stats[0]?.name || 'Outlet' : name}</span>
                  <i>/</i>
                  {date || title}
                  {shift && <span className="opt"> · Shift ends {stamp(shift.endsAt)}</span>}
                </div>
                <h1>
                  {f
                    ? management
                      ? 'Management overview'
                      : 'Accounts overview'
                    : 'Store overview'}
                </h1>
              </div>
              <div className="between tools">
                {f ? (
                  <input
                    type="date"
                    className="filter"
                    aria-label="Report date"
                    value={date || ''}
                    onChange={(e) => setDay(e.target.value)}
                  />
                ) : (
                  !d?.blind && (
                    <button className="secondary" onClick={() => open(f ? 'bank' : 'scan')}>
                      <ScanLine />
                      {f ? 'Match receipts' : 'Scan SKU'}
                      {desk && <kbd>F2</kbd>}
                    </button>
                  )
                )}
                {(f || canReceive) && (
                  <button className="primary" onClick={() => open(f ? 'close' : 'receive')}>
                    {f ? <ClipboardCheck /> : <PackagePlus />}
                    {f ? 'Review close' : 'Receive goods'}
                    {desk && <kbd>F4</kbd>}
                  </button>
                )}
              </div>
            </div>
            {data.isError || !date ? (
              <section className="box" role="status">
                {data.isPending ? 'Loading records…' : 'Unable to load records for this scope.'}{' '}
                <button className="secondary" onClick={() => data.refetch()}>
                  Retry
                </button>
              </section>
            ) : (
              <>
                {d?.blind ? (
                  <section className="box">
                    Blind count · Only assigned count documents are visible.
                  </section>
                ) : (
                  <>
                    <div className="metrics">
                      {f ? (
                        <>
                          <Metric
                            name="Delivered sales"
                            value={amount(sum('sales'))}
                            detail="By supplying outlet"
                            Icon={ChartColumn}
                            action={() => open('sales')}
                            values={series.map((r) => r.first)}
                          />
                          <Metric
                            name="Batch total"
                            value={amount(payments.reduce((n, t) => n + t.amount, 0))}
                            detail={payments.length + ' receipts'}
                            Icon={Landmark}
                            action={() => open('bank')}
                            values={a?.activity?.map((x) =>
                              x.outlets.reduce((n, t) => n + t.receipts, 0),
                            )}
                          />
                          <Metric
                            name="Matched receipts"
                            value={amount(match)}
                            detail={payments.length + ' receipts'}
                            Icon={Wallet}
                            action={() => open('bank')}
                            values={series.map((r) => r.second)}
                          />
                          <Metric
                            name="Outstanding"
                            value={amount(sum('due'))}
                            detail="On these sales"
                            values={a?.activity?.map((x) =>
                              x.outlets.reduce((n, t) => n + t.due, 0),
                            )}
                            Icon={Clock}
                            tone="warning"
                            action={() => open('sales')}
                          />
                          <Metric
                            name="To reconcile"
                            value={String(unmatched.length)}
                            detail="Receipts for review"
                            values={a?.activity?.map((x) =>
                              x.outlets.reduce((n, t) => n + t.review, 0),
                            )}
                            tone="danger"
                            Icon={Files}
                            action={() => open('bank')}
                          />
                        </>
                      ) : (
                        <>
                          <Metric
                            name="Tracked SKUs"
                            value={num(
                              s?.products.filter((t) => t.tracked && t.active).length || 0,
                            )}
                            detail={health.length + ' stock positions'}
                            Icon={Boxes}
                            action={() => go('levels')}
                          />
                          <Metric
                            name="Inbound lines"
                            value={num(series.at(-1)?.first || 0)}
                            detail="Received today"
                            Icon={PackagePlus}
                            values={series.map((r) => r.first)}
                            action={() => go('movements')}
                          />
                          <Metric
                            name="Outbound lines"
                            value={num(series.at(-1)?.second || 0)}
                            detail="Issued today"
                            Icon={PackageMinus}
                            values={series.map((r) => r.second)}
                            action={() => go('movements')}
                          />
                          <Metric
                            name="Low or empty"
                            value={num(alerts.length)}
                            detail={bands[2]!.length + ' out of stock'}
                            Icon={TriangleAlert}
                            tone="warning"
                            action={() => open('alerts')}
                          />
                        </>
                      )}
                    </div>
                  </>
                )}
                {!f && !d?.blind && !health.length && (
                  <div className="box between">
                    <span>
                      No tracked balances in this scope. Review locations and opening balances.
                    </span>
                    <button className="secondary" onClick={() => go('setup')}>
                      Setup checks
                    </button>
                  </div>
                )}
                {!d?.blind && (
                  <div className="panels">
                    <Graph
                      series={series}
                      finance={f}
                      setDays={setDays}
                      currency={a?.hotel.baseCurrency || ''}
                    />
                    {f ? (
                      <section className="box">
                        <div className="head">
                          <h2>Revenue by outlet</h2>
                          <button className="link" onClick={() => open('sales')}>
                            Details ↗
                          </button>
                        </div>
                        <div className="hbars">
                          {a?.stats
                            .slice()
                            .sort((x, y) => y.sales - x.sales)
                            .map((t, i) => (
                              <button key={t.id} onClick={() => open('sales')}>
                                {t.name}
                                <span className="price">{amount(t.sales)}</span>
                                <span className="bar">
                                  <i
                                    style={{
                                      width:
                                        (Math.max(0, t.sales) /
                                          Math.max(1, ...a.stats.map((x) => x.sales))) *
                                          100 +
                                        '%',
                                      opacity: Math.max(0.48, 1 - i * 0.085),
                                    }}
                                  />
                                </span>
                              </button>
                            ))}
                        </div>
                      </section>
                    ) : (
                      <Health amounts={bands.map((b) => b.length)} view={viewBand} />
                    )}
                  </div>
                )}
                <div className="panels">
                  {queue}
                  {f ? (
                    <>
                      {bank}
                      <section className="box">
                        <div className="head">
                          <h2>Day close</h2>
                          <button className="link" onClick={() => open('close')}>
                            Checklist ↗
                          </button>
                        </div>
                        {closeChecks}
                        {nav.some(([id]) => id === 'transactions') &&
                          line(
                            'Order reconciliation',
                            'Check paid tickets still marked placed',
                            Receipt,
                            () => go('transactions'),
                          )}
                      </section>
                    </>
                  ) : (
                    count
                  )}
                </div>
                {!d?.blind && (
                  <section className="box bottom">
                    <div>
                      <h3>{f ? 'Close checks' : 'Priority items'}</h3>
                      <button className="link" onClick={() => open(f ? 'bank' : 'alerts')}>
                        Review all ↗
                      </button>
                    </div>
                    {notifications.map((t, i) => (
                      <button key={i} onClick={t.action}>
                        <span className="grow">
                          <b>{t.title}</b>
                          <small>{t.detail}</small>
                        </span>
                        <ChevronRight />
                      </button>
                    ))}
                    {!notifications.length && <small>No alerts in this view</small>}
                  </section>
                )}
                {f && !!a?.activity?.length && (
                  <>
                    <Activity
                      days={a.activity}
                      period={setDays}
                      property={p}
                      user={user.id}
                      outlet={outlet}
                      zone={a.hotel.timeZone}
                      currency={a.hotel.baseCurrency}
                      amount={amount}
                      shifts={(id) => go('staff-shifts', id)}
                      select={setDay}
                    />
                  </>
                )}
              </>
            )}
          </main>
        )}
        {panel && (
          <main className="desk-page" data-view={panel} key={panel}>
            <div className="head">
              <h1>{panelTitles[panel] || title}</h1>
            </div>
            <section className="box desk-records">
              {data.isError ? (
                <p role="alert">
                  Could not load records. <button onClick={() => data.refetch()}>Retry</button>
                </p>
              ) : data.isPending ? (
                <p>Loading records…</p>
              ) : (
                <>
                  {[
                    'scan',
                    'search',
                    'actions',
                    'counts',
                    'receive',
                    'bank',
                    'balance',
                    'alerts',
                  ].includes(panel) && (
                    <input
                      autoFocus
                      className="filter finder"
                      type="search"
                      aria-label="Filter records"
                      placeholder={
                        panel === 'scan'
                          ? 'Scan barcode or enter SKU / name'
                          : f
                            ? 'Search receipt, outlet, payment method or reference'
                            : 'Filter records and actions'
                      }
                      value={search}
                      onChange={(e) => find(e.target.value)}
                    />
                  )}
                  {panel === 'search' && (
                    <>
                      <h3>
                        {f ? 'Receipts' : 'Documents'} · {results.length}
                      </h3>
                      {recordTable(results)}
                      <h3>Quick links</h3>
                      <div className="ws-shortcuts">
                        {nav
                          .filter(([id, n]) => id !== 'search' && has(n))
                          .map(([id, n, I]) => line(n, '', I, () => run(id)))}
                      </div>
                    </>
                  )}
                  {(panel === 'search' || panel === 'scan') && (
                    <>
                      {hits.map((i) =>
                        line(
                          i.name,
                          i.sku +
                            ' · ' +
                            (health
                              .filter((h) => h.item === i.id)
                              .map((h) => h.location + ' ' + h.free + ' ' + i.unit)
                              .join(', ') || 'No visible balance'),
                          Boxes,
                          () => {
                            go('balance', i.id);
                            group(-1);
                          },
                          i.id,
                        ),
                      )}
                      {panel === 'scan' &&
                        search &&
                        !hits.length &&
                        !rows.some((r) =>
                          has([r.ref, r.name, r.location, r.state, r.detail].join(' ')),
                        ) && <p>No matching record.</p>}
                    </>
                  )}
                  {(panel === 'balance' || panel === 'alerts') && (
                    <>
                      {(panel === 'alerts' ? alerts : bands[bucket] || health)
                        .filter(
                          (h) =>
                            (!focus || h.item === focus) &&
                            has((products.get(h.item)?.name || '') + ' ' + h.location),
                        )
                        .map((h, i) =>
                          line(
                            products.get(h.item)?.name || h.item,
                            h.location +
                              ' · ' +
                              num(h.free) +
                              ' ' +
                              (products.get(h.item)?.unit || '') +
                              ' available',
                            Boxes,
                            () => go('levels'),
                            String(i),
                          ),
                        )}
                      <button className="secondary full" onClick={() => go('levels')}>
                        Open inventory
                      </button>
                    </>
                  )}
                  {['actions', 'receive', 'counts'].includes(panel) && (
                    <>
                      {panel === 'receive' &&
                        line('Incoming documents', 'Purchase orders and transfers', Files, () =>
                          go('documents'),
                        )}
                      {panel === 'actions' && f && (
                        <p>
                          Property-wide accounting forms. Check the source, date and amount before
                          submitting for approval.
                        </p>
                      )}
                      {tasks
                        .filter(({ t, r }) => has(t.label + ' ' + r.ref + ' ' + r.product))
                        .map(({ t, r }) =>
                          line(
                            t.label,
                            r.ref + ' · ' + r.product,
                            Files,
                            () => form(t, r),
                            t.action + r.id,
                          ),
                        )}
                      {options
                        .filter((t) => has(t.label))
                        .map((t) =>
                          line(t.label, 'New document', PackagePlus, () => form(t), t.action),
                        )}
                      {!tasks.length && !options.length && (
                        <p>
                          {stock.isPending
                            ? 'Loading permitted actions…'
                            : stock.isError
                              ? 'Could not load permitted actions.'
                              : panel === 'receive'
                                ? 'No deliveries awaiting your receipt. Open an approved order or an incoming transfer when it is ready.'
                                : 'No permitted actions available in this queue.'}
                        </p>
                      )}
                    </>
                  )}
                  {panel === 'detail' && doc && (
                    <>
                      <p>
                        {doc.kind} · {doc.product} · {doc.state} · {doc.date}
                      </p>
                      {Object.entries(doc.details).map(([k, v]) => (
                        <p key={k}>
                          <b>{caption(k)}</b> {v}
                        </p>
                      ))}
                      {doc.audit.map((v, i) => (
                        <p key={i}>{v}</p>
                      ))}
                      {doc.actions.map((t) => line(t.label, '', Files, () => form(t, doc)))}
                    </>
                  )}
                  {panel === 'detail' && payment && (
                    <>
                      <p>
                        {payment.outlet} ·{' '}
                        {new Date(payment.at).toLocaleString('en-GB', {
                          timeZone: a?.hotel.timeZone,
                        })}
                      </p>
                      <p>
                        {caption(payment.method)} · {payment.status}
                      </p>
                      <p>
                        Received {amount(payment.amount)} · Matched {amount(payment.settled)} ·
                        Difference {amount(payment.diff)}
                      </p>
                      <p>Evidence {payment.reference || 'Not linked'}</p>
                      {line('Bank reconciliation', '', Landmark, () => open('bank'))}
                    </>
                  )}
                  {panel === 'detail' && !payment && !doc && (
                    <p>This record is no longer available.</p>
                  )}
                  {panel === 'bank' && (
                    <>
                      <p>
                        Receipts collected here, by capture date. Sales use the supplying outlet and
                        delivery date.
                      </p>
                      {books &&
                        line(
                          'Bank statements & supplier accounts',
                          'Import, match and review evidence',
                          Landmark,
                          () => open('actions'),
                        )}
                      {native &&
                        line('Cash desk', 'Review tills and handovers', Wallet, () => go('cash'))}
                      <Metrics
                        items={[
                          ['Receipts shown', bankRows.length],
                          ['Matched', bankRows.filter((r) => r.out).length],
                          ['To review', bankRows.filter((r) => !r.out).length],
                        ]}
                      />
                      {recordTable(bankRows)}
                    </>
                  )}
                  {panel === 'sales' && (
                    <>
                      <p>
                        {date} · Delivered sales after credits, allocated to supplying outlets.
                        Executive consumption is excluded.
                      </p>
                      <Metrics
                        items={[
                          ['Delivered sales', amount(sum('sales'))],
                          ['Balance due', amount(sum('due'))],
                          ['Outlets', a?.stats.length],
                        ]}
                      />
                      <DeskTable
                        label="Sales by outlet"
                        headers={['Outlet', 'Share of sales', 'Delivered sales', 'Balance due']}
                        numeric={[2, 3]}
                        rows={(a?.stats ?? []).map((t) => {
                          const share = sum('sales') > 0 ? (t.sales / sum('sales')) * 100 : 0;
                          return {
                            key: t.id,
                            cells: [
                              <strong>{t.name}</strong>,
                              <span className="ws-share">
                                <progress
                                  max={100}
                                  value={Math.max(0, share)}
                                  aria-label={t.name}
                                />
                                {share.toFixed(1)}%
                              </span>,
                              amount(t.sales),
                              <span className={t.due > 0 ? 'ws-tag watch' : ''}>
                                {amount(t.due)}
                              </span>,
                            ],
                          };
                        })}
                      />
                      {native && (
                        <button className="primary full" onClick={() => go('overview')}>
                          Finance reports
                        </button>
                      )}
                    </>
                  )}
                  {panel === 'close' && (
                    <>
                      <p>Report date · {date}</p>
                      {a?.openDays.some((x) => x.date < a.today) && (
                        <p className="work-warning">
                          Earlier business days remain open. Verify the till count and offline
                          records in Cash desk before closing. A payment alone does not confirm
                          delivery.
                        </p>
                      )}
                      <Metrics
                        items={[
                          ['Open business days', a?.openDays.length],
                          ['Receipts to review', unmatched.length],
                          ['Balance due', amount(sum('due'))],
                        ]}
                      />
                      <div className="ws-shortcuts">
                        {' '}
                        {closeChecks}
                        {nav.some(([id]) => id === 'transactions') &&
                          line(
                            'Order reconciliation',
                            'Check paid tickets still marked placed',
                            Receipt,
                            () => go('transactions'),
                          )}
                      </div>{' '}
                      <h3>Currently open business days</h3>
                      <DeskTable
                        label="Open business days"
                        headers={['Outlet', 'Business date', 'Status']}
                        empty="No open business days"
                        rows={(a?.openDays ?? []).map((t, i) => ({
                          key: t.name + t.date + i,
                          cells: [
                            t.name,
                            t.date,
                            <span className="ws-tag watch">
                              {t.date < (a?.today ?? '') ? 'Carried forward' : 'Open'}
                            </span>,
                          ],
                        }))}
                      />
                      {books &&
                        line(
                          'Review pending approvals',
                          'Source documents and decisions',
                          ClipboardCheck,
                          () => go('Pending'),
                        )}
                      {books &&
                        line('Trial balance', 'Check journals before closing', ChartColumn, () =>
                          go('Trial balance'),
                        )}
                      {controls &&
                        line(
                          'Ledger & closing controls',
                          'Review approvals and period locks',
                          BookOpen,
                          () => go('controls'),
                        )}
                    </>
                  )}
                </>
              )}
            </section>
          </main>
        )}
      </div>
      {editorPanel}
    </>,
  );
}
