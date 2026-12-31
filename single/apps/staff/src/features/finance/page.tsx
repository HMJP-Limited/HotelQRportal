import { DistributionReview } from './distribution-review.js';
import { task } from '../../lib/portal-policy.js';
import { Settlements } from '../till/settlements.js';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banknote,
  CalendarDays,
  ArrowUpRight,
  ChartNoAxesCombined,
  CircleDollarSign,
  Plus,
  ReceiptText,
  RefreshCw,
} from 'lucide-react';
import { api } from '../../lib/api.js';
import { currentUser } from '../../lib/auth.js';
import { useWorkspaceScope } from '../../lib/workspace-scope.js';
import {
  Badge,
  Dialog,
  Empty,
  Panel,
  QueryNotice,
  SearchField,
  Summary,
  TabPanel,
  Tabs,
  human,
  localDay,
  money,
  useList,
  useOnline,
} from '../operations/ui.js';
import { FinanceForm } from './forms.js';
import type {
  Property,
  Outlet,
  Category,
  Supplier,
  Expense,
  Recurring,
  Budget,
  BusinessDay,
  Report,
  Edit,
  Write,
} from './types.js';
import { outletName } from './types.js';
const root = '/api/v1/admin/finance';
const titleOf = (edit: Edit) =>
  edit.kind === 'decision'
    ? `${human(edit.decision)} expense`
    : edit.kind === 'day'
      ? 'Business-day cash summary'
      : edit.kind === 'close'
        ? 'Review cash closeout'
        : edit.kind === 'open'
          ? 'Open business day'
          : edit.kind === 'movement'
            ? 'Record cash movement'
            : edit.kind === 'generate'
              ? 'Generate recurring drafts'
              : edit.kind.startsWith('toggle-')
                ? 'Change availability'
                : `${'item' in edit && edit.item ? 'Edit' : 'New'} ${edit.kind === 'recurring' ? 'recurring schedule' : edit.kind}`;
export function FinancePage() {
  return <FinanceOperations />;
}

export function FinanceOperations({
  hotel,
  initialTab,
  initialOutlet,
  initialDate,
  openPage,
}: {
  hotel?: string;
  initialTab?: string;
  initialOutlet?: string;
  initialDate?: string;
  openPage?: (id: string) => void;
}) {
  const client = useQueryClient(),
    online = useOnline();
  const [selectedProperty, setProperty] = useState(
      () => hotel || new URLSearchParams(window.location.search).get('propertyId') || '',
    ),
    [scopeOutlet, setScopeOutlet] = useState(initialOutlet || ''),
    [cashSelection, setCashSelection] = useState(initialOutlet || ''),
    [rangeStart, setFrom] = useState<string>(),
    [rangeEnd, setTo] = useState<string>(),
    [tab, selectTab] = useState(initialTab || 'overview'),
    [edit, setEdit] = useState<Edit | null>(null),
    [notice, setNotice] = useState(''),
    [noticeTone, setNoticeTone] = useState('success');
  const roles = (currentUser()?.roles ?? []).map((r) =>
    r.role === 'director' && !r.outletId ? { ...r, role: 'property_admin' } : r,
  );
  const workspace = useQuery({
    queryKey: ['finance-workspace', currentUser()?.id],
    queryFn: () => api<{ properties: Property[]; outlets: Outlet[] }>(root + '/workspace'),
  });
  const properties = { ...workspace, data: workspace.data?.properties };
  const propertyId =
    hotel ||
    (properties.data?.some((p) => p.id === selectedProperty)
      ? selectedProperty
      : (properties.data?.[0]?.id ?? ''));
  const property = properties.data?.find((p) => p.id === propertyId);
  const outlets = {
    ...workspace,
    data: workspace.data?.outlets.filter((o) => o.propertyId === propertyId),
  };
  const delegated = task(currentUser(), propertyId, undefined, 'finance.read', 'finance.expenses');
  const propertyWide =
    delegated ||
    roles.some(
      (r) =>
        !r.outletId &&
        (r.role === 'group_admin' ||
          (r.propertyId === propertyId &&
            ['manager', 'accountant', 'property_admin'].includes(r.role))),
    );
  const selectedOutlet = outlets.data?.some((o) => o.id === scopeOutlet)
      ? scopeOutlet
      : propertyWide
        ? ''
        : (outlets.data?.[0]?.id ?? ''),
    cashOutlet = outlets.data?.some((o) => o.id === cashSelection)
      ? cashSelection
      : (outlets.data?.find((o) => o.status !== 'inactive')?.id ?? outlets.data?.[0]?.id ?? '');
  useWorkspaceScope({
    propertyId,
    propertyName: property?.name,
    outletId: selectedOutlet || undefined,
    outletName: selectedOutlet
      ? outletName(outlets.data?.find((o) => o.id === selectedOutlet))
      : undefined,
  });
  const isAdmin = roles.some(
      (r) =>
        r.role === 'group_admin' || (r.propertyId === propertyId && r.role === 'property_admin'),
    ),
    nativeFinance = roles.some(
      (r) =>
        r.role === 'group_admin' ||
        (r.propertyId === propertyId &&
          ['accountant', 'manager', 'property_admin'].includes(r.role)),
    );
  const canFinance = nativeFinance || delegated;
  const canExpense =
    nativeFinance || task(currentUser(), propertyId, undefined, 'finance.expenses');
  const today = localDay(property?.timeZone);
  const from = rangeStart ?? today.slice(0, 7) + '-01',
    to = rangeEnd ?? today;
  const offset = (days: number) =>
    new Date(Date.parse(today + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
  const periodTab = tab === 'overview' || tab === 'expenses';
  const validRange =
    /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
  const range = new URLSearchParams({
    propertyId,
    from,
    to,
    ...(selectedOutlet ? { outletId: selectedOutlet } : {}),
  });
  const directoryScope = new URLSearchParams({
    propertyId,
    ...(selectedOutlet ? { outletId: selectedOutlet } : {}),
  });
  const categories = useQuery({
    queryKey: ['finance-categories', propertyId, selectedOutlet],
    enabled: !!propertyId && canFinance,
    queryFn: () => api<Category[]>(`${root}/expense-categories?${directoryScope}`),
  });
  const suppliers = useQuery({
    queryKey: ['finance-suppliers', propertyId, selectedOutlet],
    enabled: !!propertyId && canFinance,
    queryFn: () => api<Supplier[]>(`${root}/suppliers?${directoryScope}`),
  });
  const expenses = useQuery({
    queryKey: ['finance-expenses', propertyId, from, to, selectedOutlet],
    enabled: !!propertyId && canFinance && validRange,
    queryFn: () => api<Expense[]>(`${root}/expenses?${range}`),
    refetchOnWindowFocus: true,
  });
  const report = useQuery({
    queryKey: ['finance-report', propertyId, from, to, selectedOutlet],
    enabled: !!propertyId && canFinance && validRange,
    queryFn: () => api<Report>(`${root}/report?${range}`),
    refetchOnWindowFocus: true,
  });
  const recurring = useQuery({
    queryKey: ['finance-recurring', propertyId, selectedOutlet],
    enabled: !!propertyId && canFinance && tab === 'planning',
    queryFn: () => api<Recurring[]>(`${root}/recurring-expenses?${directoryScope}`),
  });
  const budgets = useQuery({
    queryKey: ['finance-budgets', propertyId, selectedOutlet],
    enabled: !!propertyId && canFinance && tab === 'planning',
    queryFn: () => api<Budget[]>(`${root}/budgets?${directoryScope}`),
  });
  const days = useQuery({
    queryKey: ['business-days', propertyId, cashOutlet],
    enabled: !!propertyId && !!cashOutlet && nativeFinance && tab === 'cash',
    queryFn: () =>
      api<BusinessDay[]>(`${root}/business-days?propertyId=${propertyId}&outletId=${cashOutlet}`),
    refetchOnWindowFocus: true,
    refetchInterval: tab === 'cash' ? 30000 : false,
  });
  const currency = property?.baseCurrency;
  const mutate = useMutation({
    networkMode: 'always',
    retry: 0,
    mutationFn: (write: Write) => {
      if (!navigator.onLine) throw new Error('You are offline. Reconnect before saving.');
      return api(write.path, {
        method: write.method ?? 'POST',
        body: write.body === undefined ? undefined : JSON.stringify(write.body),
      });
    },
    onMutate: () => setNotice(''),
    onSuccess: async (result, variables) => {
      await Promise.all(
        [
          'finance-expenses',
          'finance-report',
          'finance-categories',
          'finance-suppliers',
          'finance-recurring',
          'finance-budgets',
          'business-days',
          'finance-close-preview',
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
      setEdit(null);
      const alreadyClosed =
        variables.path.endsWith('/close') &&
        (!result || typeof result !== 'object' || !('countedClosingCashMinor' in result));
      setNoticeTone(alreadyClosed ? 'warning' : 'success');
      setNotice(
        alreadyClosed
          ? 'This business day was already closed. Your counted cash was not applied. Review its saved closeout.'
          : 'Saved successfully. Check refreshed records for the latest totals.',
      );
    },
  });
  const open = (next: Edit) => {
    mutate.reset();
    setEdit(next);
  };
  useEffect(() => {
    setScopeOutlet(initialOutlet || '');
    const params = new URLSearchParams(window.location.search);
    const target =
      params.get('propertyId') === propertyId &&
      (openPage ? initialTab === 'expenses' && params.has('record') : params.has('expense'))
        ? params.get('incurred')
        : null;
    selectTab(target ? 'expenses' : initialTab || 'overview');
    setFrom(target || initialDate || undefined);
    setTo(target || initialDate || undefined);
    setCashSelection(initialOutlet || '');
    setEdit(null);
    setNotice('');
  }, [propertyId, initialDate, initialTab, initialOutlet]);
  const [status, setStatus] = useState('all');
  const list = useList(
    [...(expenses.data ?? [])].sort((a, b) => {
      const id = new URLSearchParams(window.location.search).get(openPage ? 'record' : 'expense');
      return Number(b.id === id) - Number(a.id === id);
    }),
    (e) =>
      [
        e.remarks,
        e.category.name,
        e.supplier?.name,
        e.reference,
        e.status,
        outletName(e.outlet),
      ].join(' '),
    (e) => status === 'all' || e.status === status,
  );
  const pending = expenses.data?.filter((e) => e.status === 'submitted').length;
  const [dayStatus, setDayStatus] = useState('all');
  const dayList = useList(
    days.data ?? [],
    (d) => [d.businessDate, d.status, d.opener?.name].join(' '),
    (d) => dayStatus === 'all' || d.status === dayStatus,
  );
  const openDay = days.data?.find((d) => d.status === 'open');
  const setupReady =
    !categories.isPending &&
    !categories.isError &&
    !suppliers.isPending &&
    !suppliers.isError &&
    !outlets.isPending &&
    !outlets.isError &&
    !properties.isError;
  const hasExpenseCategory = !!categories.data?.some((c) => c.isActive);
  const activeEdit =
    edit?.kind === 'decision'
      ? { ...edit, item: expenses.data?.find((e) => e.id === edit.item.id) ?? edit.item }
      : edit;
  const decisionInvalid =
    activeEdit?.kind === 'decision' &&
    (!expenses.data?.some((e) => e.id === activeEdit.item.id) ||
      expenses.isError ||
      (activeEdit.decision === 'submit' &&
        !['draft', 'rejected'].includes(activeEdit.item.status)) ||
      (activeEdit.decision === 'void' && activeEdit.item.status !== 'approved') ||
      (['approve', 'reject'].includes(activeEdit.decision) &&
        activeEdit.item.status !== 'submitted'));
  const expenseInvalid =
    edit?.kind === 'expense' &&
    !!edit.item &&
    (expenses.isError ||
      !expenses.data?.some(
        (e) => e.id === edit.item!.id && ['draft', 'rejected'].includes(e.status),
      ));
  const dependencyBlocked =
    !property ||
    properties.isError ||
    (['expense', 'recurring', 'budget'].includes(edit?.kind ?? '') && !setupReady) ||
    (['open', 'close', 'movement'].includes(edit?.kind ?? '') &&
      (days.isError || days.isPending || outlets.isError)) ||
    (['category', 'toggle-category'].includes(edit?.kind ?? '') &&
      (categories.isError || categories.isPending)) ||
    (['supplier', 'toggle-supplier'].includes(edit?.kind ?? '') &&
      (suppliers.isError || suppliers.isPending)) ||
    (['generate', 'toggle-recurring'].includes(edit?.kind ?? '') &&
      (recurring.isError || recurring.isPending));
  const cashDayChanged =
    ((edit?.kind === 'close' || edit?.kind === 'movement') &&
      !days.data?.some((d) => d.id === edit.item.id && d.status === 'open')) ||
    (edit?.kind === 'open' && !!openDay);
  const blocked =
    !online || !!decisionInvalid || !!expenseInvalid || !!cashDayChanged || dependencyBlocked;
  const expenseActions = (item: Expense) => (
    <div className="ops-actions">
      {canExpense && ['draft', 'rejected'].includes(item.status) && (
        <>
          <button
            className="ops-button"
            disabled={!online || expenses.isError || !setupReady}
            aria-label={`Edit expense ${item.remarks}`}
            onClick={() => open({ kind: 'expense', item })}
          >
            Edit
          </button>
          <button
            className="ops-button"
            disabled={!online || expenses.isError}
            onClick={() => open({ kind: 'decision', item, decision: 'submit' })}
          >
            Submit
          </button>
        </>
      )}
      {isAdmin && item.status === 'submitted' && (
        <>
          <button
            className="ops-button"
            disabled={!online || expenses.isError || item.createdBy === currentUser()?.id}
            title={
              item.createdBy === currentUser()?.id
                ? 'Another administrator must approve your expense'
                : undefined
            }
            onClick={() => open({ kind: 'decision', item, decision: 'approve' })}
          >
            Approve
          </button>
          <button
            className="ops-button"
            disabled={!online || expenses.isError}
            onClick={() => open({ kind: 'decision', item, decision: 'reject' })}
          >
            Reject
          </button>
          {item.createdBy === currentUser()?.id && <small>Independent approval required</small>}
        </>
      )}
      {isAdmin && item.status === 'approved' && (
        <button
          className="ops-button is-danger"
          disabled={!online || expenses.isError}
          onClick={() => open({ kind: 'decision', item, decision: 'void' })}
        >
          Void
        </button>
      )}
      {item.status === 'voided' && <span>No further actions</span>}
    </div>
  );
  const financeReview = roles.some(
    (r) =>
      r.propertyId === propertyId &&
      !r.outletId &&
      ['accountant', 'group_admin', 'property_admin'].includes(r.role),
  );
  const setTab = openPage || selectTab;
  const tabs = [
    { id: 'overview', label: 'Financial overview' },
    { id: 'expenses', label: 'Expenses & approvals' },
    ...(nativeFinance ? [{ id: 'cash', label: 'Cash & closeout' }] : []),
    ...(financeReview ? [{ id: 'distributions', label: 'Paystack approvals' }] : []),
    { id: 'planning', label: 'Budgets & recurring' },
    ...(isAdmin ? [{ id: 'setup', label: 'Categories & suppliers' }] : []),
  ];
  return (
    <main className="staff-page ops-workspace finance-workspace service-desk" data-finance={tab}>
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Accounts</span>
          <h1>{openPage ? tabs.find((t) => t.id === tab)?.label : 'Finance & closeout'}</h1>
          <p>
            {property
              ? property.name + ' · ' + property.timeZone + ' · ' + property.baseCurrency
              : 'Revenue, expenses and outlet cash'}
          </p>
        </div>
        <div className="ops-actions">
          <button
            className="ops-button"
            disabled={!online || mutate.isPending}
            onClick={() =>
              void client.invalidateQueries({
                predicate: (q) =>
                  typeof q.queryKey[0] === 'string' &&
                  (q.queryKey[0].startsWith('finance-') || q.queryKey[0] === 'business-days'),
              })
            }
          >
            <RefreshCw aria-hidden="true" />
            Refresh
          </button>
          {canFinance && setupReady && !hasExpenseCategory && isAdmin ? (
            <button
              className="ops-button is-primary"
              disabled={!online || mutate.isPending}
              onClick={() => open({ kind: 'category' })}
            >
              <Plus />
              Add expense category
            </button>
          ) : (
            <button
              className="ops-button is-primary"
              disabled={
                !property ||
                !online ||
                !setupReady ||
                !hasExpenseCategory ||
                !canExpense ||
                mutate.isPending
              }
              onClick={() => open({ kind: 'expense' })}
            >
              <Plus aria-hidden="true" />
              Record expense
            </button>
          )}
        </div>
      </header>
      <QueryNotice query={properties} label="Properties" />
      {property && (
        <>
          {!openPage && canFinance && (
            <Tabs items={tabs} active={tab} onChange={setTab} label="Finance views" />
          )}
          <div className="ops-scope">
            {!openPage && (
              <label>
                Property
                <select
                  value={propertyId}
                  disabled={mutate.isPending || !!edit}
                  onChange={(e) => setProperty(e.target.value)}
                >
                  {properties.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!openPage && tab !== 'cash' && (
              <label>
                Reporting scope
                <select
                  value={selectedOutlet}
                  disabled={outlets.isPending || outlets.isError || mutate.isPending || !!edit}
                  onChange={(e) => setScopeOutlet(e.target.value)}
                >
                  {propertyWide && <option value="">All outlets</option>}
                  {outlets.data?.map((o) => (
                    <option key={o.id} value={o.id}>
                      {outletName(o)}
                      {o.status === 'inactive' ? ' (inactive)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {periodTab && (
              <>
                <label>
                  From
                  <input
                    type="date"
                    value={from}
                    disabled={!!edit}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </label>
                <label>
                  To
                  <input
                    type="date"
                    value={to}
                    disabled={!!edit}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </label>
                <div className="desk-period" aria-label="Quick date ranges" role="group">
                  <CalendarDays size={16} aria-hidden />
                  {[
                    { label: 'Today', start: today },
                    { label: 'Last 7 days', start: offset(6) },
                    { label: 'This month', start: today.slice(0, 7) + '-01' },
                  ].map((range) => (
                    <button
                      key={range.label}
                      disabled={!!edit}
                      aria-pressed={from === range.start && to === today}
                      onClick={() => {
                        setFrom(range.start);
                        setTo(today);
                      }}
                    >
                      {range.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            {tab === 'cash' && (
              <label>
                Cash outlet
                <select
                  value={cashOutlet}
                  disabled={!!(openPage && initialOutlet) || days.isFetching || !!edit}
                  onChange={(e) => setCashSelection(e.target.value)}
                >
                  {outlets.data?.map((o) => (
                    <option value={o.id} key={o.id}>
                      {outletName(o)}
                      {o.status === 'inactive' ? ' (inactive)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {!online && (
            <div className="ops-feedback is-warning" role="status">
              Offline. Saved snapshots may be visible; financial changes are paused.
            </div>
          )}
          {notice && (
            <div className={`ops-feedback is-${noticeTone}`} role="status">
              {notice}
            </div>
          )}
          <QueryNotice query={outlets} label="Outlets" />
          {categories.isError && <QueryNotice query={categories} label="Categories" />}
          {suppliers.isError && <QueryNotice query={suppliers} label="Suppliers" />}
          {tab !== 'cash' &&
            tab !== 'setup' &&
            !categories.isPending &&
            !categories.isError &&
            canFinance &&
            !hasExpenseCategory && (
              <div className="ops-feedback is-warning" role="status">
                <span>
                  Add or activate an expense category before recording expenses or schedules.
                </span>
                {isAdmin && (
                  <button className="ops-button" onClick={() => setTab('setup')}>
                    Set up categories
                  </button>
                )}
              </div>
            )}
          {!canFinance ? (
            <Empty title="Finance assignment required">
              Select a property where you have finance access.
            </Empty>
          ) : (
            <>
              {periodTab && !validRange ? (
                <div className="ops-feedback is-error" role="alert">
                  Choose a valid date range. The end date must follow the start date.
                </div>
              ) : null}
              {tab === 'overview' && (
                <Summary
                  items={[
                    {
                      label: 'Net revenue',
                      value:
                        validRange && report.data
                          ? money(report.data.revenueMinor, report.data.currency)
                          : '—',
                      detail: 'Delivered sales less VAT, service and tips',
                      icon: <CircleDollarSign />,
                    },
                    {
                      label: 'Gross profit',
                      value:
                        validRange && report.data?.grossProfitMinor != null
                          ? money(report.data.grossProfitMinor, report.data.currency)
                          : '—',
                      detail: 'Revenue less recorded cost of goods',
                      icon: <ChartNoAxesCombined />,
                    },
                    {
                      label: 'Operating expenses',
                      value:
                        validRange && report.data
                          ? money(report.data.operatingExpenseMinor, report.data.currency)
                          : '—',
                      detail: 'Approved expenses in selected period',
                      icon: <ReceiptText />,
                    },
                    {
                      label: 'Operating contribution',
                      value:
                        validRange && report.data?.operatingContributionMinor != null
                          ? money(report.data.operatingContributionMinor, report.data.currency)
                          : '—',
                      detail: 'Gross profit less operating expenses',
                      icon: <Banknote />,
                    },
                  ]}
                />
              )}
              {tab === 'overview' && validRange && (
                <QueryNotice query={report} label="Financial report" />
              )}

              {financeReview && tab === 'distributions' && (
                <TabPanel id="distributions" active={tab}>
                  <DistributionReview key={propertyId} property={propertyId} />
                </TabPanel>
              )}
              <TabPanel id="overview" active={tab}>
                <Panel
                  title="Financial performance"
                  description={`${selectedOutlet ? outletName(outlets.data?.find((o) => o.id === selectedOutlet)) : 'Entire property'} · ${from} to ${to}`}
                >
                  {validRange && report.data ? (
                    <>
                      <dl className="ops-detail-grid desk-ledger">
                        <div>
                          <dt>Cost of goods</dt>
                          <dd>{money(report.data.costOfGoodsMinor, report.data.currency)}</dd>
                        </div>
                        <div>
                          <dt>Approved expense records</dt>
                          <dd>{report.data.expenseCount}</dd>
                        </div>
                        <div>
                          <dt>Gross margin</dt>
                          <dd>
                            {report.data.grossProfitMinor == null
                              ? 'Cost review required'
                              : report.data.revenueMinor
                                ? `${((report.data.grossProfitMinor / report.data.revenueMinor) * 100).toFixed(1)}%`
                                : 'No revenue in period'}
                          </dd>
                        </div>
                        <div>
                          <dt>Awaiting review · loaded expenses</dt>
                          <dd>{expenses.isError ? 'Unavailable' : (pending ?? 'Loading…')}</dd>
                        </div>
                      </dl>
                      <div className="desk-pivots">
                        <button
                          onClick={() => {
                            setStatus('submitted');
                            list.setSearch('');
                            list.reset();
                            setTab('expenses');
                          }}
                        >
                          Review submitted expenses <ArrowUpRight size={15} />
                        </button>
                        {nativeFinance && (
                          <button
                            onClick={() => {
                              setCashSelection(selectedOutlet);
                              setTab('cash');
                            }}
                          >
                            Check outlet cash <ArrowUpRight size={15} />
                          </button>
                        )}
                      </div>
                      {expenses.data && expenses.data.length >= 1000 && (
                        <p className="ops-feedback is-warning">
                          The review count covers up to 1,000 loaded expenses. Narrow the date range
                          to review older records.
                        </p>
                      )}
                      {report.data.missingCostLines > 0 && (
                        <p className="ops-feedback is-warning">
                          {report.data.missingCostLines} order lines need verified costs. Gross
                          profit and contribution are incomplete until those costs are available.
                        </p>
                      )}
                    </>
                  ) : (
                    <Empty title="Report unavailable">
                      A financial summary appears after a valid date range loads successfully.
                    </Empty>
                  )}
                </Panel>
                <div className="ops-two-column">
                  <Panel
                    title="Expenses by category"
                    description="Approved spending in the selected dates and scope."
                  >
                    {validRange && report.data?.byCategory.length ? (
                      report.data.byCategory.map((c) => (
                        <div className="ops-progress-row" key={c.categoryId}>
                          <div>
                            <strong>{c.name}</strong>
                            <span>
                              {money(c.amountMinor, report.data!.currency)} · {c.count} records
                            </span>
                          </div>
                          <progress
                            aria-label={`${c.name} share of approved expenses`}
                            value={c.amountMinor}
                            max={Math.max(1, report.data!.operatingExpenseMinor)}
                          />
                        </div>
                      ))
                    ) : (
                      <Empty title="No category breakdown">
                        No approved spending is available for this period.
                      </Empty>
                    )}
                  </Panel>
                  <Panel
                    title="Daily approved spending"
                    description="Grouped by the date of each expense."
                  >
                    {validRange && report.data?.daily.length ? (
                      <ul className="ops-records">
                        {report.data.daily.map((d) => (
                          <li key={d.date}>
                            <strong>{d.date}</strong>
                            <span>{money(d.amountMinor, report.data!.currency)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <Empty title="No daily spending">Approved expenses will appear here.</Empty>
                    )}
                  </Panel>
                </div>
              </TabPanel>
              <TabPanel id="expenses" active={tab}>
                <Panel
                  title="Expenses & approvals"
                  description="Draft → submitted → approved or rejected. Only approved expenses contribute to the financial report."
                  actions={<span className="desk-count">{pending ?? '—'} awaiting review</span>}
                >
                  {validRange && <QueryNotice query={expenses} label="Expenses" />}
                  {validRange && expenses.data && (
                    <>
                      <div className="ops-toolbar">
                        <SearchField
                          label="Search expenses"
                          value={list.search}
                          onChange={list.setSearch}
                        />
                        <label>
                          Status
                          <select
                            value={status}
                            onChange={(e) => {
                              setStatus(e.target.value);
                              list.reset();
                            }}
                          >
                            <option value="all">All statuses</option>
                            {['draft', 'submitted', 'approved', 'rejected', 'voided'].map((s) => (
                              <option key={s} value={s}>
                                {human(s)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      {expenses.data.length >= 1000 && (
                        <p className="ops-feedback is-warning">
                          Showing up to 1,000 recent records. Narrow the report dates or outlet
                          scope to find older expenses.
                        </p>
                      )}
                      {!list.rows.length ? (
                        <Empty title="No matching expenses">
                          Adjust your filters or record a new expense.
                        </Empty>
                      ) : (
                        <>
                          <div className="ops-desktop-records">
                            <table className="ops-table">
                              <thead>
                                <tr>
                                  <th>Expense / reference</th>
                                  <th>Category / scope</th>
                                  <th>Amount / payment</th>
                                  <th>Status</th>
                                  <th>Actions</th>
                                </tr>
                              </thead>
                              <tbody>
                                {list.rows.map((e) => (
                                  <tr key={e.id}>
                                    <td>
                                      <strong>{e.remarks}</strong>
                                      <small>
                                        {e.incurredOn.slice(0, 10)} ·{' '}
                                        {e.reference || 'No reference'}
                                      </small>
                                      <small>{e.supplier?.name ?? 'No supplier'}</small>
                                    </td>
                                    <td>
                                      {e.category.name}
                                      <small>{outletName(e.outlet)}</small>
                                    </td>
                                    <td>
                                      <strong>{money(e.amountMinor, e.currency)}</strong>
                                      <small>{human(e.paymentMethod)}</small>
                                    </td>
                                    <td>
                                      <Badge value={e.status} />
                                      {e.decisionReason && <small>{e.decisionReason}</small>}
                                    </td>
                                    <td>{expenseActions(e)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <div className="ops-mobile-records">
                            <ul className="ops-records">
                              {list.rows.map((e) => (
                                <li key={e.id}>
                                  <div>
                                    <strong>{e.remarks}</strong>
                                    <small>
                                      {e.incurredOn.slice(0, 10)} · {e.category.name} ·{' '}
                                      {outletName(e.outlet)}
                                    </small>
                                    <strong>{money(e.amountMinor, e.currency)}</strong>
                                    <small>
                                      {human(e.paymentMethod)} · {e.reference ?? 'No reference'} ·{' '}
                                      {e.supplier?.name ?? 'No supplier'}
                                    </small>
                                    <Badge value={e.status} />
                                    {e.decisionReason && <small>{e.decisionReason}</small>}
                                  </div>
                                  {expenseActions(e)}
                                </li>
                              ))}
                            </ul>
                          </div>
                        </>
                      )}
                      {list.pager}
                    </>
                  )}
                </Panel>
              </TabPanel>
              <TabPanel id="cash" active={nativeFinance ? tab : ''}>
                <Panel
                  title="Outlet cash & business days"
                  description="Cash records are managed per outlet. Closing a business day creates an immutable reconciliation."
                >
                  {cashOutlet && <Settlements key={cashOutlet} outletId={cashOutlet} />}
                  {!cashOutlet ? (
                    <Empty title="No cash outlet available">
                      Create an outlet before opening a business day.
                    </Empty>
                  ) : (
                    <>
                      <QueryNotice query={days} label="Business days" />
                      {days.data && (
                        <>
                          <div className="ops-feedback">
                            <strong>
                              {openDay
                                ? `Open · ${openDay.businessDate.slice(0, 10)}`
                                : 'No open business day'}
                            </strong>
                            <span>
                              {openDay
                                ? `Opening float ${money(openDay.openingFloatMinor, openDay.currency)}`
                                : 'Open a day to record cash movements and cash expenses.'}
                            </span>
                            <div className="ops-actions">
                              {openDay ? (
                                <>
                                  <button
                                    className="ops-button"
                                    disabled={!online || days.isError}
                                    onClick={() => open({ kind: 'movement', item: openDay })}
                                  >
                                    Record movement
                                  </button>
                                  <button
                                    className="ops-button is-primary"
                                    disabled={!online || days.isError}
                                    onClick={() => open({ kind: 'close', item: openDay })}
                                  >
                                    Review & close
                                  </button>
                                </>
                              ) : (
                                <button
                                  className="ops-button is-primary"
                                  disabled={
                                    !online ||
                                    days.isError ||
                                    outlets.data?.find((o) => o.id === cashOutlet)?.status ===
                                      'inactive'
                                  }
                                  onClick={() => open({ kind: 'open' })}
                                >
                                  Open business day
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="ops-toolbar">
                            <SearchField
                              label="Search business days"
                              value={dayList.search}
                              onChange={dayList.setSearch}
                            />
                            <label>
                              Business-day status
                              <select
                                value={dayStatus}
                                onChange={(e) => {
                                  setDayStatus(e.target.value);
                                  dayList.reset();
                                }}
                              >
                                <option value="all">All statuses</option>
                                <option value="open">Open</option>
                                <option value="closed">Closed</option>
                              </select>
                            </label>
                          </div>
                          {days.data.length >= 370 && (
                            <p className="ops-feedback is-warning">
                              Showing the most recent 370 business days for this outlet.
                            </p>
                          )}
                          <ul className="ops-records">
                            {dayList.rows.map((d) => (
                              <li key={d.id}>
                                <div>
                                  <strong>{d.businessDate.slice(0, 10)}</strong>{' '}
                                  <Badge value={d.status} />
                                  <small>
                                    Opening {money(d.openingFloatMinor, d.currency)} ·{' '}
                                    {d.opener?.name ?? 'Staff'}
                                  </small>
                                  {d.status === 'closed' && (
                                    <small>
                                      Expected{' '}
                                      {d.expectedClosingCashMinor == null
                                        ? '—'
                                        : money(d.expectedClosingCashMinor, d.currency)}{' '}
                                      · Counted{' '}
                                      {d.countedClosingCashMinor == null
                                        ? '—'
                                        : money(d.countedClosingCashMinor, d.currency)}{' '}
                                      · Variance{' '}
                                      {d.varianceMinor == null
                                        ? '—'
                                        : money(d.varianceMinor, d.currency)}
                                    </small>
                                  )}
                                </div>
                                <button
                                  className="ops-button"
                                  onClick={() => open({ kind: 'day', item: d })}
                                >
                                  View cash summary
                                </button>
                              </li>
                            ))}
                          </ul>
                          {!dayList.rows.length && (
                            <Empty title="No matching business days">
                              Business days appear after an outlet starts trading.
                            </Empty>
                          )}
                          {dayList.pager}
                        </>
                      )}
                    </>
                  )}
                </Panel>
              </TabPanel>
              <TabPanel id="planning" active={tab}>
                <Planning
                  propertyCurrency={currency ?? ''}
                  budgets={budgets}
                  recurring={recurring}
                  report={validRange ? report.data : undefined}
                  scope={selectedOutlet}
                  online={online && setupReady}
                  hasExpenseCategory={hasExpenseCategory}
                  isAdmin={isAdmin}
                  open={open}
                />
              </TabPanel>
              {isAdmin && (
                <TabPanel id="setup" active={tab}>
                  <div className="ops-two-column">
                    <Panel
                      title="Expense categories"
                      description="Categories are shared across the property. Inactive categories remain in financial history."
                      actions={
                        <button
                          className="ops-button is-primary"
                          disabled={!online || !setupReady}
                          onClick={() => open({ kind: 'category' })}
                        >
                          Add category
                        </button>
                      }
                    >
                      <QueryNotice query={categories} label="Categories" />
                      <SetupList
                        kind="category"
                        records={categories.data ?? []}
                        online={online && !categories.isError}
                        open={open}
                      />
                    </Panel>
                    <Panel
                      title="Suppliers"
                      description="Maintain supplier contacts and availability for all outlets."
                      actions={
                        <button
                          className="ops-button is-primary"
                          disabled={!online || !setupReady}
                          onClick={() => open({ kind: 'supplier' })}
                        >
                          Add supplier
                        </button>
                      }
                    >
                      <QueryNotice query={suppliers} label="Suppliers" />
                      <SetupList
                        kind="supplier"
                        records={suppliers.data ?? []}
                        online={online && !suppliers.isError}
                        open={open}
                      />
                    </Panel>
                  </div>
                </TabPanel>
              )}
              {activeEdit && (
                <Dialog
                  key={JSON.stringify([
                    activeEdit.kind,
                    'item' in activeEdit ? activeEdit.item?.id : '',
                    'decision' in activeEdit ? activeEdit.decision : '',
                  ])}
                  title={titleOf(activeEdit)}
                  busy={mutate.isPending}
                  close={() => {
                    if (!mutate.isPending) setEdit(null);
                  }}
                >
                  <FinanceForm
                    edit={activeEdit}
                    property={property}
                    outlets={outlets.data ?? []}
                    categories={categories.data ?? []}
                    suppliers={suppliers.data ?? []}
                    defaultOutlet={
                      edit?.kind === 'open' || tab === 'cash' ? cashOutlet : selectedOutlet
                    }
                    today={today}
                    busy={mutate.isPending}
                    blocked={blocked}
                    error={
                      cashDayChanged
                        ? 'The open business day changed. Close this panel and review the refreshed cash records.'
                        : decisionInvalid || expenseInvalid
                          ? 'This expense changed. Close the panel and review its current status.'
                          : mutate.error instanceof TypeError
                            ? 'The save could not be confirmed. Check refreshed records before retrying to avoid a duplicate entry.'
                            : (mutate.error?.message ?? '')
                    }
                    save={(w) => mutate.mutate(w)}
                  />
                </Dialog>
              )}
            </>
          )}
        </>
      )}
      {!properties.isPending && !properties.isError && !property && (
        <Empty title="No properties available">
          Your account needs an assigned property to access Finance.
        </Empty>
      )}
    </main>
  );
}
function Planning({
  budgets,
  recurring,
  report,
  scope,
  online,
  isAdmin,
  hasExpenseCategory,
  open,
}: {
  hasExpenseCategory: boolean;
  propertyCurrency: string;
  budgets: ReturnType<typeof useQuery<Budget[]>>;
  recurring: ReturnType<typeof useQuery<Recurring[]>>;
  report?: Report;
  scope: string;
  online: boolean;
  isAdmin: boolean;
  open: (e: Edit) => void;
}) {
  const budgetList = useList(
      budgets.data ?? [],
      (b) => b.name,
      (b) => !scope || !b.outletId || b.outletId === scope,
    ),
    recurringList = useList(
      recurring.data ?? [],
      (r) => r.name + ' ' + r.frequency,
      (r) => !scope || !r.outletId || r.outletId === scope,
    );
  return (
    <div className="ops-two-column">
      <Panel
        title="Budgets"
        description="All budget periods matching the selected outlet. Usage below reflects approved expenses in the report’s selected dates, not the entire budget lifetime."
        actions={
          isAdmin && (
            <button
              className="ops-button is-primary"
              disabled={!online}
              onClick={() => open({ kind: 'budget' })}
            >
              Create budget
            </button>
          )
        }
      >
        <QueryNotice query={budgets} label="Budgets" />
        <SearchField
          label="Search budgets"
          value={budgetList.search}
          onChange={budgetList.setSearch}
        />
        <ul className="ops-records">
          {budgetList.rows.map((b) => {
            const usage = report?.budgets.find((v) => v.id === b.id);
            return (
              <li key={b.id}>
                <div>
                  <strong>
                    {b.name} · {money(b.amountMinor, b.currency)}
                  </strong>
                  <small>
                    {b.periodStart.slice(0, 10)} – {b.periodEnd.slice(0, 10)} ·{' '}
                    {outletName(b.outlet)} · {b.category?.name ?? 'All categories'}
                  </small>
                  {usage && (
                    <small>
                      Selected-period spending {money(usage.spentMinor, b.currency)} ·{' '}
                      {(usage.utilization * 100).toFixed(1)}% of budget · Remaining{' '}
                      {money(usage.remainingMinor, b.currency)}
                    </small>
                  )}
                </div>
                {isAdmin && (
                  <button
                    className="ops-button"
                    disabled={!online || budgets.isError}
                    onClick={() => open({ kind: 'budget', item: b })}
                  >
                    Edit budget
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {!budgetList.rows.length && !budgets.isPending && !budgets.isError && (
          <Empty title="No matching budgets">
            Set spending limits for a category, outlet or the entire property.
          </Empty>
        )}
        {budgetList.pager}
      </Panel>
      <Panel
        title="Recurring expenses"
        description="Maintain recurring schedules, then generate drafts for approval. Schedules are property-wide and may target a specific outlet."
        actions={
          isAdmin && (
            <>
              <button
                className="ops-button"
                disabled={!online || recurring.isError || recurring.isPending}
                onClick={() => open({ kind: 'generate' })}
              >
                Generate due drafts
              </button>
              <button
                className="ops-button is-primary"
                disabled={!online || !hasExpenseCategory}
                onClick={() => open({ kind: 'recurring' })}
              >
                New schedule
              </button>
            </>
          )
        }
      >
        <QueryNotice query={recurring} label="Recurring schedules" />
        <SearchField
          label="Search recurring schedules"
          value={recurringList.search}
          onChange={recurringList.setSearch}
        />
        <ul className="ops-records">
          {recurringList.rows.map((r) => (
            <li key={r.id}>
              <div>
                <strong>
                  {r.name} · {money(r.amountMinor, r.currency)}
                </strong>
                <small>
                  Every {r.interval} {r.frequency} · Next {r.nextDueOn.slice(0, 10)} ·{' '}
                  {r.outletId ? 'Outlet schedule' : 'Property-wide'}
                </small>
                <Badge value={r.isActive ? 'active' : 'paused'} />
              </div>
              {isAdmin && (
                <div className="ops-actions">
                  <button
                    className="ops-button"
                    disabled={!online || recurring.isError}
                    onClick={() => open({ kind: 'recurring', item: r })}
                  >
                    Edit schedule
                  </button>
                  <button
                    className="ops-button"
                    disabled={!online || recurring.isError}
                    onClick={() => open({ kind: 'toggle-recurring', item: r })}
                  >
                    {r.isActive ? 'Pause' : 'Resume'}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {!recurringList.rows.length && !recurring.isPending && !recurring.isError && (
          <Empty title="No matching schedules">
            Create a recurring schedule for predictable operating costs.
          </Empty>
        )}
        {recurringList.pager}
      </Panel>
    </div>
  );
}
function SetupList({
  kind,
  records,
  online,
  open,
}: {
  kind: 'category' | 'supplier';
  records: Array<Category | Supplier>;
  online: boolean;
  open: (e: Edit) => void;
}) {
  const list = useList(
    records,
    (r) => r.name + ('code' in r ? ' ' + r.code : ' ' + (r.email ?? '')),
  );
  return (
    <>
      <SearchField
        label={`Search ${kind === 'category' ? 'categories' : 'suppliers'}`}
        value={list.search}
        onChange={list.setSearch}
      />
      <ul className="ops-records">
        {list.rows.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{r.name}</strong>
              <small>{'code' in r ? r.code : (r.email ?? 'No email')}</small>
              {'contactName' in r && r.contactName && (
                <small>
                  {r.contactName} · {r.phone ?? 'No phone'}
                </small>
              )}
              <Badge value={'isActive' in r ? (r.isActive ? 'active' : 'inactive') : r.status} />
            </div>
            <div className="ops-actions">
              <button
                className="ops-button"
                disabled={!online}
                onClick={() =>
                  open(
                    kind === 'category'
                      ? { kind: 'category', item: r as Category }
                      : { kind: 'supplier', item: r as Supplier },
                  )
                }
              >
                Edit
              </button>
              <button
                className="ops-button"
                disabled={!online}
                onClick={() =>
                  open(
                    kind === 'category'
                      ? { kind: 'toggle-category', item: r as Category }
                      : { kind: 'toggle-supplier', item: r as Supplier },
                  )
                }
              >
                {('isActive' in r ? r.isActive : r.status === 'active') ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {!list.rows.length && (
        <Empty title={`No matching ${kind === 'category' ? 'categories' : 'suppliers'}`}>
          Add a record or change your search.
        </Empty>
      )}
      {list.pager}
    </>
  );
}
