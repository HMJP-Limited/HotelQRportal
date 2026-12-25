import {Activity,type TradingDay} from './activity.js';
import {ShiftReports} from '../features/shift-reports.js';
import {HotelLogo} from '@hotelqr/auth-ui/brand';
import {PanelLeftOpen,PanelLeftClose} from 'lucide-react';
import {FinanceControl,StockControl} from './control.js';
import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  Ellipsis,
  Landmark,
  Files,
  Wallet,
  Banknote,
  CalendarCheck,
  Search,
  Bell,
  ChevronDown,
  ChevronRight,
  X,
  RefreshCw,
  TriangleAlert,
  Clock,
  Warehouse,
  Building2,
  Menu,
  ClipboardCheck,
  BookOpen,
  type LucideIcon,
} from 'lucide-react';
import { SessionClock } from '@hotelqr/auth-ui/session-clock';
import { accessToken, clearSession, type StaffIdentity } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { pos } from '../desktop/bridge.js';
import { useSkuProperties } from '../lib/sku-properties.js';
import { useControlHotels } from '../lib/hotel-controls.js';
import { storePages } from '../lib/store-pages.js';
import { StoreBoard, StoreEditor, type StoreData } from '../features/store-board.js';
import { FinancePage } from '../features/finance/page.js';
import { HotelControls } from '../features/hotel-controls.js';
import { Metric, Graph, Health, Rack, num } from './visuals.js';
import './dashboard.css';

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
    location:string;providerRef?:string|null;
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
type Nav = [string, string, LucideIcon];
const accounting = ['accountant', 'manager', 'group_admin', 'property_admin'];
const base = '/api/v1/admin/finance';
const caption = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ');
function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}
      onCancel={close}
    >
      <div className="head">
        <h2>{title}</h2>
        <button aria-label="Close" className="square" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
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
  const [hotel, choose] = useState(''),
    [scope, select] = useState('');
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
      <SessionClock request={api} token={accessToken} clear={clearSession} />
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
                      choose(e.target.value);
                      select('');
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
                    onChange={(e) => select(e.target.value)}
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
  const [days, setDays] = useState(7),
    [day, setDay] = useState(''),
    [page, setPage] = useState('home'),
    [modal, show] = useState(''),
    [search, find] = useState(''),
    [tab, filter] = useState(0),
    [index, move] = useState(0),
    [focus, pick] = useState(''),
    [bucket, group] = useState(-1);
  const [editor, edit] = useState<{ initial?:Record<string,string>;doc?: Document; form: StoreData['forms'][number] }>();
  const path = '/api/v1/staff/sku/' + p + '/stores';
  const stock = useQuery({
    queryKey: ['stores', p, user.id, 'dashboard'],
    queryFn: () => api<StoreData>(path + '?dashboard=1'),
    enabled: canStock && (!f || modal === 'actions'||page==='control'||!!editor),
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
  const data = f ? finance : stock;
  const a = finance.isError ? undefined : finance.data,
    s = canStock && !stock.isError ? stock.data : undefined,
    d = s?.dashboard;
  const go = (id: string) => {
    if (f && !native && ['overview', 'expenses', 'cash', 'planning'].includes(id)) {
      open('sales');
      return;
    }
    show('');
    find('');
    setPage(id);
    if (id === 'home') void data.refetch();
  };
  const open = (id: string) => {
    find('');
    show(id);
  };
  const form = (form: StoreData['forms'][number], doc?: Document) => {
    show('');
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
    new Intl.NumberFormat('en-NG',{style:'currency',currency:a?.hotel.baseCurrency || 'NGN',minimumFractionDigits:0,maximumFractionDigits:2}).format(n/100);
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
    pick(id);
    open('detail');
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
        ['Payables', 'Payables', Files],
        ['Journal', 'Journal', BookOpen],
        ['Trial balance', 'Trial balance', ChartColumn],
        ['Supplier statements', 'Supplier statements', Files],
        ['Petty cash', 'Petty cash', Wallet],
        ['Accounting entries', 'Accounting entries', BookOpen],
        ['Valuation', 'Inventory valuation', Boxes],
        ['Asset values', 'Assets', Warehouse],
        ['Pending', 'Pending approvals', ClipboardCheck],
      ]
    : [];
  const financeNav: Nav[] = [
    ['sales', 'Sales', Banknote],
    ['staff-shifts','Staff shifts',Clock],
    ['bank', 'Banking', Landmark],
    ...registers.slice(0, 1),
    ['expenses', 'Expenses', Files],
    ['cash', 'Cash desk', Wallet],
    ['planning', 'Budgets', ChartColumn],
    ['close', 'Close', CalendarCheck],
    ...registers.slice(1),
    ['overview', 'Finance reports', ChartColumn],
  ];
  const storeNav: Nav[] = [
    ['levels', 'Inventory', Boxes],
    ['movements', 'Movements', ArrowRightLeft],
    ['receive', 'Receive', PackagePlus],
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
  const allowed=f?user.roles.some(r=>r.propertyId===p&&['accountant','group_admin','property_admin'].includes(r.role)&&(!r.outletId||r.outletId===outlet)):!!d&&!d.blind;
  const nav: Nav[] = [
    ['home', 'Dashboard', LayoutDashboard],
    ...(allowed?[['control',f?'Financial control':'Stock planning',ClipboardCheck] as Nav]:[]),
    ...(f
      ? financeNav.filter(
          ([id]) => native || !['cash', 'planning', 'expenses', 'overview'].includes(id),
        )
      : storeNav),
    ...(controls ? [['controls', 'Hotel controls', BookOpen] as Nav] : []),
    ...((f ? books : canStock)
      ? [['actions', f ? 'Accounting forms' : 'New document', Files] as Nav]
      : []),
  ];
  const run = (id: string) => {
    if (['counts', 'receive', 'actions', 'bank', 'close', 'sales', 'more', 'search'].includes(id))
      open(id);
    else go(id);
  };
  const shortcuts = (e: KeyboardEvent) => {
    if (e.defaultPrevented || modal || editor || page !== 'home') return;
    const id =
      e.ctrlKey && e.key.toLowerCase() === 'k'
        ? 'search'
        : e.key === 'F2'
          ? f
            ? 'bank'
            : 'scan'
          : e.key === 'F4' && !e.altKey
            ? f
              ? 'close'
              : 'receive'
            : '';
    if (id) {
      e.preventDefault();
      open(id);
    }
  };
  useEffect(() => {
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  });
  const shell = 'tdx ' + (desk ? 'desk' : 'web') + (f ? ' fin' : '');
  const title = f ? 'Accounts' : 'Stores';
  const profile = (
    <>
      <Link to="/" search={{ operations: 1 }}>
        Staff home
      </Link>
      <Link to="/my-access">My access</Link>
      <Link to="/security">Account security</Link>
      {f && canStock && <Link to="/stores">Storekeeping</Link>}
      {!f && user.roles.some((r) => accounting.includes(r.role)) && (
        <Link to="/accounts">Accounting</Link>
      )}
      <button className="secondary" onClick={signOut}>
        Sign out
      </button>
    </>
  );
  const register = registers.find(([id]) => id === page);
  const current = storePages.find((t) => t.id === (register ? 'reports' : page));
  const editorPanel=editor && s && (
        <main className="staff-page ops-workspace stock-board">
          <StoreEditor
            data={s}
            doc={editor.doc} initial={editor.initial}
            path={path}
            form={editor.form}
            close={() => edit(undefined)}
            saved={() => {
              edit(undefined);
              void client.invalidateQueries({queryKey:['trade-control']});
              void client.invalidateQueries({ queryKey: ['stores', p] });
              void data.refetch();
            }}
          />
        </main>
      );
  const actions={data:s,go,launch:(key:string,initial?:Record<string,string>)=>{
    const form=s?.forms.find(t=>t.action===key)
    if(form)edit({form,initial})
  }};
  const railKey='accounts.sidebar.'+p+'.'+user.id;
  const [mini,collapse]=useState(()=>{try{return localStorage.getItem(railKey)==='mini'}catch{return false}});
  const frame=(content:ReactNode)=>{
    if(desk||!f)return content;
    const label=mini?'Expand sidebar':'Collapse sidebar';
    return <div className={'acct-frame'+(mini?' is-mini':'')}>
      <nav aria-label="Accounting navigation">
        <button aria-expanded={!mini} aria-label={label} title={label} onClick={()=>{
          collapse(!mini);
          try{localStorage.setItem(railKey,mini?'full':'mini')}catch{/* Session only */}
        }}>{mini?<PanelLeftOpen/>:<PanelLeftClose/>}<span>Accounts</span></button>
        {nav.map(([id,text,Icon])=><button key={id} aria-label={text} title={text} aria-current={id===page?'page':undefined} disabled={!!editor} onClick={()=>{
          if(page!=='home'&&['actions','bank','close','sales'].includes(id))go('home');
          run(id);
        }}><Icon/><span>{text}</span></button>)}
      </nav>
      <div className="acct-body">{content}</div>
    </div>;
  };
  if (page !== 'home')
    return frame(
      <>
        <div className={shell}>
          <div className="between return">
            <button className="secondary" onClick={() => go('home')}>
              ← {title} dashboard
            </button>
            <b>{name}</b>
          </div>
        </div>
        {page==='staff-shifts'&&f?<ShiftReports property={p} outlet={outlet} initialFrom={a?.activity?.[0]?.date} initialTo={a?.day}/>:page==='control'&&allowed?<>
          {f?a?<FinanceControl url={base+'/dashboard?control=1&propertyId='+p+(outlet?'&outletId='+outlet:'')} user={user.id} day={a.day} receipts={a.payments} actions={actions} controls={controls&&books} close={<section><h3>Daily closing</h3>
          <p>{a.day} · {a.payments.filter(t=>t.diff!==0||t.status==='Review').length} payments to review · {a.openDays.length} open business days</p>
          {a.openDays.map(o=><div key={o.name+o.date}>{o.date} · {o.name}</div>)}
          <button onClick={()=>go('cash')}>Review tills and reconcile</button></section>}/>:<p>Financial dashboard unavailable</p>:<StockControl actions={actions}/>}
          {editorPanel}
        </>:page === 'controls' && controls ? (
          <main className="staff-page ops-workspace hctrl">
            <HotelControls hotel={p} user={user.id} initialArea="Accounts" />
          </main>
        ) : f && !register && page !== 'controls' && financeNav.some(([id]) => id === page) ? (
          <FinancePage hotel={p} initialOutlet={outlet} initialTab={page} initialDate={a?.day} />
        ) : current && canStock ? (
          <main className="staff-page ops-workspace stock-board" data-store={current.id}>
            <StoreBoard id={p} user={user.id} page={current} initialSection={register?.[0]} />
          </main>
        ) : (
          <p>Access unavailable</p>
        )}
      </>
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
        <h2>{f ? 'Reconciliation' : 'Movement queue'}</h2>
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
                onClick={r.open}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') r.open();
                }}
              >
                <td className="id">{r.ref}</td>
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
                  <ChevronRight />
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
  const bank = (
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
  const drawNav = (items: Nav[]) => (
    <>
      {items.map(([id, n, I]) => (
        <button key={id} className={id === 'home' ? 'on' : ''} onClick={() => run(id)}>
          <I />
          {n}
        </button>
      ))}
      <button onClick={() => open('more')}>
        <Ellipsis />
        More
      </button>
    </>
  );

  const pattern =
    modal === 'counts'
      ? /Count|Stocktake|Round|Recount/i
      : modal === 'receive'
        ? /^(Receive|Unload|Deliver|Accept|Inspect)$/
        : f
          ? /Bank|Settlement|Payment|Invoice|Vendor|Supplier|Payable|Ledger|Journal|Clos|Cash|Credit|Bill|Deposit|Post|Match|Reconcile|Expense|Tax|Allocat|Account|Entry|GuestAdvance|Company|SpreadCost|Period|Petty|StatementCase/i
          : /.*/;
  const options =
    s?.forms.filter((t) =>
      pattern.test(modal === 'receive' ? t.action : t.action + ' ' + t.label),
    ) || [];
  const tasks = docs.flatMap((r) =>
    r.actions
      .filter(
        (t) =>
          (f && pattern.test(r.kind)) ||
          pattern.test(modal === 'receive' ? t.action : t.action + ' ' + t.label),
      )
      .map((t) => ({ t, r })),
  );
  const has = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase());
  const hits =
    s?.products.filter(
      (i) =>
        !!search.trim() &&
        (has(i.name + ' ' + i.sku) || d?.codes?.some((c) => c.item === i.id && has(c.code))),
    ) || [];
  const panelTitles: Record<string, string> = {
    more: 'Workspace menu',
    search: 'Find a task or record',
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
        <header className={desk ? 'titlebar' : ''}>
          <button className="mobile square" aria-label="Menu" onClick={() => open('more')}>
            <Menu />
          </button>
          <div className="brand">
            <HotelLogo hotelName={name} surface={desk?'dark':'light'}/>
          </div>
          <button className="role" onClick={() => open('more')}>
            {title}
            <ChevronDown />
          </button>
          {desk ? (
            <div className="links">
              {nav.slice(1, 4).map(([id, n]) => (
                <button key={id} onClick={() => run(id)}>
                  {n}
                </button>
              ))}
            </div>
          ) : f?null: (
            <div className="tabs">{drawNav(nav.slice(0, 4))}</div>
          )}
          <span className="grow" />
          {desk && (
            <span className="live">
              <i className="dot" />
              {data.isError
                ? 'Unavailable'
                : data.isFetching
                  ? 'Syncing'
                  : data.fetchStatus === 'paused'
                    ? 'Offline'
                    : 'Online'}
            </span>
          )}
          <button className="square" aria-label="Search workspace" onClick={() => open('search')}>
            <Search />
          </button>
          <button
            className={'square ' + (notifications.length ? 'unread' : '')}
            aria-label="Review alerts"
            onClick={() => open(f ? 'bank' : 'alerts')}
          >
            <Bell />
          </button>
          <button className="user" onClick={() => open('more')} aria-label="Profile and workspace">
            <span className="avatar">
              {user.name
                .split(' ')
                .map((n) => n[0])
                .slice(0, 2)
                .join('')}
            </span>
            {!desk && (
              <span>
                {user.name}
                <small>{f ? 'Accounting' : 'Storekeeping'}</small>
              </span>
            )}
          </button>
        </header>
        <div className={desk ? 'desktop-grid' : ''}>
          {desk && <aside>{drawNav(nav.slice(0, 7))}</aside>}
          <main>
            <div className="hero">
              <div>
                <button className="eyebrow" onClick={() => open('more')}>
                  {f ? <Building2 /> : <Warehouse />}
                  <span className="place">{outlet ? a?.stats[0]?.name || 'Outlet' : name}</span>
                  <i>/</i>
                  {date || title}
                  {shift && <span className="opt"> · Shift ends {stamp(shift.endsAt)}</span>}
                  <ChevronDown />
                </button>
                <h1>
                  {f
                    ? desk
                      ? 'Reconciliation desk'
                      : 'Accounts overview'
                    : desk
                      ? 'Stock control'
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
                  <button className="secondary" onClick={() => open(f ? 'bank' : 'scan')}>
                    <ScanLine />
                    {f ? 'Match receipts' : 'Scan SKU'}
                    {desk && <kbd>F2</kbd>}
                  </button>
                )}
                <button className="primary" onClick={() => open(f ? 'close' : 'receive')}>
                  {f ? <ClipboardCheck /> : <PackagePlus />}
                  {f ? 'Review close' : 'Receive goods'}
                  {desk && <kbd>F4</kbd>}
                </button>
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
                  {f&&!!a?.activity?.length&&<>
                    <Activity days={a.activity} period={setDays} property={p} user={user.id} outlet={outlet} zone={a.hotel.timeZone} currency={a.hotel.baseCurrency} amount={amount} shifts={()=>go('staff-shifts')} select={setDay}/>
                    <h2>Daily close · {a.day}</h2>
                  </>}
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
                          Icon={Clock}
                          tone="warning"
                          action={() => open('sales')}
                        />
                        <Metric
                          name="To reconcile"
                          value={String(unmatched.length)}
                          detail="Receipts for review"
                          tone="danger"
                          Icon={Files}
                          action={() => open('bank')}
                        />
                      </>
                    ) : (
                      <>
                        <Metric
                          name="Tracked SKUs"
                          value={num(s?.products.filter((t) => t.tracked && t.active).length || 0)}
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
                {!desk && !d?.blind && !(f&&a?.activity?.length) && (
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
                          <h2>Sales by outlet</h2>
                          <button className="link" onClick={() => open('sales')}>
                            Details ↗
                          </button>
                        </div>
                        <div className="hbars">
                          {a?.stats
                            .slice()
                            .sort((x, y) => y.sales - x.sales)
                            .map((t) => (
                              <button key={t.id} onClick={() => open('sales')}>
                                {t.name}
                                <span className="price">{amount(t.sales)}</span>
                                <span className="bar">
                                  <i
                                    style={{
                                      width:
                                        (t.sales / Math.max(1, ...a.stats.map((x) => x.sales))) *
                                          100 +
                                        '%',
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
                    desk ? (
                      bank
                    ) : (
                      <section className="box">
                        <div className="head">
                          <h2>Day close</h2>
                          <button className="link" onClick={() => open('close')}>
                            Checklist ↗
                          </button>
                        </div>
                        {closeChecks}
                      </section>
                    )
                  ) : (
                    count
                  )}
                </div>
                {!d?.blind && (
                  <section className="box bottom">
                    <div>
                      <h3>{f ? 'Exceptions' : 'Stock alerts'}</h3>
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
              </>
            )}
          </main>
        </div>
        {desk && (
          <footer>
            <button className="live" onClick={() => data.refetch()}>
              <RefreshCw />
              {data.dataUpdatedAt
                ? 'Updated ' + new Date(data.dataUpdatedAt).toLocaleTimeString('en-GB',{timeZone:a?.hotel.timeZone??duty.data?.zone})
                : 'Refresh'}
            </button>
            <span className="grow" />
            Ctrl K Search · F2 {f ? 'Match' : 'Scan'} · F4 {f ? 'Close review' : 'Receive'} · Esc
            Dismiss
          </footer>
        )}
        {modal && (
          <Dialog key={modal} title={panelTitles[modal] || title} close={() => show('')}>
            {modal === 'more' && (
              <>
                {shift && (
                  <p>
                    Active shift · {stamp(shift.startsAt)} – {stamp(shift.endsAt)}
                  </p>
                )}
                <div className="switches">
                  {selectors}
                  {profile}
                  <button className="secondary" onClick={() => go('home')}>
                    <RefreshCw />
                    Refresh
                  </button>
                </div>
                {nav.map(([id, n, I]) => line(n, '', I, () => run(id)))}
              </>
            )}
            {[
              'scan',
              'search',
              'actions',
              'counts',
              'receive',
              'bank',
              'balance',
              'alerts',
            ].includes(modal) && (
              <input
                autoFocus
                className="filter finder"
                type="search"
                aria-label="Filter records"
                placeholder={
                  modal === 'scan'
                    ? 'Scan barcode or enter SKU / name'
                    : 'Filter records and actions'
                }
                value={search}
                onChange={(e) => find(e.target.value)}
              />
            )}
            {modal === 'search' &&
              nav.filter(([, n]) => has(n)).map(([id, n, I]) => line(n, '', I, () => run(id)))}
            {(modal === 'search' || modal === 'scan') && (
              <>
                {(modal === 'search' ? rows : [])
                  .filter((r) => has([r.ref, r.name, r.location, r.state, r.detail].join(' ')))
                  .slice(0, 50)
                  .map((r) => line(r.ref, r.name + ' · ' + r.state, Files, r.open, r.id))}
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
                      find(i.name);
                      show('balance');
                      group(-1);
                    },
                    i.id,
                  ),
                )}
                {search &&
                  !hits.length &&
                  !rows.some((r) =>
                    has([r.ref, r.name, r.location, r.state, r.detail].join(' ')),
                  ) && <p>No matching record.</p>}
              </>
            )}
            {(modal === 'balance' || modal === 'alerts') && (
              <>
                {(modal === 'alerts' ? alerts : bands[bucket] || health)
                  .filter((h) => has((products.get(h.item)?.name || '') + ' ' + h.location))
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
            {['actions', 'receive', 'counts'].includes(modal) && (
              <>
                {modal === 'receive' &&
                  line('Incoming documents', 'Purchase orders and transfers', Files, () =>
                    go('documents'),
                  )}
                {modal === 'actions' && f && (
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
                  .map((t) => line(t.label, 'New document', PackagePlus, () => form(t), t.action))}
                {!tasks.length && !options.length && (
                  <p>
                    {stock.isPending
                      ? 'Loading permitted actions…'
                      : stock.isError
                        ? 'Could not load permitted actions.'
                        : modal === 'receive'
                          ? 'No deliveries awaiting your receipt. Open an approved order or an incoming transfer when it is ready.'
                          : 'No permitted actions available in this queue.'}
                  </p>
                )}
              </>
            )}
            {modal === 'detail' && doc && (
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
            {modal === 'detail' && payment && (
              <>
                <p>
                  {payment.outlet} ·{' '}
                  {new Date(payment.at).toLocaleString('en-GB', { timeZone: a?.hotel.timeZone })}
                </p>
                <p>
                  {caption(payment.method)} · {payment.status}
                </p>
                <p>
                  Received {amount(payment.amount)} · Matched {amount(payment.settled)} · Difference{' '}
                  {amount(payment.diff)}
                </p>
                <p>Evidence {payment.reference || 'Not linked'}</p>
                {line('Bank reconciliation', '', Landmark, () => open('bank'))}
              </>
            )}
            {modal === 'detail' && !payment && !doc && <p>This record is no longer available.</p>}
            {modal === 'bank' && (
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
                {[...unmatched, ...payments.filter((t) => t.status === 'Matched')]
                  .filter((t) =>
                    has(t.number + ' ' + t.method + ' ' + t.status + ' ' + (t.reference || '')),
                  )
                  .map((t) =>
                    line(
                      t.number,
                      t.status + ' · ' + amount(t.amount) + ' · ' + t.outlet,
                      Files,
                      () => inspect(t.id),
                      t.id,
                    ),
                  )}
              </>
            )}
            {modal === 'sales' && (
              <>
                <p>
                  {date} · Delivered sales after credits, allocated to supplying outlets. Executive
                  consumption is excluded.
                </p>
                {a?.stats.map((t) => (
                  <div key={t.id} className="row">
                    <b>{t.name}</b>
                    <span>
                      {amount(t.sales)} · {amount(t.due)} due
                    </span>
                  </div>
                ))}
                {native && (
                  <button className="primary full" onClick={() => go('overview')}>
                    Finance reports
                  </button>
                )}
              </>
            )}
            {modal === 'close' && (
              <>
                <p>Report date · {date}</p>
                {closeChecks}
                <h3>Currently open business days</h3>
                {a?.openDays.map((t) => (
                  <p key={t.name + t.date}>
                    {t.name} · {t.date}
                  </p>
                ))}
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
          </Dialog>
        )}
      </div>
      {editorPanel}
    </>
  );
}
