import { ReasonField } from '@hotelqr/report-ui';
import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CreateExpenseSchema,
  UpdateExpenseSchema,
  CreateExpenseCategorySchema,
  UpdateExpenseCategorySchema,
  CreateSupplierSchema,
  UpdateSupplierSchema,
  CreateBudgetSchema,
  UpdateBudgetSchema,
  CreateRecurringExpenseSchema,
  UpdateRecurringExpenseSchema,
  OpenBusinessDaySchema,
  CreateCashMovementSchema,
  CloseBusinessDaySchema,
  DecideExpenseSchema,
} from '@hotelqr/contracts';
import { api } from '../../lib/api.js';
import { Badge, QueryNotice, human, money, minor } from '../operations/ui.js';
import type {
  Property,
  Outlet,
  Category,
  Supplier,
  BusinessDay,
  Preview,
  Edit,
  Write,
} from './types.js';
import { outletName } from './types.js';

export function FinanceForm({
  edit,
  property,
  outlets,
  categories,
  suppliers,
  defaultOutlet,
  today,
  busy,
  blocked,
  error,
  save,
}: {
  edit: Edit;
  property: Property;
  outlets: Outlet[];
  categories: Category[];
  suppliers: Supplier[];
  defaultOutlet: string;
  today: string;
  busy: boolean;
  blocked: boolean;
  error: string;
  save: (write: Write) => void;
}) {
  const [validation, setValidation] = useState(''),
    [payment, setPayment] = useState(
      edit.kind === 'expense' ? (edit.item?.paymentMethod ?? 'bank') : 'bank',
    ),
    [expenseOutlet, setExpenseOutlet] = useState(
      edit.kind === 'expense'
        ? edit.item
          ? (edit.item.outletId ?? '')
          : defaultOutlet
        : defaultOutlet,
    ),
    [movement, setMovement] = useState('paid_in'),
    [counted, setCounted] = useState(''),
    [review, setReview] = useState('');
  const day =
    'item' in edit && ['close', 'movement', 'day'].includes(edit.kind)
      ? (edit.item as BusinessDay)
      : undefined;
  const preview = useQuery({
    queryKey: ['finance-close-preview', day?.id],
    queryFn: () => api<Preview>(`/api/v1/admin/finance/business-days/${day!.id}/close-preview`),
    enabled: !!day && ['close', 'day'].includes(edit.kind),
    refetchOnWindowFocus: true,
    refetchInterval: edit.kind === 'close' ? 15000 : false,
  });
  const cashDays = useQuery({
    queryKey: ['business-days', property.id, expenseOutlet],
    enabled: edit.kind === 'expense' && payment === 'cash' && !!expenseOutlet,
    queryFn: () =>
      api<BusinessDay[]>(
        `/api/v1/admin/finance/business-days?propertyId=${property.id}&outletId=${expenseOutlet}`,
      ),
    refetchOnWindowFocus: true,
  });
  const openDay = cashDays.data?.find((d) => d.status === 'open');
  const base = { propertyId: property.id, currency: property.baseCurrency };
  const val = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
  const optional = (f: FormData, k: string) => val(f, k) || null;
  const reviewToken = JSON.stringify([
    edit,
    day?.id,
    preview.data?.expectedClosingCashMinor,
    counted,
  ]);
  const reviewRequired = [
    'decision',
    'close',
    'generate',
    'toggle-category',
    'toggle-supplier',
    'toggle-recurring',
  ].includes(edit.kind);
  const needsPreview = edit.kind === 'close' && (preview.isPending || preview.isError);
  const variance =
    preview.isSuccess && counted !== '' && Number.isFinite(Number(counted)) && Number(counted) >= 0
      ? Math.round(Number(counted) * 100) - preview.data.expectedClosingCashMinor
      : undefined;
  const cashBlocked =
    edit.kind === 'expense' &&
    payment === 'cash' &&
    (!openDay || cashDays.isError || cashDays.isPending || !expenseOutlet);
  const endpoint = '/api/v1/admin/finance';
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || blocked || needsPreview || cashBlocked) return;
    setValidation('');
    const f = new FormData(event.currentTarget);
    let request: Write;
    try {
      if (reviewRequired && review !== reviewToken)
        throw new Error('Review and confirm this action before saving.');
      switch (edit.kind) {
        case 'expense': {
          const body = edit.item
            ? UpdateExpenseSchema.parse({
                remarks: val(f, 'remarks'),
                amountMinor: minor(f.get('amount')),
              })
            : CreateExpenseSchema.parse({
                ...base,
                outletId: expenseOutlet || null,
                categoryId: val(f, 'categoryId'),
                supplierId: optional(f, 'supplierId'),
                businessDayId: payment === 'cash' ? openDay!.id : null,
                incurredOn: val(f, 'incurredOn'),
                amountMinor: minor(f.get('amount')),
                paymentMethod: payment,
                reference: optional(f, 'reference'),
                remarks: val(f, 'remarks'),
              });
          request = {
            path: endpoint + '/expenses' + (edit.item ? '/' + edit.item.id : ''),
            method: edit.item ? 'PUT' : 'POST',
            body,
          };
          break;
        }
        case 'decision':
          request = {
            path: `${endpoint}/expenses/${edit.item.id}/${edit.decision === 'submit' ? 'submit' : 'decision'}`,
            body:
              edit.decision === 'submit'
                ? undefined
                : DecideExpenseSchema.parse({ decision: edit.decision, reason: val(f, 'reason') }),
          };
          break;
        case 'category':
          request = {
            path: endpoint + '/expense-categories' + (edit.item ? '/' + edit.item.id : ''),
            method: edit.item ? 'PUT' : 'POST',
            body: edit.item
              ? UpdateExpenseCategorySchema.parse({
                  name: val(f, 'name'),
                  description: optional(f, 'description'),
                })
              : CreateExpenseCategorySchema.parse({
                  propertyId: property.id,
                  code: val(f, 'code'),
                  name: val(f, 'name'),
                  description: optional(f, 'description'),
                }),
          };
          break;
        case 'supplier': {
          const values = {
            name: val(f, 'name'),
            email: optional(f, 'email'),
            contactName: optional(f, 'contactName'),
            phone: optional(f, 'phone'),
          };
          request = {
            path: endpoint + '/suppliers' + (edit.item ? '/' + edit.item.id : ''),
            method: edit.item ? 'PUT' : 'POST',
            body: edit.item
              ? UpdateSupplierSchema.parse(values)
              : CreateSupplierSchema.parse({ propertyId: property.id, ...values }),
          };
          break;
        }
        case 'budget': {
          const values = {
            name: val(f, 'name'),
            outletId: optional(f, 'outletId'),
            categoryId: optional(f, 'categoryId'),
            periodStart: val(f, 'periodStart'),
            periodEnd: val(f, 'periodEnd'),
            amountMinor: minor(f.get('amount')),
          };
          if (values.periodStart > values.periodEnd)
            throw new Error('Budget end date must follow its start date.');
          request = {
            path: endpoint + '/budgets' + (edit.item ? '/' + edit.item.id : ''),
            method: edit.item ? 'PUT' : 'POST',
            body: edit.item
              ? UpdateBudgetSchema.parse(values)
              : CreateBudgetSchema.parse({ ...base, ...values }),
          };
          break;
        }
        case 'recurring': {
          const values = {
            name: val(f, 'name'),
            outletId: optional(f, 'outletId'),
            categoryId: val(f, 'categoryId'),
            supplierId: optional(f, 'supplierId'),
            amountMinor: minor(f.get('amount')),
            frequency: val(f, 'frequency'),
            interval: Number(val(f, 'interval')),
            startsOn: val(f, 'startsOn'),
            nextDueOn: val(f, 'nextDueOn'),
            endsOn: optional(f, 'endsOn'),
            remarks: optional(f, 'remarks'),
          };
          if (values.endsOn && values.endsOn < values.startsOn)
            throw new Error('Schedule end date must follow its start date.');
          if (
            values.nextDueOn < values.startsOn ||
            (values.endsOn && values.nextDueOn > values.endsOn)
          )
            throw new Error('Next due date must be within the schedule dates.');
          request = {
            path: endpoint + '/recurring-expenses' + (edit.item ? '/' + edit.item.id : ''),
            method: edit.item ? 'PUT' : 'POST',
            body: edit.item
              ? UpdateRecurringExpenseSchema.parse(values)
              : CreateRecurringExpenseSchema.parse({ ...base, ...values }),
          };
          break;
        }
        case 'open':
          request = {
            path: endpoint + '/business-days/open',
            body: OpenBusinessDaySchema.parse({
              ...base,
              outletId: defaultOutlet,
              businessDate: val(f, 'businessDate'),
              openingFloatMinor: minor(f.get('float'), true),
              notes: optional(f, 'notes'),
            }),
          };
          break;
        case 'movement':
          request = {
            path: `${endpoint}/business-days/${edit.item.id}/movements`,
            body: CreateCashMovementSchema.parse({
              type: movement,
              ...(movement === 'adjustment' ? { direction: val(f, 'direction') } : {}),
              amountMinor: minor(f.get('amount')),
              reason: val(f, 'reason'),
              reference: optional(f, 'reference'),
            }),
          };
          break;
        case 'close':
          request = {
            path: `${endpoint}/business-days/${edit.item.id}/close`,
            body: CloseBusinessDaySchema.parse({
              countedClosingCashMinor: minor(f.get('counted'), true),
              notes: optional(f, 'notes'),
            }),
          };
          break;
        case 'generate':
          request = {
            path: `${endpoint}/recurring-expenses/generate/${today}?propertyId=${property.id}`,
          };
          break;
        case 'toggle-category':
          request = {
            path: `${endpoint}/expense-categories/${edit.item.id}`,
            method: 'PUT',
            body: { isActive: !edit.item.isActive },
          };
          break;
        case 'toggle-supplier':
          request = {
            path: `${endpoint}/suppliers/${edit.item.id}`,
            method: 'PUT',
            body: { status: edit.item.status === 'active' ? 'inactive' : 'active' },
          };
          break;
        case 'toggle-recurring':
          request = {
            path: `${endpoint}/recurring-expenses/${edit.item.id}`,
            method: 'PUT',
            body: { isActive: !edit.item.isActive },
          };
          break;
        default:
          return;
      }
      save(request);
    } catch (e) {
      setValidation(
        e instanceof Error && 'issues' in e
          ? (e as Error & { issues: Array<{ message: string }> }).issues
              .map((i) => i.message)
              .join(' ')
          : e instanceof Error
            ? e.message
            : 'Check the entered values.',
      );
    }
  }
  const selectOutlet = (value?: string | null) => (
    <label>
      Expense / budget scope
      <select name="outletId" defaultValue={value === undefined ? defaultOutlet : (value ?? '')}>
        <option value="">Property-wide</option>
        {outlets.map((o) => (
          <option key={o.id} value={o.id}>
            {outletName(o)}
          </option>
        ))}
      </select>
    </label>
  );
  const categorySelect = (value?: string, required = false) => (
    <label>
      Category
      <select name="categoryId" defaultValue={value ?? ''} required={required}>
        <option value="">{required ? 'Choose category' : 'All categories'}</option>
        {categories
          .filter((c) => c.isActive || c.id === value)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {!c.isActive ? ' (inactive)' : ''}
            </option>
          ))}
      </select>
    </label>
  );
  const supplierSelect = (value?: string | null) => (
    <label>
      Supplier
      <select name="supplierId" defaultValue={value ?? ''}>
        <option value="">No supplier</option>
        {suppliers
          .filter((s) => s.status === 'active' || s.id === value)
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.status !== 'active' ? ' (inactive)' : ''}
            </option>
          ))}
      </select>
    </label>
  );
  const amountField = (value?: number, currency = property.baseCurrency) => (
    <label>
      Amount ({currency})
      <input
        name="amount"
        type="number"
        min="0.01"
        max="20000000"
        step="0.01"
        defaultValue={value === undefined ? '' : (value / 100).toFixed(2)}
        required
      />
    </label>
  );
  const text = (label: string, name: string, value = '', max = 160, required = true) => (
    <label>
      {label}
      <input name={name} defaultValue={value} maxLength={max} required={required} />
    </label>
  );
  const date = (label: string, name: string, value: string) => (
    <label>
      {label}
      <input name={name} type="date" defaultValue={value.slice(0, 10)} required />
    </label>
  );
  if (edit.kind === 'day')
    return (
      <>
        <QueryNotice query={preview} label="Cash summary" />
        {preview.data && (
          <>
            <CashPreview preview={preview.data} />
            <h3>Cash movements</h3>
            {!preview.data.movements.length ? (
              <p>No manual cash movements recorded.</p>
            ) : (
              <ul className="ops-records">
                {preview.data.movements.map((m) => (
                  <li key={m.id}>
                    <div>
                      <strong>
                        {human(m.type)} · {money(m.signedAmountMinor, preview.data.currency)}
                      </strong>
                      <small>{m.reason}</small>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {!!preview.data.shifts?.length && (
              <>
                <h3>Cashier shifts</h3>
                <ul className="ops-records">
                  {preview.data.shifts.map((s) => (
                    <li key={s.id}>
                      <strong>{s.registerName}</strong>
                      <span>
                        Collected {money(s.collectedMinor, preview.data!.currency)} ·{' '}
                        {s.countedMinor === null || s.expectedMinor === null
                          ? 'Open'
                          : 'Variance ' +
                            money(s.countedMinor - s.expectedMinor, preview.data!.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3>Cash attributed to bills</h3>
            {!preview.data.cashOrders.length ? (
              <p>No cash attributed to bills in this business day.</p>
            ) : (
              <ul className="ops-records">
                {preview.data.cashOrders.map((o, index) => (
                  <li key={o.id + String(index)}>
                    <strong>#{o.number}</strong>
                    <span>{money(o.totalMinor, preview.data.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </>
    );
  return (
    <form
      className="ops-form"
      onSubmit={submit}
      onChange={(e) => {
        if (!(e.target instanceof HTMLInputElement && e.target.type === 'checkbox')) setReview('');
      }}
    >
      <p>
        {property.name} · {property.baseCurrency}.{' '}
        {['open', 'movement', 'close'].includes(edit.kind)
          ? `Cash outlet: ${outletName(outlets.find((o) => o.id === (day?.outletId ?? defaultOutlet)))}`
          : 'Amounts and dates are saved to this property’s financial records.'}
      </p>
      {edit.kind === 'expense' && (
        <>
          {!edit.item && (
            <>
              {date('Expense date', 'incurredOn', today)}
              {categorySelect(undefined, true)}
              {supplierSelect()}
              <label>
                Outlet scope
                <select value={expenseOutlet} onChange={(e) => setExpenseOutlet(e.target.value)}>
                  <option value="">Property-wide</option>
                  {outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {outletName(o)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Payment method
                <select value={payment} onChange={(e) => setPayment(e.target.value)}>
                  {['bank', 'cash', 'card', 'room_charge', 'other'].map((s) => (
                    <option key={s} value={s}>
                      {human(s)}
                    </option>
                  ))}
                </select>
              </label>
              {text('Payment reference', 'reference', '', 120, false)}
            </>
          )}
          {amountField(edit.item?.amountMinor, edit.item?.currency)}
          <label className="span-2">
            Remarks
            <textarea
              name="remarks"
              defaultValue={edit.item?.remarks ?? ''}
              minLength={3}
              maxLength={1000}
              required
              rows={4}
            />
          </label>
          {edit.item && (
            <p>
              Editing changes the amount and remarks and returns this expense to draft. Other saved
              details are retained.
            </p>
          )}
          {payment === 'cash' && !edit.item && (
            <p className="ops-feedback is-warning">
              {openDay && !cashDays.isError
                ? `This cash expense will use the open business day ${openDay.businessDate.slice(0, 10)}. Approval records the paid-out movement.`
                : 'Choose an outlet with an open business day before recording a cash expense.'}
            </p>
          )}
        </>
      )}
      {edit.kind === 'decision' && (
        <>
          <dl className="ops-detail-grid">
            <div>
              <dt>Expense</dt>
              <dd>{edit.item.remarks}</dd>
            </div>
            <div>
              <dt>Amount</dt>
              <dd>{money(edit.item.amountMinor, edit.item.currency)}</dd>
            </div>
            <div>
              <dt>Category</dt>
              <dd>{edit.item.category.name}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <Badge value={edit.item.status} />
              </dd>
            </div>
          </dl>
          {edit.decision !== 'submit' && (
            <label className="span-2">
              Decision reason
              <ReasonField
                category="finance"
                name="reason"
                minLength={3}
                maxLength={500}
                required
              />
            </label>
          )}
          <p>
            {edit.decision === 'void'
              ? 'Voiding reverses an approved expense. Cash expenses require the original business day to remain open.'
              : edit.decision === 'submit'
                ? 'Submit this expense for independent administrator review.'
                : 'Approval of your own expense is prevented. Cash approvals also update the original open business day.'}
          </p>
        </>
      )}
      {edit.kind === 'category' && (
        <>
          {!edit.item && (
            <label>
              Code
              <input name="code" required maxLength={60} pattern="[A-Za-z0-9][A-Za-z0-9_-]*" />
            </label>
          )}
          {text('Category name', 'name', edit.item?.name ?? '', 120)}
          <label className="span-2">
            Description
            <textarea
              name="description"
              maxLength={500}
              defaultValue={edit.item?.description ?? ''}
            />
          </label>
        </>
      )}
      {edit.kind === 'supplier' && (
        <>
          {text('Supplier name', 'name', edit.item?.name ?? '')}
          {text('Contact name', 'contactName', edit.item?.contactName ?? '', 160, false)}
          <label>
            Email
            <input
              name="email"
              type="email"
              maxLength={254}
              defaultValue={edit.item?.email ?? ''}
            />
          </label>
          <label>
            Phone
            <input
              name="phone"
              type="tel"
              minLength={7}
              maxLength={32}
              defaultValue={edit.item?.phone ?? ''}
            />
          </label>
        </>
      )}
      {edit.kind === 'budget' && (
        <>
          {text('Budget name', 'name', edit.item?.name ?? '')}
          {selectOutlet(edit.item?.outletId)}
          {categorySelect(edit.item?.categoryId ?? undefined)}
          {amountField(edit.item?.amountMinor, edit.item?.currency)}
          {date('Period start', 'periodStart', edit.item?.periodStart ?? `${today.slice(0, 7)}-01`)}
          {date('Period end', 'periodEnd', edit.item?.periodEnd ?? today)}
        </>
      )}
      {edit.kind === 'recurring' && (
        <>
          {text('Schedule name', 'name', edit.item?.name ?? '')}
          {selectOutlet(edit.item?.outletId)}
          {categorySelect(edit.item?.categoryId, true)}
          {supplierSelect(edit.item?.supplierId)}
          {amountField(edit.item?.amountMinor, edit.item?.currency)}
          <label>
            Frequency
            <select name="frequency" defaultValue={edit.item?.frequency ?? 'monthly'}>
              {['daily', 'weekly', 'monthly', 'yearly'].map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
          <label>
            Repeat every (intervals)
            <input
              name="interval"
              type="number"
              min="1"
              max="365"
              step="1"
              defaultValue={edit.item?.interval ?? 1}
              required
            />
          </label>
          {date('Starts on', 'startsOn', edit.item?.startsOn ?? today)}
          {date('Next due on', 'nextDueOn', edit.item?.nextDueOn ?? today)}
          <label>
            Ends on (optional)
            <input type="date" name="endsOn" defaultValue={edit.item?.endsOn?.slice(0, 10) ?? ''} />
          </label>
          <label className="span-2">
            Remarks
            <textarea name="remarks" maxLength={1000} defaultValue={edit.item?.remarks ?? ''} />
          </label>
        </>
      )}
      {edit.kind === 'open' && (
        <>
          {date('Business date', 'businessDate', today)}
          <label>
            Opening float ({property.baseCurrency})
            <input name="float" type="number" min="0" max="20000000" step="0.01" required />
          </label>
          <label className="span-2">
            Notes
            <textarea name="notes" maxLength={1000} />
          </label>
        </>
      )}
      {edit.kind === 'movement' && (
        <>
          <label>
            Cash movement
            <select value={movement} onChange={(e) => setMovement(e.target.value)}>
              <option value="paid_in">Paid in</option>
              <option value="paid_out">Paid out</option>
              <option value="adjustment">Adjustment</option>
            </select>
          </label>
          {movement === 'adjustment' && (
            <label>
              Adjustment direction
              <select name="direction">
                <option value="in">In</option>
                <option value="out">Out</option>
              </select>
            </label>
          )}
          {amountField(undefined, edit.item.currency)}
          {text('Reference', 'reference', '', 120, false)}
          <label className="span-2">
            Reason
            <ReasonField category="finance" name="reason" minLength={3} maxLength={500} required />
          </label>
        </>
      )}
      {edit.kind === 'close' && (
        <>
          <div className="span-2">
            <QueryNotice query={preview} label="Closing preview" />
            {preview.data && <CashPreview preview={preview.data} />}
          </div>
          <label>
            Counted closing cash ({edit.item.currency})
            <input
              name="counted"
              type="number"
              min="0"
              max="20000000"
              step="0.01"
              required
              value={counted}
              onChange={(e) => setCounted(e.target.value)}
            />
          </label>
          <div className="desk-variance" aria-live="polite" data-balanced={variance === 0}>
            <small>Projected variance</small>
            <strong>
              {variance === undefined
                ? 'Enter counted cash'
                : variance === 0
                  ? 'Balanced'
                  : money(Math.abs(variance), edit.item.currency) +
                    (variance < 0 ? ' short' : ' over')}
            </strong>
          </div>
          <label className="span-2">
            Close notes
            <textarea name="notes" maxLength={1000} />
          </label>
          <p className="ops-feedback is-warning">
            Closing is final. Cash movements and approvals against this business day will be blocked
            after closeout. The server recalculates the final expected cash balance.
          </p>
        </>
      )}
      {edit.kind === 'generate' && (
        <p className="ops-feedback is-warning">
          Generate expense drafts due through {today} for every active recurring schedule in{' '}
          {property.name}. New drafts still require submission and approval.
        </p>
      )}
      {edit.kind.startsWith('toggle-') && 'item' in edit && edit.item && (
        <p>
          Change the availability of “{'name' in edit.item ? edit.item.name : ''}”. Existing
          financial history is retained.
        </p>
      )}
      {reviewRequired && (
        <label className="ops-review">
          <input
            type="checkbox"
            checked={review === reviewToken}
            onChange={(e) => setReview(e.target.checked ? reviewToken : '')}
          />
          I have reviewed the details and confirm this action.
        </label>
      )}
      {(validation || error) && (
        <div className="ops-feedback is-error" role="alert">
          {validation || error}
        </div>
      )}
      {blocked && (
        <p className="ops-feedback is-warning">
          Saving is paused while offline or while required financial data is unavailable. Your
          entries are retained.
        </p>
      )}
      <div className="ops-actions">
        <button
          className={`ops-button ${edit.kind === 'close' || (edit.kind === 'decision' && edit.decision === 'void') ? 'is-danger' : 'is-primary'}`}
          disabled={
            busy ||
            blocked ||
            needsPreview ||
            cashBlocked ||
            (reviewRequired && review !== reviewToken)
          }
        >
          {busy ? 'Saving…' : submitLabel(edit)}
        </button>
      </div>
    </form>
  );
}
export function submitLabel(edit: Edit) {
  switch (edit.kind) {
    case 'expense':
      return edit.item ? 'Save expense' : 'Save draft';
    case 'category':
      return 'Save category';
    case 'supplier':
      return 'Save supplier';
    case 'budget':
      return 'Save budget';
    case 'recurring':
      return 'Save schedule';
    case 'open':
      return 'Open business day';
    case 'movement':
      return 'Record movement';
    case 'close':
      return 'Close business day';
    case 'decision':
      return `${human(edit.decision)} expense`;
    case 'generate':
      return 'Generate due drafts';
    default:
      return 'Confirm change';
  }
}
export function CashPreview({ preview }: { preview: Preview }) {
  return (
    <dl className="ops-detail-grid desk-reconcile">
      <div>
        <dt>Opening float</dt>
        <dd>{money(preview.openingFloatMinor, preview.currency)}</dd>
      </div>
      <div>
        <dt>Completed cash sales</dt>
        <dd>{money(preview.cashSalesMinor, preview.currency)}</dd>
      </div>
      <div>
        <dt>Net cash movements</dt>
        <dd>{money(preview.movementNetMinor, preview.currency)}</dd>
      </div>
      <div>
        <dt>Expected closing cash</dt>
        <dd>{money(preview.expectedClosingCashMinor, preview.currency)}</dd>
      </div>
    </dl>
  );
}
