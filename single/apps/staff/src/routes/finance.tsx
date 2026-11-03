import { useWorkspaceScope } from '../lib/workspace-scope.js';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../lib/api.js';
import { hasAnyRole, isAuthenticated } from '../lib/auth.js';

export const Route = createFileRoute('/finance')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
    if (!hasAnyRole(['manager', 'property_admin', 'group_admin'])) throw redirect({ to: '/' });
  },
  component: FinancePage,
});

type Property = { id: string; name: string; baseCurrency: string };
type Outlet = { id: string; nameI18n: Record<string, string> };
type Category = { id: string; code: string; name: string; isActive: boolean };
type Supplier = { id: string; name: string; status: string };
type Expense = {
  id: string;
  incurredOn: string;
  amountMinor: number;
  currency: string;
  status: string;
  remarks: string;
  category: Category;
  supplier?: Supplier | null;
  paymentMethod: string;
};
type Budget = {
  id: string;
  name: string;
  amountMinor: number;
  currency: string;
  periodStart: string;
  periodEnd: string;
};
type Recurring = {
  id: string;
  name: string;
  amountMinor: number;
  currency: string;
  frequency: string;
  nextDueOn: string;
  isActive: boolean;
};
type BusinessDay = {
  id: string;
  businessDate: string;
  status: string;
  openingFloatMinor: number;
  currency: string;
  expectedClosingCashMinor?: number | null;
  countedClosingCashMinor?: number | null;
  varianceMinor?: number | null;
};
type Report = {
  currency: string;
  revenueMinor: number;
  costOfGoodsMinor: number;
  grossProfitMinor: number;
  operatingExpenseMinor: number;
  operatingContributionMinor: number;
  missingCostLines: number;
  byCategory: Array<{ categoryId: string; name: string; amountMinor: number; count: number }>;
  budgets: Array<Budget & { spentMinor: number; remainingMinor: number; utilization: number }>;
};

const today = new Date().toISOString().slice(0, 10);
const monthStart = `${today.slice(0, 7)}-01`;
const money = (minor: number, currency = '') =>
  `${currency} ${(minor / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const nameOf = (outlet: Outlet) => Object.values(outlet.nameI18n)[0] ?? 'Outlet';

function FinancePage() {
  const client = useQueryClient();
  const [propertyId, setPropertyId] = useState('');
  const [outletId, setOutletId] = useState('');
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const properties = useQuery({
    queryKey: ['properties'],
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  useEffect(() => {
    if (!propertyId && properties.data?.[0]) setPropertyId(properties.data[0].id);
  }, [properties.data, propertyId]);
  const property = properties.data?.find((item) => item.id === propertyId);
  const outlets = useQuery({
    queryKey: ['outlets', propertyId],
    enabled: !!propertyId,
    queryFn: () => api<Outlet[]>(`/api/v1/admin/outlets?propertyId=${propertyId}`),
  });
  useEffect(() => {
    if (!outletId || !outlets.data?.some((item) => item.id === outletId))
      setOutletId(outlets.data?.[0]?.id ?? '');
  }, [outletId, outlets.data]);
  useWorkspaceScope({
    propertyId,
    propertyName: property?.name,
    outletId: outletId || undefined,
    outletName: outlets.data?.find((outlet) => outlet.id === outletId)?.nameI18n.en,
  });
  const categories = useQuery({
    queryKey: ['finance-categories', propertyId],
    enabled: !!propertyId,
    queryFn: () =>
      api<Category[]>(`/api/v1/admin/finance/expense-categories?propertyId=${propertyId}`),
  });
  const suppliers = useQuery({
    queryKey: ['finance-suppliers', propertyId],
    enabled: !!propertyId,
    queryFn: () => api<Supplier[]>(`/api/v1/admin/finance/suppliers?propertyId=${propertyId}`),
  });
  const expenses = useQuery({
    queryKey: ['finance-expenses', propertyId, from, to],
    enabled: !!propertyId,
    queryFn: () =>
      api<Expense[]>(
        `/api/v1/admin/finance/expenses?propertyId=${propertyId}&from=${from}&to=${to}`,
      ),
  });
  const recurring = useQuery({
    queryKey: ['finance-recurring', propertyId],
    enabled: !!propertyId,
    queryFn: () =>
      api<Recurring[]>(`/api/v1/admin/finance/recurring-expenses?propertyId=${propertyId}`),
  });
  const days = useQuery({
    queryKey: ['business-days', propertyId, outletId],
    enabled: !!propertyId && !!outletId,
    queryFn: () =>
      api<BusinessDay[]>(
        `/api/v1/admin/finance/business-days?propertyId=${propertyId}&outletId=${outletId}`,
      ),
  });
  const report = useQuery({
    queryKey: ['finance-report', propertyId, from, to],
    enabled: !!propertyId,
    queryFn: () =>
      api<Report>(`/api/v1/admin/finance/report?propertyId=${propertyId}&from=${from}&to=${to}`),
  });
  const openDay = days.data?.find((day) => day.status === 'open');
  const isAdmin = hasAnyRole(['property_admin', 'group_admin']);
  const mutate = useMutation({
    mutationFn: ({
      path,
      method = 'POST',
      body,
    }: {
      path: string;
      method?: string;
      body?: unknown;
    }) => api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }),
    onSuccess: async () => {
      setError('');
      setNotice('Saved and audit logged.');
      await client.invalidateQueries();
    },
    onError: (reason) => {
      setNotice('');
      setError(reason instanceof ApiError ? reason.message : 'Unable to save.');
    },
  });
  const currency = property?.baseCurrency ?? 'NGN';
  const base = useMemo(() => ({ propertyId, currency }), [propertyId, currency]);
  const submit = (event: FormEvent<HTMLFormElement>, action: (values: FormData) => void) => {
    event.preventDefault();
    action(new FormData(event.currentTarget));
    event.currentTarget.reset();
  };
  return (
    <main className="staff-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">CONTROLLED LEDGER</span>
          <h1>Finance & closeout</h1>
          <p>Expenses, approvals, recurring costs, budgets, margin and immutable cash closeouts.</p>
        </div>
      </header>
      <section className="staff-panel">
        <div className="staff-form-grid">
          <label>
            Property
            <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
              {properties.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Outlet
            <select value={outletId} onChange={(e) => setOutletId(e.target.value)}>
              {outlets.data?.map((item) => (
                <option key={item.id} value={item.id}>
                  {nameOf(item)}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        {notice ? <p className="staff-notice">{notice}</p> : null}
        {error ? (
          <p className="staff-error" role="alert">
            {error}
          </p>
        ) : null}
      </section>
      {report.data ? (
        <section className="staff-stats">
          <article>
            <span>Revenue</span>
            <strong>{money(report.data.revenueMinor, report.data.currency)}</strong>
          </article>
          <article>
            <span>Gross profit</span>
            <strong>{money(report.data.grossProfitMinor, report.data.currency)}</strong>
          </article>
          <article>
            <span>Operating expense</span>
            <strong>{money(report.data.operatingExpenseMinor, report.data.currency)}</strong>
          </article>
          <article>
            <span>Contribution</span>
            <strong>{money(report.data.operatingContributionMinor, report.data.currency)}</strong>
          </article>
        </section>
      ) : null}
      <section className="staff-grid staff-grid--two">
        <article className="staff-panel">
          <h2>Record expense</h2>
          <form
            onSubmit={(e) =>
              submit(e, (f) =>
                mutate.mutate({
                  path: '/api/v1/admin/finance/expenses',
                  body: {
                    ...base,
                    outletId: outletId || null,
                    categoryId: String(f.get('categoryId')),
                    supplierId: String(f.get('supplierId')) || null,
                    businessDayId:
                      String(f.get('paymentMethod')) === 'cash' ? (openDay?.id ?? null) : null,
                    incurredOn: String(f.get('incurredOn')),
                    amountMinor: Math.round(Number(f.get('amount')) * 100),
                    paymentMethod: String(f.get('paymentMethod')),
                    reference: String(f.get('reference')) || null,
                    remarks: String(f.get('remarks')),
                  },
                }),
              )
            }
          >
            <div className="staff-form-grid">
              <label>
                Date
                <input name="incurredOn" type="date" defaultValue={today} required />
              </label>
              <label>
                Category
                <select name="categoryId" required>
                  {categories.data
                    ?.filter((item) => item.isActive)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Supplier
                <select name="supplierId">
                  <option value="">No supplier</option>
                  {suppliers.data?.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Amount
                <input name="amount" type="number" min="0.01" step="0.01" required />
              </label>
              <label>
                Payment
                <select name="paymentMethod">
                  <option value="bank">Bank</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                  <option value="room_charge">Room charge</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label>
                Reference
                <input name="reference" maxLength={120} />
              </label>
            </div>
            <label>
              Remarks
              <textarea name="remarks" minLength={3} maxLength={1000} required />
            </label>
            <button disabled={mutate.isPending}>Save draft</button>
          </form>
        </article>
        <article className="staff-panel">
          <h2>Business day</h2>
          {openDay ? (
            <>
              <p>
                <strong>{openDay.businessDate}</strong> is open with{' '}
                {money(openDay.openingFloatMinor, openDay.currency)} float.
              </p>
              <form
                onSubmit={(e) =>
                  submit(e, (f) =>
                    mutate.mutate({
                      path: `/api/v1/admin/finance/business-days/${openDay.id}/movements`,
                      body: {
                        type: String(f.get('type')),
                        ...(String(f.get('type')) === 'adjustment'
                          ? { direction: String(f.get('direction')) }
                          : {}),
                        amountMinor: Math.round(Number(f.get('amount')) * 100),
                        reason: String(f.get('reason')),
                      },
                    }),
                  )
                }
              >
                <div className="staff-form-grid">
                  <label>
                    Movement
                    <select name="type">
                      <option value="paid_in">Paid in</option>
                      <option value="paid_out">Paid out</option>
                      <option value="adjustment">Adjustment</option>
                    </select>
                  </label>
                  <label>
                    Direction
                    <select name="direction">
                      <option value="in">In</option>
                      <option value="out">Out</option>
                    </select>
                  </label>
                  <label>
                    Amount
                    <input name="amount" type="number" min="0.01" step="0.01" required />
                  </label>
                  <label>
                    Reason
                    <input name="reason" minLength={3} required />
                  </label>
                </div>
                <button>Record movement</button>
              </form>
              {isAdmin ? (
                <form
                  onSubmit={(e) =>
                    submit(e, (f) =>
                      mutate.mutate({
                        path: `/api/v1/admin/finance/business-days/${openDay.id}/close`,
                        body: {
                          countedClosingCashMinor: Math.round(Number(f.get('counted')) * 100),
                          notes: String(f.get('notes')) || null,
                        },
                      }),
                    )
                  }
                >
                  <label>
                    Counted closing cash
                    <input name="counted" type="number" min="0" step="0.01" required />
                  </label>
                  <label>
                    Close notes
                    <input name="notes" />
                  </label>
                  <button className="staff-button--danger">Close and calculate variance</button>
                </form>
              ) : null}
            </>
          ) : (
            <form
              onSubmit={(e) =>
                submit(e, (f) =>
                  mutate.mutate({
                    path: '/api/v1/admin/finance/business-days/open',
                    body: {
                      ...base,
                      outletId,
                      businessDate: String(f.get('date')),
                      openingFloatMinor: Math.round(Number(f.get('float')) * 100),
                      notes: String(f.get('notes')) || null,
                    },
                  }),
                )
              }
            >
              <label>
                Business date
                <input name="date" type="date" defaultValue={today} required />
              </label>
              <label>
                Opening float
                <input name="float" type="number" min="0" step="0.01" required />
              </label>
              <label>
                Notes
                <input name="notes" />
              </label>
              <button>Open business day</button>
            </form>
          )}
        </article>
      </section>
      <section className="staff-panel">
        <h2>Expense workflow</h2>
        <div className="staff-table-wrap" tabIndex={0} aria-label="Finance records">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th>Remarks</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {expenses.data?.map((item) => (
                <tr key={item.id}>
                  <td>{item.incurredOn.slice(0, 10)}</td>
                  <td>{item.category.name}</td>
                  <td>{item.remarks}</td>
                  <td>{money(item.amountMinor, item.currency)}</td>
                  <td>{item.status}</td>
                  <td>
                    {['draft', 'rejected'].includes(item.status) ? (
                      <>
                        <button
                          onClick={() => {
                            const remarks = window.prompt('Expense remarks', item.remarks)?.trim();
                            if (!remarks) return;
                            const amount = window.prompt(
                              'Amount',
                              (item.amountMinor / 100).toFixed(2),
                            );
                            if (amount === null) return;
                            const amountMinor = Math.round(Number(amount) * 100);
                            if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
                              setError('Expense amount must be greater than zero.');
                              return;
                            }
                            mutate.mutate({
                              path: `/api/v1/admin/finance/expenses/${item.id}`,
                              method: 'PUT',
                              body: { remarks, amountMinor },
                            });
                          }}
                        >
                          Edit
                        </button>
                        <button
                          onClick={() =>
                            mutate.mutate({
                              path: `/api/v1/admin/finance/expenses/${item.id}/submit`,
                            })
                          }
                        >
                          Submit
                        </button>
                      </>
                    ) : null}
                    {isAdmin && item.status === 'submitted' ? (
                      <>
                        <button
                          onClick={() =>
                            mutate.mutate({
                              path: `/api/v1/admin/finance/expenses/${item.id}/decision`,
                              body: { decision: 'approve', reason: 'Approved after review' },
                            })
                          }
                        >
                          Approve
                        </button>
                        <button
                          onClick={() =>
                            mutate.mutate({
                              path: `/api/v1/admin/finance/expenses/${item.id}/decision`,
                              body: { decision: 'reject', reason: 'Rejected during review' },
                            })
                          }
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                    {isAdmin && item.status === 'approved' ? (
                      <button
                        className="staff-button--danger"
                        onClick={() => {
                          const reason = window.prompt('Reason for voiding this expense')?.trim();
                          if (reason)
                            mutate.mutate({
                              path: `/api/v1/admin/finance/expenses/${item.id}/decision`,
                              body: { decision: 'void', reason },
                            });
                        }}
                      >
                        Void
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {isAdmin ? (
        <section className="staff-grid staff-grid--three">
          <article className="staff-panel">
            <h2>Expense categories</h2>
            <form
              onSubmit={(e) =>
                submit(e, (f) =>
                  mutate.mutate({
                    path: '/api/v1/admin/finance/expense-categories',
                    body: {
                      propertyId,
                      code: String(f.get('code')),
                      name: String(f.get('name')),
                      description: null,
                    },
                  }),
                )
              }
            >
              <label>
                Code
                <input name="code" required pattern="[A-Za-z0-9][A-Za-z0-9_-]*" />
              </label>
              <label>
                Name
                <input name="name" required />
              </label>
              <button>Add category</button>
            </form>
            <ul>
              {categories.data?.map((item) => (
                <li key={item.id}>
                  {item.name}{' '}
                  <small>
                    {item.code} · {item.isActive ? 'active' : 'inactive'}
                  </small>{' '}
                  <button
                    onClick={() => {
                      const name = window.prompt('Category name', item.name)?.trim();
                      if (name)
                        mutate.mutate({
                          path: `/api/v1/admin/finance/expense-categories/${item.id}`,
                          method: 'PUT',
                          body: { name },
                        });
                    }}
                  >
                    Rename
                  </button>{' '}
                  <button
                    onClick={() =>
                      mutate.mutate({
                        path: `/api/v1/admin/finance/expense-categories/${item.id}`,
                        method: 'PUT',
                        body: { isActive: !item.isActive },
                      })
                    }
                  >
                    {item.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </li>
              ))}
            </ul>
          </article>
          <article className="staff-panel">
            <h2>Suppliers</h2>
            <form
              onSubmit={(e) =>
                submit(e, (f) =>
                  mutate.mutate({
                    path: '/api/v1/admin/finance/suppliers',
                    body: {
                      propertyId,
                      name: String(f.get('name')),
                      email: String(f.get('email')) || null,
                    },
                  }),
                )
              }
            >
              <label>
                Name
                <input name="name" required />
              </label>
              <label>
                Email
                <input name="email" type="email" />
              </label>
              <button>Add supplier</button>
            </form>
            <ul>
              {suppliers.data?.map((item) => (
                <li key={item.id}>
                  {item.name} <small>{item.status}</small>{' '}
                  <button
                    onClick={() => {
                      const name = window.prompt('Supplier name', item.name)?.trim();
                      if (name)
                        mutate.mutate({
                          path: `/api/v1/admin/finance/suppliers/${item.id}`,
                          method: 'PUT',
                          body: { name },
                        });
                    }}
                  >
                    Rename
                  </button>{' '}
                  <button
                    onClick={() =>
                      mutate.mutate({
                        path: `/api/v1/admin/finance/suppliers/${item.id}`,
                        method: 'PUT',
                        body: { status: item.status === 'active' ? 'inactive' : 'active' },
                      })
                    }
                  >
                    {item.status === 'active' ? 'Deactivate' : 'Activate'}
                  </button>
                </li>
              ))}
            </ul>
          </article>
          <article className="staff-panel">
            <h2>Budget</h2>
            <form
              onSubmit={(e) =>
                submit(e, (f) =>
                  mutate.mutate({
                    path: '/api/v1/admin/finance/budgets',
                    body: {
                      ...base,
                      outletId: outletId || null,
                      categoryId: String(f.get('categoryId')) || null,
                      name: String(f.get('name')),
                      periodStart: String(f.get('start')),
                      periodEnd: String(f.get('end')),
                      amountMinor: Math.round(Number(f.get('amount')) * 100),
                    },
                  }),
                )
              }
            >
              <label>
                Name
                <input name="name" required />
              </label>
              <label>
                Category
                <select name="categoryId">
                  <option value="">All</option>
                  {categories.data?.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Start
                <input name="start" type="date" defaultValue={monthStart} required />
              </label>
              <label>
                End
                <input name="end" type="date" defaultValue={today} required />
              </label>
              <label>
                Amount
                <input name="amount" type="number" min="0.01" step="0.01" required />
              </label>
              <button>Create budget</button>
            </form>
            {report.data?.budgets.map((item) => (
              <p key={item.id}>
                <strong>{item.name}</strong>
                <br />
                {money(item.spentMinor, item.currency)} / {money(item.amountMinor, item.currency)} (
                {Math.round(item.utilization * 100)}%)
                <br />
                <button
                  onClick={() => {
                    const amount = window.prompt(
                      'Budget amount',
                      (item.amountMinor / 100).toFixed(2),
                    );
                    if (amount === null) return;
                    const amountMinor = Math.round(Number(amount) * 100);
                    if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
                      setError('Budget amount must be greater than zero.');
                      return;
                    }
                    mutate.mutate({
                      path: `/api/v1/admin/finance/budgets/${item.id}`,
                      method: 'PUT',
                      body: { amountMinor },
                    });
                  }}
                >
                  Edit amount
                </button>
              </p>
            ))}
          </article>
          <article className="staff-panel">
            <h2>Recurring expense</h2>
            <form
              onSubmit={(e) =>
                submit(e, (f) =>
                  mutate.mutate({
                    path: '/api/v1/admin/finance/recurring-expenses',
                    body: {
                      ...base,
                      outletId: outletId || null,
                      categoryId: String(f.get('categoryId')),
                      supplierId: null,
                      name: String(f.get('name')),
                      amountMinor: Math.round(Number(f.get('amount')) * 100),
                      frequency: String(f.get('frequency')),
                      interval: 1,
                      startsOn: String(f.get('startsOn')),
                      nextDueOn: String(f.get('startsOn')),
                      endsOn: null,
                      remarks: null,
                    },
                  }),
                )
              }
            >
              <label>
                Name
                <input name="name" required />
              </label>
              <label>
                Category
                <select name="categoryId" required>
                  {categories.data?.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Amount
                <input name="amount" type="number" min="0.01" step="0.01" required />
              </label>
              <label>
                Frequency
                <select name="frequency">
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </label>
              <label>
                Starts
                <input name="startsOn" type="date" defaultValue={today} required />
              </label>
              <button>Create schedule</button>
            </form>
            <button
              onClick={() =>
                mutate.mutate({
                  path: `/api/v1/admin/finance/recurring-expenses/generate/${today}?propertyId=${propertyId}`,
                })
              }
            >
              Generate due drafts
            </button>
            {recurring.data?.map((item) => (
              <p key={item.id}>
                {item.name} · {item.frequency} · next {item.nextDueOn.slice(0, 10)} ·{' '}
                {item.isActive ? 'active' : 'paused'}
                <br />
                <button
                  onClick={() =>
                    mutate.mutate({
                      path: `/api/v1/admin/finance/recurring-expenses/${item.id}`,
                      method: 'PUT',
                      body: { isActive: !item.isActive },
                    })
                  }
                >
                  {item.isActive ? 'Pause' : 'Resume'}
                </button>
              </p>
            ))}
          </article>
        </section>
      ) : null}
    </main>
  );
}
