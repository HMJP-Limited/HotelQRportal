import { Oversight } from '../features/oversight.js';
import { DeskTable } from './desk-table.js';
import { GreetingsWorkspace } from '@hotelqr/report-ui/greetings';
import { OutletStock, ProjectVault } from '@hotelqr/report-ui/operations';
import { Boxes } from 'lucide-react';
import { KeyRound } from 'lucide-react';
import { Breakfast } from '../desktop/breakfast.js';
import { BreakfastReceipts } from '../desktop/breakfast-receipts.js';
import { Coffee, FileChartColumn } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import {
  BadgeCheck,
  UsersRound,
  Undo2,
  ListChecks,
  BookText,
  ChartColumn,
  Clock,
  Inbox,
  MessagesSquare,
  Receipt,
  ScanBarcode,
  ShieldCheck,
  Stamp,
  Wallet,
} from 'lucide-react';
import { SkuPanel } from '@hotelqr/auth-ui/sku';
import { ReportLibrary, ReportPreferences } from '@hotelqr/report-ui';
import { api, download } from '../lib/api.js';
import type { StaffIdentity } from '../lib/auth.js';
import { canSee } from '../lib/portal-policy.js';
import { teamPages } from '../lib/team-pages.js';
import { useSkuProperties } from '../lib/sku-properties.js';
import { productImageUrl } from '../features/management/product-image-url.js';
import { accessRows } from '../features/my-access.js';
import { AccountSecurityPage } from '../features/security/page.js';
import { DeskSupport } from './desk-support.js';
import { useSupportConfig } from '../features/staff-support.js';
import { AccountOrders, orderPath } from './account-orders.js';
import { StaffTeam } from '../features/staff-team.js';
import { ShiftReports } from '../features/shift-reports.js';
import { OutletComparison } from '../features/outlet-comparison.js';
import { TeamQueue, useQueue } from './desk-team.js';
import { DeskLedger } from './desk-ledger.js';
import type { Nav } from './navigation.js';
import '../features/reports/reports.css';

function Permissions({ p, user }: { p: string; user: string }) {
  const query = useQuery({
    queryKey: ['personal-rights', user],
    queryFn: () =>
      api<{ id: string; properties: Parameters<typeof accessRows>[0][] }>(
        '/api/v1/staff/my-access',
      ),
    gcTime: 0,
  });
  const hotel = query.data?.id === user && query.data.properties.find((x) => x.id === p);
  const [filter, set] = useState('');
  if (!hotel)
    return <p>{query.isPending ? 'Checking permissions…' : 'Unable to load your access.'}</p>;
  const rows = accessRows(hotel).filter((r) =>
    (r.label + ' ' + r.area).toLowerCase().includes(filter.toLowerCase()),
  );
  return (
    <>
      <div className="rk-tools">
        <label>
          Find a permission
          <input type="search" value={filter} onChange={(e) => set(e.target.value)} />
        </label>
        {[...new Set(hotel.roles.map((r) => r.role.replaceAll('_', ' ')))].join(' · ')}
      </div>
      {[true, false].map((flag) => {
        const title = flag ? 'Additional permissions' : 'Role access';
        const subset = rows.filter((r) => r.additional === flag);
        return (
          <section className="ws-access" key={title}>
            <h2>
              {title} <small>{subset.length}</small>
            </h2>
            {subset.length ? (
              <DeskTable
                label={title}
                headers={['Permission', 'Area', 'Outlet access', 'Conditions']}
                rows={subset.map((r, i) => ({
                  key: String(i),
                  cells: [
                    r.label,
                    r.area,
                    r.sites.has('*')
                      ? 'All outlets'
                      : hotel.outlets
                          .filter((o) => r.sites.has(o.id))
                          .map((o) => o.name)
                          .join(', '),
                    r.note || '—',
                  ],
                }))}
              />
            ) : (
              <p>No matching permissions</p>
            )}
          </section>
        );
      })}
    </>
  );
}
function Reports({ p, user, outlet }: { p: string; user: string; outlet: string }) {
  const outlets = useQuery({
    queryKey: ['report-sites', user],
    queryFn: () =>
      api<{ id: string; propertyId: string; nameI18n: Record<string, string> }[]>(
        '/api/v1/staff/outlets',
      ),
  });
  return (
    <div className="rpt-page">
      <ReportLibrary
        request={api}
        savedViewKey={user + '.' + p}
        download={(path) => download(path)}
        outlets={
          outlets.data?.filter((o) => o.propertyId === p && (!outlet || o.id === outlet)) ?? []
        }
        staff
      />
      <ReportPreferences request={api} id="report-notifications" />
    </div>
  );
}
function Help({ p, f }: { p: string; f: boolean }) {
  const [question, ask] = useState('');
  const reply = useMutation({
    mutationFn: (message: string) =>
      api<{ answer: string; source: string }>('/api/v1/staff/support/' + p + '/chat', {
        method: 'POST',
        body: JSON.stringify({ message }),
      }),
  });
  return (
    <section className="rk-card">
      <form
        className="rk-tools"
        onSubmit={(e) => {
          e.preventDefault();
          reply.mutate(question.trim());
        }}
      >
        <label>
          Ask about {f ? 'receipts, expenses or closing' : 'stock, counts or handovers'}
          <input required maxLength={500} value={question} onChange={(e) => ask(e.target.value)} />
        </label>
        <button disabled={reply.isPending || !question.trim()}>Ask</button>
      </form>
      {reply.isError && <p role="alert">{reply.error.message}</p>}
      {reply.data && (
        <>
          <small>{reply.data.source}</small>
          <p style={{ whiteSpace: 'pre-line' }}>{reply.data.answer}</p>
        </>
      )}
    </section>
  );
}
export function useDeskTools(
  p: string,
  user: StaffIdentity,
  f: boolean,
  outlet: string,
  page: string,
  go: (id: string, record?: string, incurred?: string) => void,
  blind: boolean,
  day: string,
  focus: string,
) {
  const visible = (path: string) => canSee(user, path, p, outlet || undefined);
  const inbox = useQueue(p, user.id, 'notifications', visible('/notifications'));
  const reports = useQuery({
    queryKey: ['oversight-access', user.id, p],
    enabled: f || visible('/team'),
    queryFn: () => api<Record<string, boolean>>('/api/v1/staff/oversight/' + p + '/access'),
    retry: false,
    refetchInterval: 60000,
  });
  const support = useSupportConfig(p, user.id);
  const sku = useSkuProperties(user.id);
  const pages: Nav[] = [];
  const [bfDate, setBfDate] = useState('');
  const access = useQuery({
    queryKey: ['breakfast-access', user.id, p],
    enabled: !!p && f,
    queryFn: () =>
      api<{ view: boolean; analytics?: boolean; receipts?: boolean }>(
        '/api/v1/staff/breakfast/' + p + '/access',
      ),
    retry: false,
  });
  if (f && access.data?.view) {
    if (!access.data.analytics) pages.push(['bf-register', 'Breakfast register', Coffee]);
    if (access.data.receipts) pages.push(['bf-receipts', 'Breakfast receipts', Receipt]);
    pages.push([
      'bf-reports',
      access.data.analytics ? 'Breakfast analytics' : 'Breakfast reports',
      FileChartColumn,
    ]);
  }
  const orderAccess =
    f &&
    user.roles.some(
      (r) =>
        ['group_admin', 'property_admin', 'manager', 'accountant'].includes(r.role) &&
        (r.propertyId === p || r.role === 'group_admin') &&
        (!r.outletId || r.outletId === outlet),
    );
  const badges = useQuery({
    queryKey: ['account-order-counts', p, outlet, user.id],
    queryFn: () => api<{ refunds: number; changes: number }>(orderPath(p, outlet, 'counts')),
    enabled: orderAccess,
    refetchInterval: 30000,
    retry: false,
  });
  if (orderAccess)
    pages.push(
      ['all-orders', 'All orders', Receipt],
      ['refund-requests', 'Refund requests', Undo2, badges.data?.refunds],
      ['order-changes', 'Order changes', ListChecks, badges.data?.changes],
    );
  let body: ReactNode = null;
  const team = teamPages.filter(
    (t) =>
      visible(t.to) &&
      (!f || !['stock-requests', 'service-dispatch'].includes(t.id)) &&
      (!blind || ['my-shifts', 'notifications', 'shift-handover'].includes(t.id)),
  );
  for (const t of team) pages.push([t.id, t.label, t.icon]);
  if (visible('/greetings')) pages.push(['greetings', 'Greetings & Celebrations', BookText]);
  if (!blind && visible('/reports')) pages.push(['library', 'Shared reports', BookText]);
  if (!f && !blind && !sku.isError && sku.data?.some((x) => x.id === p && !x.storesOnly))
    pages.push(['sku', 'SKU & barcodes', ScanBarcode]);
  if (visible('/team') && !reports.isError && reports.data?.team)
    pages.push(['staff-directory', 'Staff directory', UsersRound]);
  if (!f && visible('/shift-reports')) pages.push(['staff-shifts', 'Shift history', Clock]);
  if (f && !reports.isError) {
    if (
      reports.data?.god ||
      (reports.data?.transactions &&
        user.roles.some((r) => r.propertyId === p && r.role === 'property_admin'))
    )
      pages.push(['god', 'Full reports & summaries', FileChartColumn]);
    if (reports.data?.transactions) pages.push(['transactions', 'Order reconciliation', Receipt]);
    if (reports.data?.tax) pages.push(['tax', 'Tax register', Stamp]);
    if (reports.data?.god && !outlet) pages.push(['comparison', 'Outlet comparison', ChartColumn]);
  }
  if (!support.isError && support.data) {
    if (support.data.chat && visible('/support'))
      pages.push(['chat', 'Ask support', MessagesSquare]);
    if (
      !blind &&
      (support.data.voidRequests || support.data.executiveRequests) &&
      visible('/support-requests')
    )
      pages.push(['requests', 'Support requests', Inbox]);
    if (!blind && support.data.reminders && visible('/support-reminders'))
      pages.push(['reminders', 'Balance reminders', Wallet]);
  }
  if (!blind && visible('/duty-stock'))
    pages.push(['duty-stock', 'Shift counts & balances', Boxes]);
  if (visible('/credentials')) pages.push(['credentials', 'Credential vault', KeyRound]);
  pages.push(['access', 'My access', BadgeCheck], ['security', 'Account security', ShieldCheck]);
  const active = pages.find(([id]) => id === page),
    item = team.find((t) => t.id === page);
  if (active) {
    if (item)
      body = (
        <TeamQueue
          key={JSON.stringify([p, user.id, item.id, outlet])}
          p={p}
          user={user.id}
          id={item.id}
          outlet={outlet}
          go={go}
          allowed={[
            ...pages.map((x) => x[0]),
            ...(f
              ? [
                  'expenses',
                  ...(sku.data?.some((x) => x.id === p && x.inventory) && !outlet
                    ? ['detail']
                    : []),
                ]
              : ['detail']),
          ]}
        />
      );
    else
      switch (page) {
        case 'bf-register':
        case 'bf-reports':
          body = (
            <Breakfast
              key={p + page}
              propertyId={p}
              user={user}
              initialDay={bfDate}
              initialReports={page === 'bf-reports' && !access.data?.analytics}
              openReceipts={(d) => {
                setBfDate(d);
                go('bf-receipts');
              }}
              close={() => go('home')}
            />
          );
          break;
        case 'bf-receipts':
          body = (
            <BreakfastReceipts
              key={p}
              propertyId={p}
              day={bfDate}
              changeDay={setBfDate}
              register={(d) => {
                setBfDate(d);
                go(access.data?.analytics ? 'bf-reports' : 'bf-register');
              }}
            />
          );
          break;
        case 'security':
          body = <AccountSecurityPage />;
          break;
        case 'duty-stock':
          body = (
            <OutletStock
              key={p + user.id + outlet}
              api={api}
              property={p}
              user={user.id}
              outlet={outlet}
            />
          );
          break;
        case 'credentials':
          body = <ProjectVault key={p + user.id} api={api} property={p} user={user.id} />;
          break;
        case 'access':
          body = <Permissions p={p} user={user.id} />;
          break;
        case 'chat':
          body = <Help p={p} f={f} />;
          break;
        case 'requests':
        case 'reminders':
          body = support.data && (
            <DeskSupport
              p={p}
              user={user.id}
              outlet={outlet}
              balances={page === 'reminders'}
              config={support.data}
            />
          );
          break;
        case 'sku':
          body = <SkuPanel propertyId={p} api={api} imageUrl={productImageUrl} />;
          break;
        case 'all-orders':
        case 'refund-requests':
        case 'order-changes':
          body = (
            <AccountOrders
              key={page + p + outlet + user.id}
              view={page}
              p={p}
              outlet={outlet}
              user={user.id}
            />
          );
          break;
        case 'staff-directory':
          body = <StaffTeam key={p + outlet} property={p} outletId={outlet} />;
          break;
        case 'staff-shifts':
          body = <ShiftReports property={p} />;
          break;
        case 'greetings':
          body = <GreetingsWorkspace key={p} propertyId={p} request={api} userId={user.id} />;
          break;
        case 'library':
          body = <Reports p={p} user={user.id} outlet={outlet} />;
          break;
        case 'god':
          body = (
            <Oversight
              key={p + outlet}
              area={reports.data?.god ? 'god' : 'transactions'}
              property={p}
              initialOutlet={outlet}
            />
          );
          break;
        case 'comparison':
          body = <OutletComparison property={p} />;
          break;
        case 'transactions':
        case 'tax':
          body = day ? (
            <DeskLedger
              key={focus + day + outlet}
              initial={focus}
              p={p}
              user={user.id}
              outlet={outlet}
              day={day}
              tax={page === 'tax'}
            />
          ) : (
            <p>Report date unavailable</p>
          );
          break;
      }
  }
  return {
    pages,
    unread: inbox.isError ? 0 : (inbox.data?.rows.filter((r) => r.status === 'unread').length ?? 0),
    content: active ? (
      page === 'staff-directory' ? (
        body
      ) : (
        <main className="rk" data-view={page}>
          {!['god', 'comparison', 'staff-shifts', 'security', 'credentials', 'duty-stock'].includes(
            page,
          ) && <h1>{active[1]}</h1>}
          {item && (
            <p>
              {item.id === 'approvals'
                ? 'Review decisions for your assigned work.'
                : item.description}
            </p>
          )}
          {body}
        </main>
      )
    ) : null,
  };
}
