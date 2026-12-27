import { Link } from '@tanstack/react-router';
import { storePages, type StorePage } from '../lib/store-pages.js';
import { zipSync, strToU8 } from 'fflate';
import { stockWorkbook } from './stock-workbook.js';
import QRCode from 'qrcode';
import { stockFile, stockPhoto } from './stock-import.js';
import { useRef, useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Boxes,
  AlarmClock,
  ArrowDownToLine,
  ClipboardList,
  Plus,
  Printer,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { QueryNotice } from './operations/ui.js';
import './store-board.css';
type Choice = { id: string; name: string };
type Values = Record<string, string>;
type Form = {
  action: string;
  label: string;
  fields: { key: string; label: string; type: string; optional: boolean; options?: Choice[] }[];
};
type Doc = {
  seen?: boolean;
  id: string;
  revision: number;
  ref: string;
  kind: string;
  state: string;
  date: string;
  product: string;
  location: string;
  details: Values;
  audit: string[];
  evidence?: string[];
  open: boolean;
  late: boolean;
  actions: Form[];
};
type Row = {
  source?: string;
  allocation?: string;
  section: string;
  product: string;
  location: string;
  detail: string;
  alert: string;
  date: string;
};
export type StoreData = Data;
export { Editor as StoreEditor };
type Data = {
  dashboard?: {
    blind: boolean;
    planning?: {
      item: string;
      location: string;
      source: string;
      blocked: boolean;
      free: number;
      cover: number | null;
      atRisk: number;
      expires: number | null;
      units: number;
      recent: number;
      reorder: number;
      pack: number;
      variance: number;
      waste: number;
      risks: string[];
    }[];
    binProgress: { document: string; total: number; done: number }[];
    health?: { item: string; location: string; free: number; low: boolean }[];
    codes?: { item: string; code: string }[];
    movement?: { day: string; received: number; issued: number }[];
  };
  activation?: {
    id: string;
    name: string;
    total: number;
    ready: number;
    shared: number;
    gaps: string[];
  }[];
  reportStart?: string;
  reportEnd?: string;
  redistributions?: Values[];
  outstanding?: { id: string; loc: string; label: string; amount: string; day: string }[];
  supplierNames?: string[];
  extraReports?: string[];
  proposals?: { source: string; supplier: string; name: string; lines: string; cost: number }[];
  readiness: number;
  property: string;
  staffName: string;
  products: {
    id: string;
    costMinor?: number | null;
    coded?: boolean;
    opened?: string[];
    missingCost?: boolean;
    tracked?: boolean;
    active?: boolean;
    sku: string;
    name: string;
    unit: string;
  }[];
  currency: string;
  today: string;
  valuation: string | null;
  missing: number;
  records: Doc[];
  rows: Row[];
  forms: Form[];
  locations: Choice[];
  policy: Values;
  rules: { item: string; source: string; pack: number }[];
};
const rollout = [
  [
    'Classify',
    'Classify products',
    'Group similar products by use. Tracking and selling prices remain unchanged.',
  ],

  [
    'Location',
    'Define locations',
    'Outlets are already listed. Add separate stores only where stock changes custody.',
  ],
  [
    'Delegate',
    'Assign responsibility',
    'Choose a custodian, counter and independent reviewer for each location.',
  ],
  [
    'CostSheet',
    'Check unit costs',
    'Use verified costs per base unit. The price charged to guests stays unchanged.',
  ],
  [
    'Intake',
    'Count opening stock',
    'Start with shared stock for untracked items. Approval enables stock deductions. Count each unit only once.',
  ],
  [
    'RouteStock',
    'Connect sales',
    'Use only for outlets with a local opening balance. Skip this step if stock is shared.',
  ],
  [
    'Conversion',
    'Set package sizes',
    'Define the smallest pack first. Use base as the first parent.',
  ],
  [
    'SupplyRoute',
    'Route outlet stock',
    'Check the balance at the supplying store. Only route locations that draw from a different store.',
  ],
  ['Rule', 'Set reorder levels', 'Choose the pack size, minimum, target and preferred supplier.'],
  [
    'Controls',
    'Set review limits',
    'Agree invoice tolerance, recount value and lead time with Finance.',
  ],
  [
    'Recipe',
    'Verify consumption',
    'Choose estimate mode first. Test ingredients and serving sizes before enabling deductions.',
  ],
  [
    'Stocktake',
    'Reconcile a shift',
    'Submit a blind count and review discrepancies before expanding to another outlet.',
  ],
  [
    'Certificate',
    'Certify the opening',
    'Ask an independent reviewer to check quantities and countersign. Changes require a new review.',
  ],
] as const;
const guidance: Values = {
  Certificate:
    'Certify an existing count for opening, closing or activation. Outstanding reservations, active counts and missing costs block certification. A second manager must countersign.',
  Conversion:
    'A tray with 6 base units can be used as the parent for a carton of 4 trays. Use SKU=2 carton in a recipe. Each approved pack is fixed for that stock unit.',
  OpeningLedger:
    'Enter debit account, credit account and amount per line. Post only opening entries missing from the automatic stock journal. One approved opening is allowed per location.',
  StatementCase:
    'Log the unexplained bank reference and amount. An independent reviewer records the outcome here. Allocate the payment separately after verification.',

  BinRound:
    'List every bin holding the same product, separated by commas. Counters submit one bin at a time. Any stock movement invalidates the entire round. Reconcile differences separately.',
  UsageShift:
    'Count the opening balance for the ingredient at its selling outlet. Close after all shift orders have been completed. The review uses saved sales recipes for orders placed during the shift.',
  BottleRound:
    'Measure an open bottle in ml. Choose the ingredient and a single serving product at this outlet. Record additions, spills and other uses at handover. This review does not post a stock adjustment.',
  EventPlan:
    'Enter occupied rooms or expected guests and servings per 100. The plan compares the recipe with available stock at the selected location.',
  CompanyBill:
    'Use a reconciled local folio. Transfer only unpaid accommodation and extras. Check the remaining room balance before taking further payment.',
  GuestAdvance:
    'Use only for advances received outside the POS. Record the payment on the folio before reconciling it. Available advances are applied first.',
  CompanyReceipt:
    'Use the original company transfer reference and the same department. Only record payments received outside the POS.',
  SpreadCost:
    'Move a portion of a posted operating expense to another department. The total hotel expense stays the same.',
  CashAllocation:
    'Allocate one bank credit to closed tills at the same outlet. Partial deposits are supported. Check all amounts against the statement.',
  InviteBids:
    'Choose 2–10 suppliers with distinct email addresses. Enter up to 20 products. Each supplier receives one private quotation after approval.',

  CaseFile:
    'Record the original document reference and assign a colleague to investigate. They can attach a photo before an independent review.',
  CountZone:
    'Assign a shelf to one counter. Enter SKU,0 per row. Active assignments cannot share a product in this location. Review and post corrections separately.',
  DepositTill:
    'Use the net counted cash after removing the opening float. An independent reviewer confirms the reference before posting.',
  PostStay:
    'Select the department for this local stay. Only changes since the last posting are recognised. Meals billed to the room already appear in sales.',
  Tender:
    'Select two suppliers with verified addresses. After independent approval each receives a private invitation to submit a quotation.',
  TempSwap:
    'The original and substitute must use the same unit. Approval changes new sales through the selected date. Verify allergens first.',
  Closing25:
    'Enter a trading date after closing all tills. Review sales, variance, settlements and missing costs. This review does not lock the accounting period.',
  Briefing:
    'Daily inventory summary to your registered staff email after 07:00 hotel time. Choose Off to unsubscribe.',
  Route25:
    'Set a financial approval threshold in major currency units. Two reviews require three different people, including the requester.',
  ...{
    Controls:
      'Invoice tolerance applies to the total only. Quantities must match goods received. Zero keeps exact matching. Set a recount value in whole currency units.',
    Simulation:
      'Enter the cost and selling price per unit and the number of units. This model never changes live prices.',
    GuestCharge:
      'Only for a local guest folio. Enter the approved final amount and a unique receipt reference. Approval deducts stock and adds the amount to the room bill once. Do not also enter a POS sale.',
    CashCount:
      'Enter cash counted in minor units. For NGN, enter 100000 for ₦1,000. Differences are recorded for review.',
    Isolate:
      'Isolate one unique lot at this location. Other lots remain available. An independent administrator can release or write off the isolated units.',
    Supply:
      'Generate transfer requests from source to destination using destination reorder levels. Requests require approval. Choose Off to stop.',
    BuyPlan:
      'Generate purchase requests from supplier rules using current unit costs. Requires a current budget. A new approved plan replaces the location’s previous one.',
    Cycle:
      'Schedule a blind location count without pausing sales. A separate reviewer must approve the count. Choose Off to cancel future runs.',
    Depreciate:
      'Straight-line estimate from approval date with zero residual value. Enter the acquisition cost and useful life in months. No automatic financial posting.',
    Zone: 'Enter the aisle, bin label and numerical picking order. Approved shipments appear in Picking list.',
    Dispose:
      'Permanently write off this isolated quantity. Check the physical batch and enter the reason.',
  },
  VendorBalance:
    'Enter the supplier balance in minor units. The review compares it with posted invoices less payments and credits.',
  Bottle:
    'Record one bottle by tag. Use the tare weight and actual density for this product. The volume is an estimate only.',
  Serving:
    'Enter batch ingredient cost, portion count, loss allowance, labour and overhead in minor units and selling price per portion. This calculation does not update prices.',
  LaundryBatch:
    'Track custody and returns only. Record stock movements using the linen shipment workflow.',
  ClosePeriod:
    'Close only completed hotel days. An independent reviewer confirms the cumulative inventory journal snapshot.',
  Entry:
    'Post an adjusting entry between two configured accounts. Use a unique voucher reference. Do not duplicate automatic stock entries.',
  Gift: 'Enter SKU,quantity. Approval removes the units from stock. Do not also record the issue through the till.',
  CostSheet:
    'Enter SKU,1,unit cost. Approval replaces catalogue costs only. Selling prices and existing stock values stay unchanged.',
  RouteStock:
    'Enter SKU,1 for each product. After approval, sales at this outlet will draw from its opening balance instead of shared stock.',
  Recall:
    'This blocks the affected product at every location holding the named batch. Another administrator must release it.',
  Seal: 'A second administrator confirms the snapshot. Stock movements and new reservations here will stop until local midnight.',
  Petty:
    'Record an actual cash movement and a unique voucher reference. An independent reviewer checks the balance.',
  Minibar:
    'Only use for a separately billed charge. Do not sell the same units through POS. A reviewer must record the external receipt.',
  Restock:
    'Prepare a requisition for items at or below their minimum. Select the supplying store first and the receiving location second.',
  VendorReturn:
    'Choose an approved invoice with a balance due. On approval these units leave inventory and the credit reduces the payable.',
  Linen:
    'Choose the source and destination stores for the physical linen and count the units on arrival.',
  Limit:
    'Set the maximum amount for new purchase approvals in this location. Zero blocks approval.',
  Target:
    'Enter a target gross margin from 1 to 99 percent. Recommendations never change selling prices.',

  Stocktake:
    'Count every tracked balance at the chosen location. Pausing movements can interrupt sales for the selected duration (15–120 minutes). Release the pause when counting is done. If stock changes before approval, reopen and recount.',
  Intake:
    'Use only for products without movements at this location. A second person approves all rows together.',
  Order:
    'Choose an active budget and supplier. Match deliveries at the agreed unit prices. Finance checks each invoice before posting.',
  Shipment:
    'Order quantities in base units. Separate staff sign for dispatch and receipt. Short deliveries remain in transit until reconciled.',
  Delegate:
    'Give the inventory grant in SKU & Barcodes first. Duties stay within assigned outlets. The approval ceiling applies per purchase order.',
  Pack: 'Register an additional stock-only barcode. Use SKU & Barcodes to configure a selling pack.',
  Payment:
    'This records an existing payment. A second person confirms the entry. No bank transfer is initiated.',
  Subscribe: 'Read the latest scheduled summary under Digest. Select Off to stop.',
  Deposit:
    'Choose a container SKU and enter the deposit per container. Record each refund against the same document.',
  Issue:
    'Record internal consumption. For a billable minibar item, use the till to avoid deducting stock twice.',
  Production:
    'Enter the number of recipe batches. Record measured output when the batch is complete.',
  Opening:
    'One opening per item and location. Approval starts tracking. Check the sales location in Product Studio.',
  Transfer:
    'Select where stock leaves and where it will be received. A different person confirms delivery.',
  Purchase:
    'Choose a current Finance budget. Enter cost per unit before entering the delivery and matching the invoice.',
  Recipe:
    'Enter tracked ingredients in their smallest units. Choose one deduction point per product.',
  Policy: 'Applies property-wide. Reviewed mode sends direct movements through this workspace.',
  Count: 'If stock moves before approval, cancel or reject the old count and schedule another.',
};
function Reference({ value }: { value: string }) {
  const [uri, setUri] = useState('');
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const details = marker.current?.closest('details');
    if (!details) return;
    const build = () => {
      if (details.open) void QRCode.toDataURL(value, { width: 112, margin: 2 }).then(setUri);
    };
    details.addEventListener('toggle', build);
    build();
    return () => details.removeEventListener('toggle', build);
  }, [value]);
  return uri ? (
    <img width={112} height={112} alt={'Document ' + value} src={uri} />
  ) : (
    <span ref={marker} />
  );
}
function Evidence({ path }: { path: string }) {
  const [photo, show] = useState(''),
    [error, fail] = useState(false);
  return photo ? (
    <img className="store-photo" alt="Submitted evidence" src={'data:image/jpeg;base64,' + photo} />
  ) : (
    <button
      type="button"
      onClick={() =>
        void api<{ image: string }>(path)
          .then((r) => show(r.image))
          .catch(() => fail(true))
      }
    >
      {error ? 'Retry photo' : 'View photo'}
    </button>
  );
}
function Editor({
  initial,
  data,
  doc,
  form,
  close,
  saved,
  path,
}: {
  initial?: Values;
  data: Data;
  doc?: Doc;
  form: Form;
  close: () => void;
  saved: () => void;
  path: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const request = useRef(crypto.randomUUID());
  const [values, edit] = useState<Values>(
    form.action === 'Policy' ? { threshold: '0', notice: '24', ...data.policy } : initial || {},
  );
  const [busy, wait] = useState(false),
    [error, fail] = useState('');
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const pack = data.rules.find((r) => r.item === values.item && r.source === values.source)?.pack;
  function change(key: string, value: string) {
    request.current = crypto.randomUUID();
    edit({ ...values, [key]: value });
    fail('');
  }
  const [preview, train] = useState(false),
    [evidence, photo] = useState(''),
    [fileBusy, reading] = useState(false);
  const amounts = (values.allocation || '')
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(/[,;\t]/)[1]?.trim());
  const net =
    amounts.every((x) => x && /^-?\d+(\.\d{1,2})?$/.test(x)) &&
    /^\d+(\.\d{1,2})?$/.test(values.fees || '')
      ? (amounts.reduce((sum, x) => sum + Math.round(Number(x) * 100), 0) -
          Math.round(Number(values.fees) * 100)) /
        100
      : null;
  const receipt = ['Intake', 'Unload'].includes(form.action);
  const cols =
    form.action === 'VendorImport'
      ? 'Supplier,email,contact'
      : ['Classify', 'SupplyRoute'].includes(form.action)
        ? 'SKU'
        : receipt
          ? 'SKU,quantity,cost,batch,expiry'
          : ['Offer', 'Order', 'CostSheet', 'Amend'].includes(form.action)
            ? 'SKU,quantity,cost'
            : 'SKU,quantity';
  async function submit() {
    if (busy) return;
    wait(true);
    fail('');
    try {
      const result = await api<{ state: string }>(path, {
        method: 'POST',
        body: JSON.stringify({
          request: request.current,
          action: form.action,
          id: doc?.id,
          revision: doc?.revision,
          values,
          preview,
          evidence: evidence || undefined,
        }),
      });
      if (preview) {
        wait(false);
        fail('Practice complete. Result would be ' + result.state + '. Nothing was saved.');
        return;
      }
      saved();
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Please check the details and retry.');
      wait(false);
    }
  }
  return (
    <dialog
      className="stock-editor"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-labelledby="stock-editor-title"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <header>
          <h2 id="stock-editor-title">{form.label}</h2>
          <button type="button" disabled={busy} onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        {doc ? (
          <p>
            {doc.ref} · {doc.kind} · {doc.state}
            <br />
            {doc.product} · {doc.location}
            <br />
            {Object.entries(doc.details)
              .map(([k, v]) => k + ' ' + v)
              .join(' · ')}
          </p>
        ) : (
          guidance[form.action] && <p>{guidance[form.action]}</p>
        )}
        {form.fields.some((f) => f.key === 'recipe') && (
          <Ingredients26 data={data} values={values} change={change} />
        )}
        {form.action === 'InviteBids' && (
          <div className="stock-tools">
            {data.supplierNames?.map((n) => (
              <button
                type="button"
                key={n}
                disabled={values.vendors?.split('\n').includes(n)}
                onClick={() => change('vendors', [values.vendors, n].filter(Boolean).join('\n'))}
              >
                {n}
              </button>
            ))}
          </div>
        )}
        {form.action === 'CashAllocation' && (
          <div className="stock-import">
            <strong>Outstanding cash</strong>
            {data.outstanding
              ?.filter((t) => t.loc === values.source)
              .map((t) => (
                <button
                  type="button"
                  key={t.id}
                  disabled={values.allocation?.includes(t.id)}
                  onClick={() =>
                    change(
                      'allocation',
                      [values.allocation, t.id + ',' + (+t.amount / 100).toFixed(2)]
                        .filter(Boolean)
                        .join('\n'),
                    )
                  }
                >
                  {t.label} · {t.day} · {(+t.amount / 100).toFixed(2)}
                </button>
              ))}
            <small>
              Select a department to see tills. Edit the amounts below for a split deposit.
            </small>
          </div>
        )}
        {form.fields.some((f) => f.key === 'lines') && (
          <div className="stock-import">
            <strong>{cols}</strong>
            <small>
              Paste spreadsheet rows or upload CSV or Excel (.xlsx). Use the first sheet, one line
              {form.action === 'VendorImport'
                ? 'per supplier, up to 100 unique names and email addresses.'
                : cols === 'SKU'
                  ? 'per SKU. Classification does not start tracking. For routing choose the selling outlet first, then the stock source.'
                  : 'per SKU and prices per base unit.'}{' '}
              {receipt ? 'Expiry is optional. Use YYYY-MM-DD.' : ''}
            </small>
            <button
              type="button"
              onClick={() => download([cols.split(',')], form.action + '-template')}
            >
              Download CSV template
            </button>
            <label>
              Import rows
              <input
                type="file"
                accept=".xlsx,.csv,.tsv"
                disabled={busy || fileBusy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  reading(true);
                  e.target.value = '';
                  try {
                    change(
                      'lines',
                      [
                        values.lines,
                        (await stockFile(file)).replace(/^(SKU|Supplier,email,contact)\r?\n/i, ''),
                      ]
                        .filter(Boolean)
                        .join('\n'),
                    );
                  } catch {
                    fail(
                      'Check your file format, sheet and row count. Use up to 500 rows and 1 MB.',
                    );
                  } finally {
                    reading(false);
                  }
                }}
              />
            </label>
            <label>
              Add product
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value)
                    change(
                      'lines',
                      [
                        values.lines,
                        e.target.value + ',1' + (receipt ? ',,' : cols.endsWith('cost') ? ',' : ''),
                      ]
                        .filter(Boolean)
                        .join('\n'),
                    );
                }}
              >
                <option value="">Select a SKU…</option>
                {data.products?.map((p) => (
                  <option key={p.sku} value={p.sku}>
                    {p.name} · {p.sku} · {p.unit}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {form.action === 'EmailOrder' && (
          <p>
            Confirm the supplier email against the approved order. Signing and submitting queues a
            real email. If the delivery status is uncertain, contact the supplier before sending a
            copy.
          </p>
        )}
        {form.action === 'BankBatch' && net !== null && Number.isFinite(net) && (
          <p role="status">
            Expected net deposit · {data.currency} {net.toFixed(2)} · {amounts.length} allocations{' '}
            {values.net && Number(values.net) !== net && ' · Check statement amount'}
          </p>
        )}
        {form.action === 'BankBatch' && (
          <div className="stock-import">
            <label>
              Statement CSV · payment reference, amount
              <input
                type="file"
                accept=".csv,.tsv,text/csv"
                disabled={busy || fileBusy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  e.target.value = '';
                  reading(true);
                  try {
                    if (file.size > 100000) throw Error();
                    const lines = (await file.text()).trim().split(/\r?\n/);
                    if (/^(payment( id| reference)?|reference|id)[,;\t]/i.test(lines[0]))
                      lines.shift();
                    if (
                      !lines.length ||
                      lines.length > 200 ||
                      lines.some((l) => !/^([^,;\t]+)[,;\t]\s*-?\d+(\.\d{1,2})?\s*$/.test(l))
                    )
                      throw Error();
                    change('allocation', lines.join('\n'));
                  } catch {
                    fail(
                      'Check your statement. Use up to 200 rows with two columns and negative amounts for refunds.',
                    );
                  } finally {
                    reading(false);
                  }
                }}
              />
            </label>
            <small>
              Review each payment and enter the bank fees and net deposit from the statement. Use
              negative amounts for refunds. A second reviewer must approve.
            </small>
          </div>
        )}
        {form.action === 'Roster' && (
          <p>
            Count in base units. Each product can belong to one active shift at this location. Sign
            again at handover.
          </p>
        )}
        {form.action === 'Award' && (
          <p>
            Compare at least two current supplier quotes. Approval records the choice. Create the
            purchase order separately.
          </p>
        )}
        {form.fields.map((f) => {
          const props = {
            required: !f.optional,
            value: values[f.key] || '',
            onChange: (e: { target: { value: string } }) => change(f.key, e.target.value),
          };
          return (
            <label key={f.key}>
              {f.label}
              {f.optional ? ' (optional)' : ''}
              {f.type === 'decimal' ? ' · ' + data.currency : ''}
              {f.options ? (
                <select {...props}>
                  <option value="">{f.options.length ? 'Choose…' : 'No options available'}</option>
                  {f.options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              ) : f.type === 'lines' ? (
                <textarea
                  {...props}
                  rows={6}
                  placeholder={
                    ['bins', 'vendors'].includes(f.key)
                      ? f.label
                      : form.action === 'CashAllocation'
                        ? 'Till ID,amount'
                        : f.key === 'allocation'
                          ? 'Payment reference,amount'
                          : f.key === 'recipe'
                            ? 'SUGAR = 100 g'
                            : cols
                  }
                />
              ) : (
                <input
                  {...props}
                  placeholder={f.key === 'signature' ? data.staffName : undefined}
                  type={f.type === 'decimal' ? 'number' : f.type}
                  min={f.type === 'date' ? data.today : '0'}
                  step={f.type === 'decimal' ? '0.01' : undefined}
                />
              )}
              {pack && f.key === 'qty' && (
                <small>
                  {pack} per pack · {Math.floor(+props.value / pack)} packs and{' '}
                  {+props.value % pack} loose
                </small>
              )}
            </label>
          );
        })}
        {[
          'Invoice',
          'Bill',
          'Loss',
          'Incident',
          'Unload',
          'Investigate',
          'CheckIn',
          'Finish',
          'Explain25',
          'Count25',
          'CaseFile',
          'DepositTill',
        ].includes(form.action) && (
          <label>
            Attach photo (optional)
            <input
              type="file"
              accept="image/*"
              disabled={busy || fileBusy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                photo('');
                request.current = crypto.randomUUID();
                if (!file) return;
                reading(true);
                try {
                  photo(await stockPhoto(file));
                } catch {
                  fail('Could not attach photo. Use a smaller image.');
                } finally {
                  reading(false);
                }
              }}
            />
            {evidence && (
              <img width={96} alt="Attachment preview" src={'data:image/jpeg;base64,' + evidence} />
            )}
          </label>
        )}
        <label className="stock-practice">
          <input
            type="checkbox"
            checked={preview}
            onChange={(e) => {
              train(e.target.checked);
              fail('');
              request.current = crypto.randomUUID();
            }}
          />
          Practice only · validate without saving
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy || fileBusy} className="stock-primary">
          {busy
            ? 'Checking…'
            : preview
              ? 'Run practice'
              : doc
                ? 'Confirm · ' + form.label
                : 'Submit · ' + form.label}
        </button>
      </form>
    </dialog>
  );
}
export { download as downloadStock };
function download(lines: string[][], title: string, excel = false) {
  const file = excel
    ? new Blob([new Uint8Array(stockWorkbook(lines))], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
    : new Blob(
        [
          '\ufeff' +
            lines
              .map((line) =>
                line
                  .map(
                    (v) => '"' + (/^[\s=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"',
                  )
                  .join(','),
              )
              .join('\r\n'),
        ],
        { type: 'text/csv;charset=utf-8' },
      );
  const a = document.createElement('a');
  a.download = title + (excel ? '.xlsx' : '.csv');
  a.href = URL.createObjectURL(file);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const reportCols = ['section', 'location', 'product', 'detail', 'alert', 'date'] as const;
function InventoryDesk({
  page,
  data,
  launch,
  choose,
}: {
  page: StorePage['id'];
  data: Data;
  launch: (form: Form, initial?: Values) => void;
  choose: (report: string, location?: string) => void;
}) {
  const [query, setQuery] = useState(''),
    [openingLocation, selectLocation] = useState(''),
    [columns, setColumns] = useState<readonly string[]>(reportCols),
    [focus, setFocus] = useState('Stock'),
    [where, setWhere] = useState(''),
    [cost, setCost] = useState(''),
    [price, setPrice] = useState(''),
    [quantity, setQuantity] = useState('1');
  const purchase = data.forms.find((f) => f.action === 'Order'),
    opening = data.forms.find((f) => f.action === 'Intake');
  const submit = (action: string) => data.forms.find((f) => f.action === action);
  const searchItems = data.products.filter((i) =>
    (i.name + ' ' + i.sku).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const filtered = searchItems.filter((i) =>
    openingLocation && i.opened ? !i.opened.includes(openingLocation) : !i.tracked,
  );
  const uncosted = searchItems.filter((i) => i.missingCost);
  const costs = submit('CostSheet');
  const product = Number(cost),
    selling = Number(price),
    qty = Number(quantity);
  const selected = reportCols.filter((k) => columns.includes(k));
  const report = data.rows.filter((r) => r.section === focus && (!where || where === r.location));
  const width = Math.max(
    ...data.locations.map(
      (o) => data.rows.filter((r) => r.section === 'Stock' && r.location === o.name).length,
    ),
    1,
  );
  const groups = [
    [
      'Stock cards',
      'Daily close',
      'Stock cover',
      'Shift accountability',
      'Custody history',
      'Supplier price alerts',
      'Room clearance',
    ],
    [
      'Profit and loss',
      'Balance sheet',
      'Changes in equity',
      'Cash flow',
      'Combined journal',
      'Bank reconciliation',
    ],
  ];
  if ((page === 'purchasing' && !purchase) || (page === 'setup' && !opening)) return null;
  return (
    <section className="stock-panel stock23">
      {page === 'levels' && (
        <>
          <header>
            <div>
              <small>Daily operations</small>
              <h2>Stock by location</h2>
            </div>
            <div className="stock-tools">
              {['Custody', 'Refill', 'Keg', 'MatchBank', 'Equipment'].map(submit).map(
                (o) =>
                  o && (
                    <button key={o.action} onClick={() => launch(o)}>
                      {o.label}
                    </button>
                  ),
              )}
            </div>
          </header>
          <div className="stock23-locations">
            {data.locations.map((o) => {
              const balances = data.rows.filter(
                  (r) => r.section === 'Stock' && r.location === o.name,
                ),
                low = balances.filter((r) => r.alert).length;
              return (
                <button
                  type="button"
                  key={o.id}
                  onClick={() => {
                    choose('Stock', o.name);
                    setWhere(o.name);
                  }}
                >
                  <strong>{o.name}</strong>
                  <small>
                    {balances.length
                      ? balances.length + ' balances · ' + low + ' low'
                      : 'No balance recorded'}
                  </small>
                  <span>
                    <i style={{ width: (balances.length / width) * 100 + '%' }} />
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
      {page === 'setup' && opening && (
        <details>
          <summary>Prepare opening count · {filtered.length} matching products</summary>
          <p>
            Start with a physical count. Download an Excel sheet, enter quantity, unit cost and
            batch for each counted SKU, and remove unused rows. Use one sheet per location. Expiry
            is optional.
          </p>
          <div className="stock-tools">
            <input
              value={query}
              aria-label="Filter opening count"
              placeholder="Product or SKU"
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              disabled={!filtered.length || filtered.length > 500}
              onClick={() =>
                download(
                  [
                    ['SKU', 'quantity', 'cost', 'batch', 'expiry'],
                    ...filtered.map((i) => [i.sku, '', '', '', '']),
                  ],
                  'Opening-' + data.today,
                  true,
                )
              }
            >
              Download opening sheet
            </button>
            {costs && (
              <label>
                Count location
                <select
                  aria-label="Count location"
                  value={openingLocation}
                  onChange={(e) => selectLocation(e.target.value)}
                >
                  <option value="">Untracked products</option>
                  {data.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              onClick={() =>
                launch(opening, openingLocation ? { source: openingLocation } : undefined)
              }
            >
              Import counted stock
            </button>
            {costs && (
              <>
                <button
                  disabled={!uncosted.length || uncosted.length > 500}
                  onClick={() =>
                    download(
                      [['SKU', 'quantity', 'cost'], ...uncosted.map((i) => [i.sku, '1', ''])],
                      'Missing-costs-' + data.today,
                      true,
                    )
                  }
                >
                  Download missing costs ({uncosted.length})
                </button>
                <button onClick={() => launch(costs)}>Import unit costs</button>
              </>
            )}
          </div>
          <small>
            Up to 500 rows per import. Choose a location to exclude existing balances. Enter the
            confirmed physical quantity, cost per base unit and batch. Keep quantity at 1 on the
            separate cost sheet.
          </small>
        </details>
      )}
      {page === 'purchasing' && purchase && (
        <details open>
          <summary>Supplier order drafts · {data.proposals?.length || 0}</summary>
          <p>
            Review suggested transfers first. Quantities use full packs and active supplier
            contracts. Check pending orders and select a budget before submitting.
          </p>
          {!data.proposals?.length && <small>No replenishment drafts are ready.</small>}
          {(data.proposals || []).map((p, i) => (
            <div className="stock-tools" key={i}>
              <b>{p.name}</b>
              {data.locations.find((l) => l.id === p.source)?.name} · {p.lines.split('\n').length}{' '}
              lines · {data.currency} {(p.cost / 100).toFixed(2)}
              <button
                onClick={() =>
                  launch(purchase, {
                    source: p.source,
                    supplier: p.supplier,
                    lines: p.lines,
                    note: 'Replenishment review ' + data.today,
                  })
                }
              >
                Review draft
              </button>
            </div>
          ))}
        </details>
      )}
      {page === 'reports' && data.valuation != null && (
        <details>
          <summary>Finance and profitability</summary>
          <p>
            Provisional figures include posted inventory, eligible sales, payments and approved
            expenses. Review missing costs, refunds, opening entries and external transactions
            before sign-off. Default period begins on 1 January.
          </p>
          <div className="stock-tools">
            {groups[1].map((s) => (
              <button key={s} onClick={() => choose(s)}>
                {s}
              </button>
            ))}
          </div>
          <h3>Profit simulator</h3>
          <div className="stock-tools">
            {(
              [
                ['Unit cost', cost, setCost],
                ['Net selling price', price, setPrice],
                ['Units sold', quantity, setQuantity],
              ] as const
            ).map(([name, n, change]) => (
              <label key={name}>
                {name}
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={n}
                  onChange={(e) => change(e.target.value)}
                />
              </label>
            ))}
          </div>
          <output>
            {cost && price && selling > 0 && product >= 0 && Number.isSafeInteger(qty) && qty > 0
              ? 'Gross profit ' +
                data.currency +
                ' ' +
                ((selling - product) * qty).toFixed(2) +
                ' · Margin ' +
                ((100 * (selling - product)) / selling).toFixed(1) +
                '%'
              : 'Enter unit cost, net price and quantity to estimate gross profit.'}
          </output>
        </details>
      )}
      {page === 'reports' && (
        <details>
          <summary>Report builder and stock cards</summary>
          <div className="stock-tools">
            {groups[0]
              .filter((name) => data.extraReports?.includes(name))
              .map((name) => (
                <button key={name} onClick={() => choose(name)}>
                  {name}
                </button>
              ))}
          </div>
          <div className="stock-tools">
            <select
              aria-label="Report to export"
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
            >
              {Array.from(new Set(['Stock', ...(data.extraReports || [])]))
                .sort()
                .map((x) => (
                  <option key={x}>{x}</option>
                ))}
            </select>
            <select
              aria-label="Export location"
              value={where}
              onChange={(e) => setWhere(e.target.value)}
            >
              <option value="">All accessible locations</option>
              {data.locations.map((l) => (
                <option key={l.id}>{l.name}</option>
              ))}
            </select>
          </div>
          <div className="stock-tools">
            {reportCols.map((x) => (
              <label key={x}>
                <input
                  type="checkbox"
                  checked={columns.includes(x)}
                  onChange={(e) =>
                    setColumns(e.target.checked ? [...columns, x] : columns.filter((c) => c !== x))
                  }
                />
                {x}
              </label>
            ))}
            <button
              disabled={!selected.length || !report.length}
              onClick={() =>
                download(
                  [selected, ...report.map((r) => selected.map((k) => r[k]))],
                  focus + '-' + data.today,
                  true,
                )
              }
            >
              Export {report.length} rows
            </button>
          </div>
          <small>
            Exports the loaded report. Stock cards show the latest 1,000 movements in the selected
            period.
          </small>
        </details>
      )}
    </section>
  );
}

function ShiftDesk({
  user,
  data,
  path,
  launch,
  choose,
}: {
  data: Data;
  path: string;
  user: string;
  launch: (form: Form, initial?: Values) => void;
  choose: (section: string) => void;
}) {
  const [mode, setMode] = useState(''),
    [page, turn] = useState(0),
    [text, type] = useState(''),
    [term, search] = useState(''),
    [account, exact] = useState('');
  const journal = data.forms.some((f) => f.action === 'BankBatch');
  const history = useQuery({
    queryKey: ['movement', user, path, mode, page, term, account, data.reportStart, data.reportEnd],
    queryFn: () =>
      api<{ rows: Row[]; more: boolean }>(
        path +
          '?history=' +
          mode +
          '&page=' +
          page +
          '&search=' +
          encodeURIComponent(term) +
          (mode === 'journal' && data.reportStart
            ? '&start=' +
              data.reportStart +
              '&end=' +
              data.reportEnd +
              '&account=' +
              encodeURIComponent(account)
            : ''),
      ),
    enabled: !!mode && (mode === 'stock' || journal),
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });
  const changes = history.data?.rows || [];
  const batch = data.forms.find((f) => f.action === 'BankBatch');
  const focus = [
    'Account activity',
    'Correction trail',
    'Activation checks',
    'Investigation desk',
    'Custody exceptions',
    'Supplier inbox',
    'Till reconciliation',
    'Department results',
    'Guest balances',
    'Stock recovery',
    'Briefing delivery',
    'Notification devices',
    'Combined purchasing',
    'Demand outlook',
    'Usage exceptions',
    'Settlement queue',
    'Department ledger',
    'Period exceptions',
    'Recipe demand',
    'Ingredient comparison',
    'Shift sheets',
  ];
  const reports = focus
    .map((name) => ({ name, count: data.rows.filter((r) => r.section === name).length }))
    .filter((r) => r.count);
  return (
    <section className="stock-panel shift-desk">
      <header>
        <h3>Shift desk</h3>
        <small>
          {data.products.filter((i) => i.tracked).length} of {data.products.length} products tracked
        </small>
      </header>
      <div className="stock-tools">
        {data.forms
          .filter((f) =>
            [
              'Roster',
              'CaseFile',
              'CountZone',
              'TempSwap',
              'Tender',
              'DepositTill',
              'PostStay',
              'Closing25',
              'Briefing',
              'Route25',
              'Emergency',
              'Award',
              'RecipeChange',
              'Buffet',
              'Breakdown',
              'Replacement',
              'AutoDep',
              'BankBatch',
              'Claim',
            ].includes(f.action),
          )
          .map((f) => (
            <button key={f.action} onClick={() => launch(f)}>
              {f.label}
            </button>
          ))}
      </div>
      {!!reports.length && (
        <div className="shift-signals">
          {reports.map((r) => (
            <button key={r.name} onClick={() => choose(r.name)}>
              {r.name}
              <strong>{r.count}</strong>
            </button>
          ))}
        </div>
      )}
      <div className="stock-tools">
        {(journal ? ['stock', 'journal', 'settlements'] : ['stock']).map((m) => (
          <button
            key={m}
            aria-expanded={mode === m}
            onClick={() => {
              exact('');
              setMode(mode === m ? '' : m);
              turn(0);
              type('');
              search('');
            }}
          >
            {m === 'stock'
              ? 'Stock movement history'
              : m === 'settlements'
                ? 'All unsettled payments'
                : 'Accounting journal history'}
          </button>
        ))}
      </div>
      {journal && data.rows.some((r) => r.section === 'Account activity') && (
        <details>
          <summary>Trace account activity to journal entries</summary>
          <div className="signals26">
            {data.rows
              .filter((r) => r.section === 'Account activity')
              .map((r) => (
                <button
                  key={r.detail}
                  onClick={() => {
                    const acc = r.detail.split(' · Debit ')[0];
                    setMode('journal');
                    type('');
                    search('');
                    exact(acc);
                    turn(0);
                  }}
                >
                  {r.detail}
                </button>
              ))}
          </div>
          <small>
            Totals follow the chosen period. Journal entries follow the selected dates. Search
            clears the account filter.
          </small>
        </details>
      )}
      {batch && <Statement path={path} batch={batch} launch={launch} />}
      {account && (
        <strong>
          {account} · {data.reportStart} – {data.reportEnd}
        </strong>
      )}
      {mode && (journal || mode === 'stock') && (
        <div>
          <form
            className="stock-tools"
            onSubmit={(e) => {
              e.preventDefault();
              turn(0);
              exact('');
              search(text.trim());
            }}
          >
            <input
              aria-label="Search movement history"
              maxLength={100}
              placeholder={
                mode === 'stock'
                  ? 'Product or SKU'
                  : mode === 'settlements'
                    ? 'Payment ID or reference'
                    : 'Account, event or reference'
              }
              value={text}
              onChange={(e) => type(e.target.value)}
            />
            <button>Search history</button>
          </form>
          {history.isError ? (
            <QueryNotice query={history} label="Movement history" />
          ) : history.isFetching ? (
            <p role="status">Retrieving records…</p>
          ) : (
            <>
              <div className="stock-tools">
                <button disabled={!page} onClick={() => turn(page - 1)}>
                  Previous 100
                </button>
                Page {page + 1}
                <button disabled={!history.data?.more} onClick={() => turn(page + 1)}>
                  Next 100
                </button>
                <button
                  disabled={!changes.length}
                  onClick={() =>
                    download(
                      [
                        ['Date', 'Location', 'Reference', 'Details'],
                        ...changes.map((r) => [r.date, r.location, r.product, r.detail]),
                      ],
                      mode + '-page-' + (page + 1),
                      true,
                    )
                  }
                >
                  Export page
                </button>
              </div>
              {!changes.length && <p>No matching records.</p>}
              {changes.map((r, n) => (
                <div key={n} className="shift-line">
                  <time>{new Date(r.date).toLocaleString()}</time>
                  <span>{r.location}</span>
                  <strong>{r.product}</strong>
                  <span>
                    {r.detail}
                    {batch && mode === 'settlements' && r.source && r.allocation && (
                      <button
                        onClick={() =>
                          launch(batch, {
                            source: r.source!,
                            allocation: r.allocation!,
                            fees: '0',
                            net: r.allocation!.split(',')[1],
                          })
                        }
                      >
                        Review allocation
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </section>
  );
}
const primaryReports: Record<StorePage['id'], string[]> = {
  overview: ['Alerts', 'To do', 'Pending', 'Stock'],
  levels: [
    'Stock',
    'Store day',
    'Stock planning',
    'Expiry action',
    'Alerts',
    'Batches',
    'Bins',
    'Stock cover',
    'Expiry centre',
  ],
  documents: ['Documents', 'To do', 'Pending', 'Exceptions'],
  movements: ['Movements', 'Consumption', 'Loss analysis', 'Picking list', 'Work orders', 'Routes'],
  purchasing: [
    'Reorder',
    'Supplier response',
    'Suggestions',
    'Transfer first',
    'Supplier costs',
    'Purchase prices',
    'Quotes',
  ],
  shifts: ['Daily close', 'Handovers', 'Closings', 'Bar checks', 'Incidents', 'Briefing'],
  reports: [
    'Stock',
    'Management brief',
    'Department journal',
    'Movements',
    'Consumption',
    'Valuation',
    'Journal',
    'Period comparison',
  ],
  setup: [
    'Setup',
    'Catalogue checks',
    'Product readiness',
    'Outlet matrix',
    'Access',
    'Activation checks',
  ],
};
function SupplierWorkspace({ data, review }: { data: Data; review: (section: string) => void }) {
  const [supplier, select] = useState('');
  const topics = [
    'Supplier response',
    'Supplier contracts',
    'Supplier performance',
    'Supplier statements',
    'Supplier scorecards',
    'Supplier price alerts',
    'Supplier inbox',
    'Supplier costs',
  ];
  const suppliers =
    data.forms.flatMap((f) => f.fields).find((f) => f.key === 'supplier')?.options || [];
  const rows = data.rows.filter((r) => topics.includes(r.section));
  const matches = rows.filter(
    (r) => !supplier || r.detail.toLowerCase().includes(supplier.toLowerCase()),
  );
  return (
    <details className="stock-panel basket28">
      <summary>Supplier workspace · {suppliers.length} suppliers</summary>
      <div className="controls28">
        <label>
          Filter reports by supplier name
          <select value={supplier} onChange={(e) => select(e.target.value)}>
            <option value="">All suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p>
        Response scores count answered invitations out of answered and expired invitations. Use the
        purchasing actions to invite bids and review orders.
      </p>
      {!matches.length && <small>No reports match this supplier yet.</small>}
      {topics.map((topic) => {
        const lines = matches.filter((r) => r.section === topic);
        return lines.length ? (
          <details key={topic}>
            <summary>
              {topic} · {lines.length}
            </summary>
            {lines.slice(0, 12).map((r, i) => (
              <p key={i}>{[r.product, r.detail, r.alert, r.date].filter(Boolean).join(' · ')}</p>
            ))}
            <button onClick={() => review(topic)}>View full report</button>
          </details>
        ) : null;
      })}
    </details>
  );
}
function RequestBasket({
  data,
  form,
  review,
}: {
  data: Data;
  form: Form;
  review: (lines: string) => void;
}) {
  const [items, change] = useState<Record<string, number>>({}),
    [selected, pick] = useState(''),
    [qty, setQty] = useState('1');
  const products = data.products.filter((p) => p.tracked),
    current = products.find((p) => p.id === selected);
  if (!products.length) return null;
  const amount = Number(qty),
    canAdd =
      current &&
      Number.isInteger(amount) &&
      amount > 0 &&
      amount + (items[current.id] || 0) <= 1000000;
  const lines = products.filter((p) => items[p.id]);
  return (
    <details className="stock-panel basket28">
      <summary>Stock request basket · {lines.length} products</summary>
      <p>
        Combine products in one requisition. Choose the supplying and receiving stores at review.
      </p>
      <div className="controls28">
        <label>
          Tracked product
          <select value={selected} onChange={(e) => pick(e.target.value)}>
            <option value="">Select product</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.sku}
              </option>
            ))}
          </select>
        </label>
        <label>
          Quantity {current?.unit}
          <input
            type="number"
            min={1}
            step={1}
            max={1000000}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </label>
        <button
          disabled={!canAdd}
          onClick={() => {
            if (current && canAdd) {
              change({ ...items, [current.id]: (items[current.id] || 0) + amount });
              setQty('1');
            }
          }}
        >
          Add to basket
        </button>
      </div>
      {lines.map((p) => (
        <div key={p.id} className="line28">
          <span>
            {p.name} · {items[p.id]} {p.unit}
          </span>
          <button onClick={() => change({ ...items, [p.id]: 0 })}>Remove</button>
        </div>
      ))}
      {lines.length > 0 && (
        <button onClick={() => review(lines.map((p) => p.sku + ',' + items[p.id]).join('\n'))}>
          Review {form.label.toLowerCase()}
        </button>
      )}
    </details>
  );
}
function DayDesk({
  data,
  review,
}: {
  data: Data;
  review: (section: string, place?: string) => void;
}) {
  const sections = [
    'Store day',
    'Stock planning',
    'Movement review',
    'Expiry action',
    'Supplier response',
    'Department journal',
    'Catalogue checks',
    'Digest',
  ];
  const briefs = data.rows.filter((r) => r.section === 'Management brief');
  return (
    <section className="stock-panel daily28">
      <header>
        <h3>Store manager today</h3>
        <small>
          {data.today} · {data.currency}
        </small>
      </header>
      <div className="brief28">
        {briefs.map((r, i) => (
          <button key={i} onClick={() => review('Store day', r.location)}>
            <strong>{r.location}</strong>
            {r.detail.split(' · ').map((line) => (
              <span key={line}>{line}</span>
            ))}
          </button>
        ))}
      </div>
      {!briefs.length && <p>Complete an opening count to see movements by location.</p>}
      <nav aria-label="Daily inventory reports">
        {sections.map((section) => {
          const n = data.rows.filter((r) => r.section === section).length;
          return n ? (
            <button key={section} onClick={() => review(section)}>
              {section} · {n}
            </button>
          ) : null;
        })}
      </nav>
      <small>
        Gross includes delivered and completed orders by placement day. Estimates weight the last 7
        full days twice as heavily as the preceding 21. Check pending deliveries and transfers
        before ordering.
      </small>
    </section>
  );
}
export function StoreBoard({
  id,
  user,
  page,
  initialSection,
  initialSearch,
}: {
  id: string;
  user: string;
  page: StorePage;
  initialSection?: string;
  initialSearch?: string;
}) {
  const area = page.id;
  const home = area === 'overview';
  const primary = primaryReports[area];
  const [audit, setAudit] = useState({ scope: '', cursor: 'first', batch: 1, busy: false });
  const [archiveQuery, setArchiveQuery] = useState('');
  const scope = user + '/' + id + '/' + archiveQuery;
  const current = audit.scope === scope ? audit : { scope, cursor: 'first', batch: 1, busy: false };
  const path = '/api/v1/staff/sku/' + id + '/stores';
  const [modal, open] = useState<{ form: Form; doc?: Doc; initial?: Values }>(),
    [action, setAction] = useState('');
  const [period, setPeriod] = useState(''),
    [start, setStart] = useState(''),
    [end, setEnd] = useState(''),
    [training, setTraining] = useState<{ label: string; delta: number }[]>([]),
    [qty, setQty] = useState('1');
  const query = useQuery({
    queryKey: ['stores', id, user, period],
    queryFn: () => api<Data>(path + period),
    refetchInterval: modal ? false : 60000,
    retry: false,
  });
  const [step, go] = useState(0);
  const [section, set] = useState(initialSection || primary[0]),
    [search, find] = useState(() =>
      initialSearch
        ? initialSearch
        : area === 'documents'
          ? new URLSearchParams(window.location.search).get('document') || ''
          : '',
    ),
    [location, select] = useState(''),
    [limit, more] = useState(30),
    [notice, tell] = useState('');
  const d = query.data;
  if (!d || query.isError)
    return (
      <>
        <QueryNotice query={query} label="Store & Inventory" />
        {period && (
          <button
            onClick={() => {
              setPeriod('');
              set('Stock');
            }}
          >
            Return to current stock
          </button>
        )}
      </>
    );
  const form = d.forms.find((o) => o.action === action);
  const stages = rollout.filter(([key]) => d.forms.some((f) => f.action === key));
  const stage = stages[Math.min(step, stages.length - 1)];
  const currentForm = d.forms.find((f) => f.action === stage?.[0]);
  const pending = d.records.filter((o) => o.open);
  const alerts = d.rows.filter((r) => r.alert);
  const actions = pending.filter((o) => o.actions.length);
  const sections = [
    'Stock',
    'Documents',
    'To do',
    'Pending',
    'Alerts',
    'Movements',
    'Reorder',
    'Batches',
    ...['Picking list', 'Routes', 'Suggestions', 'Work orders', 'Exceptions'],
    'Consumption',
    'Daily close',
    'Bins',
    'Incidents',
    'Setup',
    'Briefing',
    'Forecast',
    'Quarantine',
    'Closings',
    'Handovers',
    'Bar checks',
    'Loss analysis',
    'Yield',
    'Laundry',
    'Minibar',
    'Amenities',
    'Equipment',
    ...(d.valuation
      ? [
          'Supplier costs',
          ...[
            'At risk',
            'Schedules',
            'Purchase prices',
            'Scenarios',
            'Asset values',
            'Accounting entries',
            'Trial balance',
          ],
          'Recipes',
          'Margins',
          'Journal',
          'Valuation',
          'Payables',
          'Quotes',
          'Access',
          'Digest',
          'Supplier performance',
          'Supplier statements',
          'Menu analysis',
          'Petty cash',
        ]
      : []),
  ];
  for (const s of [...(d.extraReports ?? []), ...(period ? ['Period comparison'] : [])])
    if (!sections.includes(s)) sections.push(s);
  const tabs = primary.filter((name) => sections.includes(name));
  const reports = sections.filter((name) => !tabs.includes(name)).sort();
  const docs = ['To do', 'Pending', 'Documents'].includes(section);
  function tab(s: string) {
    set(s);
    more(30);
    find('');
    select('');
    tell('');
  }
  function review(name: string, place?: string) {
    tab(name);
    if (place) select(place);
    requestAnimationFrame(() =>
      document.getElementById('inventory-register')?.scrollIntoView({ block: 'start' }),
    );
  }
  function matches(r: Row | Doc) {
    return (
      (!location || r.location.split(' → ').includes(location)) &&
      JSON.stringify(r).toLowerCase().includes(search.trim().toLowerCase())
    );
  }
  const records = (
    section === 'To do' ? actions : section === 'Pending' ? pending : d.records
  ).filter(matches);
  const rows = (section === 'Alerts' ? alerts : d.rows.filter((r) => r.section === section)).filter(
    matches,
  );
  const total = docs ? records.length : rows.length;
  async function exportAudit() {
    if (current.busy) return;
    setAudit({ ...current, busy: true });
    try {
      const response = await api<{
        property: string;
        rows: { request: string; image: string | null }[];
        next: string | null;
      }>(
        path +
          '?archive=' +
          encodeURIComponent(current.cursor) +
          '&search=' +
          encodeURIComponent(archiveQuery),
      );
      if (response.property !== id) throw new Error();
      const files: Record<string, Uint8Array> = {};
      const records = response.rows.map(({ image, ...row }) => {
        const attachment = image ? row.request + '.jpg' : null;
        if (image && attachment)
          files[attachment] = Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
        return { ...row, attachment };
      });
      files['actions.json'] = strToU8(
        JSON.stringify(
          { property: id, exported: new Date().toISOString(), batch: current.batch, records },
          null,
          2,
        ),
      );
      const link = document.createElement('a');
      link.download = 'store-audit-' + id + '-' + current.batch + '.zip';
      link.href = URL.createObjectURL(
        new Blob([new Uint8Array(zipSync(files, { level: 0 }))], { type: 'application/zip' }),
      );
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
      tell(
        'Property audit batch ' +
          current.batch +
          ' · ' +
          records.length +
          ' actions. ' +
          (response.next ? 'Download the next batch to continue.' : 'End of register.'),
      );
      setAudit({
        scope,
        cursor: response.next || 'first',
        batch: response.next ? current.batch + 1 : 1,
        busy: false,
      });
    } catch {
      setAudit({ ...current, busy: false });
      tell('Could not download this audit batch. Check access and retry.');
    }
  }
  function exportCsv(excel = false) {
    download(
      docs
        ? [
            ['Reference', 'Type', 'State', 'Product', 'Location', 'Updated', 'Details', 'History'],
            ...records.map((r) => [
              r.ref,
              r.kind,
              r.state,
              r.product,
              r.location,
              r.date,
              JSON.stringify(r.details),
              r.audit.join(' / '),
            ]),
          ]
        : [
            ['Report', 'Product', 'Location', 'Summary', 'Alert', 'Date'],
            ...rows.map((r) => [r.section, r.product, r.location, r.detail, r.alert, r.date]),
          ],
      section + '-' + d!.today,
      excel,
    );
  }
  return (
    <>
      <header className="staff-page__header store-heading">
        <div>
          <span className="staff-eyebrow">Store &amp; Inventory</span>
          <h1>{page.label}</h1>
          <p>
            {d.property} · {d.today}
          </p>
        </div>
        <div className="stock-tools">
          <button type="button" aria-label="Refresh inventory" onClick={() => void query.refetch()}>
            <RefreshCw size={16} /> Refresh
          </button>
          {d.forms.length > 0 && (
            <>
              <select
                value={action}
                aria-label="Inventory action"
                onChange={(e) => setAction(e.target.value)}
              >
                <option value="">Choose an action</option>
                {d.forms.map((o) => (
                  <option key={o.action} value={o.action}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button
                className="stock-primary"
                disabled={!form}
                onClick={() => form && open({ form })}
              >
                <Plus size={16} />
                Start
              </button>
            </>
          )}
        </div>
      </header>
      {home && (
        <>
          <div className="stock-stats">
            {(
              [
                [
                  'Stock',
                  d.valuation ? 'Stock value · moving average' : 'Stock balances',
                  d.valuation ?? d.rows.filter((r) => r.section === 'Stock').length,
                  Wallet,
                  d.missing ? d.missing + ' without cost' : 'All permitted locations',
                ],
                ['To do', 'Your actions', actions.length, ClipboardList, 'Review and process'],
                [
                  'Pending',
                  'Open documents',
                  pending.length,
                  AlarmClock,
                  pending.filter((r) => r.late).length + ' overdue',
                ],
                ['Alerts', 'Stock alerts', alerts.length, Boxes, 'Supply, expiry and usage'],
              ] as const
            ).map(([s, label, n, Icon, hint]) => (
              <button key={s} onClick={() => review(s)}>
                <Icon size={18} />
                {label}
                <strong>{n}</strong>
                <small>{hint}</small>
              </button>
            ))}
          </div>
          <div className="store-directory">
            {storePages.slice(1).map(({ to, icon: Icon, label, description }) => (
              <Link key={to} to={to}>
                <span>
                  <Icon size={19} aria-hidden />
                </span>
                <strong>{label}</strong>
                <small>{description}</small>
              </Link>
            ))}
          </div>
        </>
      )}
      {home && !period && d.valuation != null && <DayDesk data={d} review={review} />}
      {['movements', 'overview'].includes(area) &&
        d.forms
          .filter((f) => f.action === 'Shipment')
          .map((f) => (
            <RequestBasket
              key={scope}
              data={d}
              form={f}
              review={(lines) => open({ form: f, initial: { lines } })}
            />
          ))}
      {home && !period && (
        <LaunchDesk
          key={id + user}
          data={d}
          review={(doc, form) => open({ form, doc })}
          read={async (doc) => {
            try {
              await api(path, {
                method: 'POST',
                body: JSON.stringify({
                  action: 'MarkSeen',
                  id: doc.id,
                  revision: doc.revision,
                  values: {},
                  request: crypto.randomUUID(),
                }),
              });
              await query.refetch();
            } catch (e) {
              tell((e as Error).message);
            }
          }}
        />
      )}
      {['overview', 'movements', 'purchasing', 'setup'].includes(area) && (
        <ControlCentre
          page={area}
          data={d}
          launch={(form, initial) => open({ form, initial })}
          choose={review}
        />
      )}
      {area === 'reports' && d.valuation != null && (
        <div className="stock-tools">
          {d.valuation && (
            <button
              onClick={() =>
                download(
                  [
                    [
                      'Report',
                      'Reference or product',
                      'Location',
                      'Details',
                      'Status',
                      'Date',
                      'History',
                    ],
                    ...d.records.map((r) => [
                      'Document',
                      r.ref,
                      r.location,
                      JSON.stringify(r.details),
                      r.state,
                      r.date,
                      r.audit.join(' / '),
                    ]),
                    ...d.rows.map((r) => [
                      r.section,
                      r.product,
                      r.location,
                      r.detail,
                      r.alert,
                      r.date,
                      '',
                    ]),
                  ],
                  'inventory-review-' + d.today,
                )
              }
            >
              Export register and reports
            </button>
          )}
        </div>
      )}
      {area === 'purchasing' && d.valuation != null && (
        <SupplierWorkspace key={id + user} data={d} review={review} />
      )}
      {area === 'shifts' && (
        <ShiftDesk
          user={user}
          key={id + user + period}
          path={path}
          data={d}
          launch={(form, initial) => open({ form, initial })}
          choose={review}
        />
      )}
      {['levels', 'purchasing', 'setup', 'reports'].includes(area) && (
        <InventoryDesk
          page={area}
          data={d}
          choose={review}
          launch={(form, initial) => open({ form, initial })}
        />
      )}
      {area === 'setup' && (
        <>
          {stage && currentForm && d.forms.some((f) => f.action === 'Intake') && (
            <details className="stock-panel stock-rollout">
              <summary>Guided activation · {stage[1]}</summary>
              <div>
                <nav aria-label="Activation steps">
                  {stages.map(([key, title], i) => (
                    <button
                      key={key}
                      aria-current={key === stage[0] ? 'step' : undefined}
                      onClick={() => go(i)}
                    >
                      {i + 1}. {title}
                    </button>
                  ))}
                </nav>
                <section>
                  <small>
                    Step {step + 1} of {stages.length}
                  </small>
                  <h2>{stage[1]}</h2>
                  <p>{stage[2]}</p>
                  <p>
                    Navigation does not submit changes. Check pending approvals before proceeding.
                  </p>
                  <div className="stock-tools">
                    <button className="stock-primary" onClick={() => open({ form: currentForm })}>
                      Open step
                    </button>
                    <button onClick={() => tab('Pending')}>View pending</button>
                    <button disabled={step === 0} onClick={() => go(step - 1)}>
                      Back
                    </button>
                    {step < stages.length - 1 ? (
                      <button onClick={() => go(step + 1)}>Next step</button>
                    ) : (
                      <button onClick={() => tab('Daily close')}>Review close</button>
                    )}
                  </div>
                </section>
              </div>
            </details>
          )}
          <div className="stock-start">
            <div>
              <small>Store setup</small>
              <strong>Catalogue coverage · {d.readiness}%</strong>
              <progress max="100" value={d.readiness} aria-label="Catalogue coverage" />
            </div>
            <div>
              {d.rows
                .filter(
                  (r) => (r.section === 'Setup' || r.section === 'Activation checks') && !r.product,
                )
                .map((r) => (
                  <small key={r.detail}>{r.detail}</small>
                ))}
            </div>
            <div className="stock-tools">
              <button onClick={() => tab('Setup')}>Review setup</button>
              <button onClick={() => tab('Briefing')}>Daily briefing</button>
              {['Intake', 'Stocktake', 'Shipment', 'Order', 'Handover']
                .map((k) => d.forms.find((o) => o.action === k))
                .map(
                  (o) =>
                    o && (
                      <button key={o.action} onClick={() => open({ form: o })}>
                        {o.label}
                      </button>
                    ),
                )}
            </div>
          </div>
        </>
      )}
      <section className="stock-panel stock-register">
        {area === 'setup' && (
          <details className="stock-locations">
            <summary>Location QR labels</summary>
            <small>
              Print a code for each location. Scan the code inside a source or destination field in
              Hotel SKU.
            </small>
            <div>
              {d.locations
                .filter((l) => l.id !== 'shared')
                .map((l) => (
                  <div key={l.id}>
                    <article>
                      <Reference value={'HS-LOC-' + l.id} />
                      <strong>{l.name}</strong>
                      <small>{d.property}</small>
                    </article>
                    <button
                      onClick={(e) => {
                        const el = e.currentTarget.parentElement!;
                        el.classList.add('stock-print');
                        window.print();
                        el.classList.remove('stock-print');
                      }}
                    >
                      Print label
                    </button>
                  </div>
                ))}
            </div>
          </details>
        )}
        {area === 'reports' && (
          <details className="stock22-range" open={!!period}>
            <summary>Stock reconciliation by date</summary>
            <p>
              Compare movements with the preceding period of equal length. Closing values use the
              last recorded average cost. Dates follow the hotel clock.
            </p>
            <form
              className="stock-tools"
              onSubmit={(e) => {
                e.preventDefault();
                setPeriod('?start=' + start + '&end=' + end);
                tab('Period comparison');
              }}
            >
              <label>
                From
                <input
                  type="date"
                  required
                  max={end || d.today}
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label>
                Through
                <input
                  type="date"
                  required
                  min={start}
                  max={d.today}
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
              <button className="stock-primary">Compare periods</button>
              {period && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setPeriod('');
                      tab('Stock');
                    }}
                  >
                    Clear dates
                  </button>
                  {d.valuation && (
                    <button type="button" onClick={() => tab('Period ledger')}>
                      Period ledger
                    </button>
                  )}
                </>
              )}
            </form>
          </details>
        )}
        {area === 'setup' && (
          <details className="stock22-range">
            <summary>Practice a shift</summary>
            <p>
              Training only. Receive, sell and count sample units without changing the hotel
              register.
            </p>
            <strong>Practice balance · {training.reduce((s, r) => s + r.delta, 0)} units</strong>
            <div className="stock-tools">
              <label>
                Units
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
              </label>
              {['Receive', 'Sell', 'Waste', 'Count'].map((k) => {
                const balance = training.reduce((s, r) => s + r.delta, 0);
                const n = Number(qty);
                const delta = k === 'Count' ? n - balance : k === 'Receive' ? n : -n;
                return (
                  <button
                    key={k}
                    disabled={
                      !qty ||
                      !Number.isSafeInteger(n) ||
                      n < 0 ||
                      n > 1000000 ||
                      (n === 0 && k !== 'Count') ||
                      balance + delta < 0
                    }
                    onClick={() => setTraining([...training, { label: k + ' ' + n, delta }])}
                  >
                    {k}
                  </button>
                );
              })}
              <button onClick={() => setTraining([])}>Reset practice</button>
            </div>
            <ol>
              {training.map((r, i) => (
                <li key={i}>
                  {r.label} · Change {r.delta}
                </li>
              ))}
            </ol>
          </details>
        )}
        <header id="inventory-register" style={{ scrollMarginTop: 112 }}>
          <div>
            <small>Inventory register</small>
            <h2>
              {section} <span>{total}</span>
            </h2>
          </div>
          <nav aria-label="Inventory reports">
            {tabs.map((s) => (
              <button key={s} aria-pressed={s === section} onClick={() => tab(s)}>
                {s}
              </button>
            ))}
            <select
              value={reports.includes(section) ? section : ''}
              aria-label="More inventory reports"
              onChange={(e) => e.target.value && tab(e.target.value)}
            >
              <option value="">All other reports</option>
              {reports.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </nav>
        </header>
        <div className="stock-tools register-tools">
          <input
            type="search"
            aria-label="Search inventory"
            placeholder="Search product, SKU or reference"
            value={search}
            onChange={(e) => {
              find(e.target.value);
              more(30);
            }}
          />
          <select
            aria-label="Filter by location"
            value={location}
            onChange={(e) => {
              select(e.target.value);
              more(30);
            }}
          >
            <option value="">All locations</option>
            {d.locations.map((l) => (
              <option key={l.id}>{l.name}</option>
            ))}
          </select>
          <button disabled={!total} onClick={() => exportCsv(false)}>
            <ArrowDownToLine size={16} />
            CSV
          </button>
          <button disabled={!total} onClick={() => exportCsv(true)}>
            Excel
          </button>
        </div>
        {section === 'Movements' && <small>Last 90 days, up to 5,000 movements</small>}
        {area === 'reports' && d.forms.some((form) => form.action === 'ApprovalRule') && (
          <details>
            <summary>Property audit archive</summary>
            <p>
              Includes all locations and dates, regardless of filters. Download up to 20 actions per
              ZIP with staff names and original photos. Store these files securely.
            </p>
            <input
              value={archiveQuery}
              disabled={current.busy}
              onChange={(e) => setArchiveQuery(e.target.value)}
              maxLength={120}
              aria-label="Search archive"
              placeholder="Reference, action or staff name"
            />
            <button disabled={current.busy} onClick={() => void exportAudit()}>
              {current.busy
                ? 'Preparing archive…'
                : current.batch === 1
                  ? 'Export audit batch'
                  : 'Next audit batch · ' + current.batch}
            </button>
            {current.batch > 1 && (
              <button
                disabled={current.busy}
                onClick={() => setAudit({ scope, cursor: 'first', batch: 1, busy: false })}
              >
                Start again
              </button>
            )}
          </details>
        )}
        {notice && <p role="status">{notice}</p>}
        {total === 0 && (
          <p>
            {section === 'Stock' && !search && !location
              ? 'No balances yet. Start with an opening balance for each item and location.'
              : 'No matching records.'}
          </p>
        )}
        {docs
          ? records.slice(0, limit).map((o) => (
              <details key={o.id}>
                <summary>
                  <strong>
                    {o.ref} · {o.kind}
                  </strong>{' '}
                  · {o.product || o.details.name} · {o.location}
                  <b>
                    {o.late ? 'Overdue · ' : ''}
                    {o.state}
                  </b>
                </summary>
                <article>
                  <strong>
                    {d.property} · {o.ref} · {o.kind} · {o.state}
                  </strong>
                  <p>
                    {o.product} {o.location}
                  </p>
                  <Reference value={o.ref} />
                  {o.evidence?.map((request) => (
                    <Evidence key={request} path={path + '?photo=' + request} />
                  ))}
                  <dl>
                    {Object.entries(o.details).map(
                      ([k, v]) =>
                        v && (
                          <div key={k}>
                            <dt>{k}</dt>
                            <dd>{v}</dd>
                          </div>
                        ),
                    )}
                  </dl>
                  {o.audit.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </article>
                <div className="stock-tools">
                  {o.kind === 'Order' && o.state === 'Ordered' && d.valuation != null && (
                    <a
                      href={
                        'mailto:?subject=' +
                        encodeURIComponent(d.property + ' · Purchase order ' + o.ref) +
                        '&body=' +
                        encodeURIComponent(
                          [
                            d.property,
                            o.ref,
                            o.location,
                            o.details.lines,
                            'Please confirm your expected delivery date.',
                          ].join('\r\n'),
                        )
                      }
                    >
                      Draft supplier email
                    </a>
                  )}
                  {o.actions.map((f) => (
                    <button key={f.action} onClick={() => open({ form: f, doc: o })}>
                      {f.label}
                    </button>
                  ))}
                  <button
                    onClick={(e) => {
                      const node = e.currentTarget.closest('details')!;
                      node.classList.add('stock-print');
                      window.print();
                      node.classList.remove('stock-print');
                    }}
                  >
                    <Printer size={16} />
                    Print
                  </button>
                </div>
              </details>
            ))
          : rows.slice(0, limit).map((r, i) => (
              <div className="stock-line" key={i}>
                <div>
                  <strong>{r.product}</strong>
                  <small>
                    {r.location} {r.date && ' · ' + new Date(r.date).toLocaleString()}
                  </small>
                </div>
                <span>{r.detail}</span>
                {r.alert && <b>{r.alert}</b>}
              </div>
            ))}
        {limit < total && (
          <button onClick={() => more(limit + 30)}>Show more · {total - limit} remaining</button>
        )}
      </section>
      {modal && (
        <Editor
          {...modal}
          data={d}
          path={path}
          close={() => open(undefined)}
          saved={() => {
            open(undefined);
            review('Documents');
            tell('Saved. Open a document to check its history and next steps.');
            void query.refetch();
          }}
        />
      )}
    </>
  );
}

const stations: Record<string, string[]> = {
  Activate: [
    'Certificate',
    'Conversion',
    'Classify',
    'SupplyRoute',
    'Escalation',
    'Location',
    'Material',
    'Delegate',
    'Opening',
    'Intake',
    'Rule',
    'Policy',
  ],
  'Stock & shifts': [
    'Loan',
    'Urgent',
    'PurposeIssue',
    'Transfer',
    'Shipment',
    'BinRound',
    'Stocktake',
    'AcknowledgeRisk',
    'LinkCorrection',
    'Issue',
    'Loss',
  ],
  'Kitchen & bar': [
    'ServingPlan',
    'UsageShift',
    'BottleRound',
    'EventPlan',
    'Recipe',
    'Production',
    'MenuTarget',
    'Simulation',
  ],
  Purchasing: [
    'VendorImport',
    'Supplier',
    'InviteBids',
    'Award',
    'Order',
    'TenderReview',
    'VendorBalance',
  ],
  Finance: [
    'OpeningLedger',
    'StatementCase',
    'CashAllocation',
    'BankBatch',
    'GuestAdvance',
    'PostStay',
    'CompanyBill',
    'CompanyReceipt',
    'SpreadCost',
    'ClosePeriod',
  ],
};
function ControlCentre({
  page,
  data,
  launch,
  choose,
}: {
  data: Data;
  launch: (f: Form, v?: Values) => void;
  page: StorePage['id'];
  choose: (name: string) => void;
}) {
  const available = Object.keys(stations).filter(
    (key) =>
      (page === 'movements'
        ? !['Activate', 'Purchasing'].includes(key)
        : page === 'setup'
          ? key === 'Activate'
          : page === 'purchasing' && key === 'Purchasing') &&
      data.forms.some((f) => stations[key].includes(f.action)),
  );
  const [tab, pick] = useState(''),
    [search, filter] = useState(''),
    [location, where] = useState('shared');
  const active = available.includes(tab) ? tab : available[0];
  const form = (key: string) => data.forms.find((f) => f.action === key);
  const options = data.locations;
  const source = options.some((x) => x.id === location) ? location : options[0]?.id;
  const products = data.products.filter(
    (i) =>
      !i.opened?.includes(source) &&
      [i.sku, i.name].join(' ').toLowerCase().includes(search.trim().toLowerCase()),
  );
  const name = (id: string) => options.find((x) => x.id === id)?.name;
  const summary = [
    'Stock',
    'Expiry centre',
    'Reorder',
    'Loss analysis',
    'Exception inbox',
    'Cash to deposit',
    'Receivables and advances',
    'Menu price review',
    'Daily operating trend',
    'Open bottles',
    'Supplier scorecards',
    'Purchase price watch',
    'Production sheets',
    'Count accuracy',
    'Ingredient shifts',
    'Paid services',
  ];
  if (page === 'overview' ? !data.rows.some((r) => summary.includes(r.section)) : !active)
    return null;
  return (
    <section className="stock-panel centre26">
      {page === 'overview' && (
        <>
          <header>
            <div>
              <small>Store & inventory · {data.today}</small>
              <h3>Activity by report</h3>
            </div>
            {!!form('Opening') && (
              <button onClick={() => choose('Setup')}>Setup coverage · {data.readiness}%</button>
            )}
          </header>
          <div className="signals26">
            {summary.map((section) => {
              const rows = data.rows.filter((r) => r.section === section);
              if (!rows.length) return null;
              const flagged = rows.filter((r) => r.alert).length;
              return (
                <button key={section} onClick={() => choose(section)}>
                  <span>
                    {section}
                    <small>{flagged ? flagged + ' to review' : 'View records'}</small>
                  </span>
                  <strong>{rows.length}</strong>
                </button>
              );
            })}
          </div>
        </>
      )}
      {!!active && (
        <>
          {available.length > 1 ? (
            <nav aria-label="Inventory workflows">
              {available.map((name) => (
                <button key={name} aria-pressed={name === active} onClick={() => pick(name)}>
                  {name}
                </button>
              ))}
            </nav>
          ) : (
            <h2>
              {page === 'setup'
                ? 'Setup actions'
                : page === 'purchasing'
                  ? 'Supplier actions'
                  : active}
            </h2>
          )}
          <div className="stock-tools">
            {stations[active].map((action) => {
              const f = form(action);
              return (
                f && (
                  <button key={action} onClick={() => launch(f)}>
                    {f.label}
                  </button>
                )
              );
            })}
          </div>
        </>
      )}
      {active === 'Activate' && form('Opening') && (
        <details>
          <summary>Prepare opening stock by location</summary>
          <p>
            Assign a reviewer and check the selling locations first. Measure the actual stock and
            enter cost per base unit. Opening a balance requires independent approval.
          </p>
          <div className="stock-tools">
            <select
              aria-label="Opening location"
              value={source}
              onChange={(e) => where(e.target.value)}
            >
              {options.map((o) => (
                <option value={o.id} key={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            <input
              placeholder="Find a product or SKU"
              aria-label="Find unopened product"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
            <small>{products.length} without balances · Showing up to 12</small>
          </div>
          <div className="signals26">
            {products.slice(0, 12).map((i) => (
              <button
                key={i.id}
                disabled={!i.tracked && source !== 'shared'}
                onClick={() =>
                  launch(form('Opening')!, {
                    item: i.id,
                    source,
                    cost: i.costMinor ? (i.costMinor / 100).toFixed(2) : '',
                    note: 'Opening count ' + data.today,
                  })
                }
              >
                <span>
                  {i.name}
                  <small>
                    {i.sku} · {i.unit}
                    {!i.coded ? ' · No barcode' : ''}
                    {i.missingCost ? ' · Cost required' : ''}
                    {!i.tracked && source !== 'shared' ? ' · Start in shared stock' : ''}
                  </small>
                </span>
                <Plus size={16} />
              </button>
            ))}
          </div>
        </details>
      )}
      {active === 'Stock & shifts' && form('Transfer') && !!data.redistributions?.length && (
        <details>
          <summary>Transfer surplus before purchasing · {data.redistributions.length}</summary>
          {data.redistributions.map((r) => (
            <button
              key={r.source + r.destination + r.item}
              onClick={() => launch(form('Transfer')!, r)}
            >
              {name(r.source)} → {name(r.destination)} ·{' '}
              {data.products.find((i) => i.id === r.item)?.name} × {r.qty}
            </button>
          ))}
        </details>
      )}
    </section>
  );
}
function Ingredients26({
  data,
  values,
  change,
}: {
  data: Data;
  values: Values;
  change: (key: string, value: string) => void;
}) {
  const [id, set] = useState(''),
    [q, qty] = useState('');
  const parts = (values.recipe || '').split('\n').filter((l) => l.trim());
  const options = data.products.filter(
    (i) =>
      i.tracked && i.id !== values.item && !parts.some((l) => l.split('=')[0].trim() === i.sku),
  );
  const ingredient = options.find((i) => i.id === id);
  const costs = parts.map((l) => {
    const [sku, n] = l.split('=').map((x) => x.trim());
    const cost = data.products.find((i) => i.sku === sku)?.costMinor;
    return cost == null || !Number.isFinite(+n) ? null : cost * +n;
  });
  return (
    <div className="stock-import">
      <strong>Build a recipe</strong>
      <div className="stock-tools">
        <select aria-label="Tracked ingredient" value={id} onChange={(e) => set(e.target.value)}>
          <option value="">Choose an ingredient</option>
          {options.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} · {i.sku}
            </option>
          ))}
        </select>
        <input
          aria-label="Ingredient quantity"
          value={q}
          onChange={(e) => qty(e.target.value)}
          placeholder={ingredient?.unit || 'Base units'}
          type="number"
          min="1"
          step="1"
        />
        <button
          type="button"
          disabled={!ingredient || !Number.isInteger(+q) || +q < 1}
          onClick={() => {
            change('recipe', [...parts, ingredient!.sku + ' = ' + q].join('\n'));
            qty('');
            set('');
          }}
        >
          Add ingredient
        </button>
      </div>
      {parts.map((l, i) => (
        <button
          key={i}
          type="button"
          onClick={() => change('recipe', parts.filter((_, j) => j !== i).join('\n'))}
        >
          {l} ×
        </button>
      ))}
      {!!parts.length && (
        <small>
          {costs.includes(null) || !+values.yield
            ? 'Enter yield and check base-unit costs for an estimate'
            : 'Estimated per serving · ' +
              data.currency +
              ' ' +
              (costs.reduce<number>((sum, x) => sum + (x || 0), 0) / 100 / +values.yield).toFixed(
                2,
              )}
        </small>
      )}
    </div>
  );
}

function Statement({
  path,
  batch,
  launch,
}: {
  path: string;
  batch: Form;
  launch: (f: Form, v: Values) => void;
}) {
  const [csv, setCsv] = useState<string[][]>([]),
    [ref, setRef] = useState(0),
    [amount, setAmount] = useState(1),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false);
  async function match() {
    setBusy(true);
    try {
      if (ref === amount) throw Error('Choose two different columns.');
      const rows: Row[] = [];
      for (let i = 0; i < 20; i++) {
        const result = await api<{ rows: Row[]; more: boolean }>(
          path + '?history=settlements&search=&page=' + i,
        );
        rows.push(...result.rows);
        if (!result.more) break;
        if (i === 19) throw Error('Over 2,000 open payments. Use the manual settlement queue.');
      }
      const ids = new Set<string>(),
        allocation: string[] = [];
      let source = '',
        sum = 0;
      for (const [i, line] of csv.slice(1).entries()) {
        const key = line[ref],
          value = line[amount];
        const found = rows.filter((r) => r.product === key || r.allocation?.split(',')[0] === key);
        const item = found[0],
          id = item?.allocation?.split(',')[0];
        if (
          !key ||
          found.length !== 1 ||
          !id ||
          !item.source ||
          ids.has(id) ||
          !/^[-]?\d+(\.\d{1,2})?$/.test(value) ||
          !Number(value) ||
          Number(value) !== Number(item.allocation?.split(',')[1])
        )
          throw Error(
            'Row ' +
              (i + 2) +
              ' needs a unique unsettled reference and the exact signed amount. Check refunds, duplicates and partial settlements.',
          );
        if (source && source !== item.source) throw Error('Separate the statement by outlet.');
        ids.add(id);
        source = item.source;
        sum += Math.round(Number(value) * 100);
        allocation.push(id + ',' + value);
      }
      setMsg(
        'Matched ' + ids.size + ' payments. Verify fees and net bank credit before submitting.',
      );
      launch(batch, {
        source,
        allocation: allocation.join('\n'),
        fees: '0',
        net: (sum / 100).toFixed(2),
      });
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>Match a bank statement</summary>
      <p>
        Use one outlet per CSV, with column headings and up to 200 payments. Use negative amounts
        for refunds. Only selected columns are matched in this browser. Review the draft before
        submitting.
      </p>
      <div className="stock-tools">
        <input
          aria-label="Bank statement CSV"
          disabled={busy}
          type="file"
          accept=".csv,.tsv"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            setMsg('');
            setCsv([]);
            if (!file) return;
            try {
              if (file.size > 1000000) throw Error();
              const raw = (await file.text()).trim(),
                separator = raw.split(/\r?\n/)[0].match(/[,;\t]/)?.[0];
              if (!separator) throw Error();
              const lines = raw
                .split(/\r?\n/)
                .map((r) => r.split(separator).map((v) => v.trim().replace(/^"(.*)"$/, '$1')));
              if (
                lines.length < 2 ||
                lines.length > 201 ||
                lines.some((r) => r.length !== lines[0].length || r.some((c) => c.includes('"')))
              )
                throw Error();
              setRef(0);
              setAmount(1);
              setCsv(lines);
            } catch {
              setMsg('Use a simple delimited statement up to 1 MB, without embedded delimiters.');
            }
          }}
        />
        {!!csv.length && (
          <>
            {['Reference', 'Signed amount'].map((label, i) => (
              <label key={label}>
                {label}
                <select
                  disabled={busy}
                  value={i ? amount : ref}
                  onChange={(e) => (i ? setAmount : setRef)(Number(e.target.value))}
                >
                  {csv[0].map((v, j) => (
                    <option key={j} value={j}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <button disabled={busy} onClick={match}>
              {busy ? 'Checking…' : 'Review ' + (csv.length - 1) + ' rows'}
            </button>
          </>
        )}
      </div>
      <p role="status">{msg}</p>
    </details>
  );
}
function LaunchDesk({
  data,
  read,
  review,
}: {
  data: Data;
  read: (doc: Doc) => Promise<void>;
  review: (doc: Doc, form: Form) => void;
}) {
  const work = data.records
    .filter((d) => d.open && d.actions.length)
    .sort((a, b) => Number(a.seen) - Number(b.seen) || Number(b.late) - Number(a.late));
  const [limit, more] = useState(6);
  return (
    <section className="stock-panel desk27">
      {data.activation?.length ? (
        <>
          <header>
            <h3>Outlet readiness</h3>
            <button
              onClick={() =>
                download(
                  [
                    ['Outlet', 'SKU', 'Missing checks'],
                    ...(data.activation || []).flatMap((o) =>
                      o.gaps.map((g) => [o.name, ...g.split(' · ')]),
                    ),
                  ],
                  'outlet-readiness',
                )
              }
            >
              Export gaps
            </button>
          </header>
          <div className="tiles27">
            {data.activation.map((o) => (
              <details key={o.id}>
                <summary>
                  {o.name} · {o.ready}/{o.total} ready
                </summary>
                <progress value={o.ready} max={o.total || 1} />
                <small>
                  {o.shared} use shared stock · {o.gaps.length} to review
                </small>
                <ul>
                  {o.gaps.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </>
      ) : null}
      <details>
        <summary>
          My action inbox · {work.filter((d) => !d.seen).length} unread of {work.length}
        </summary>
        <p>Read status is personal. Open a document to check details before deciding.</p>
        <div className="tiles27">
          {work.slice(0, limit).map((o) => (
            <article key={o.id}>
              <strong>
                {o.ref} · {o.kind} · {o.state}
              </strong>
              <p>
                {o.location} · {o.product} {o.late ? ' · Overdue' : ''}
              </p>
              <div className="stock-tools">
                {!o.seen && <button onClick={() => read(o)}>Mark read</button>}
                {o.actions.map((f) => (
                  <button key={f.action} onClick={() => review(o, f)}>
                    {f.label}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
        {work.length > limit && <button onClick={() => more(limit + 12)}>Show more</button>}
      </details>
    </section>
  );
}
