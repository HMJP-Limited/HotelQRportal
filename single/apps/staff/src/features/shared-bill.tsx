import './shared-bill.css';
export type SharedBill = {
  origin?: string;
  remaining: number;
  total: number;
  portions: {
    outlet: string;
    code: string;
    section: string;
    net: number;
    due: number;
    voided: boolean;
    service?: number;
    itemCredit?: number;
    items: { qty: number; name: string; amount: number }[];
  }[];
};
export function BillDetails({
  bill,
  money,
}: {
  bill: SharedBill;
  money: (value: number) => string;
}) {
  return (
    <section className="guest-portions" aria-label="Guest bill by outlet">
      <div className="bill-band">
        <strong>From {bill.origin || 'Ordering outlet'}</strong>
        <span>
          Guest bill <b>{money(bill.total)}</b>
        </span>
      </div>
      <div className="bill-outlets">
        {bill.portions.map((p) => (
          <div key={p.code}>
            <strong>
              {p.outlet} · {p.section} · {p.code}
            </strong>
            {p.items.map((i, j) => (
              <div key={j}>
                <span>
                  {i.qty} × {i.name}
                </span>
                <span>{money(i.amount)}</span>
              </div>
            ))}
            {!!p.service && (
              <div>
                <span>Service</span>
                <span>{money(p.service)}</span>
              </div>
            )}
            {!!p.itemCredit && (
              <div>
                <span>Voided</span>
                <span>{money(p.itemCredit)}</span>
              </div>
            )}
            <div>
              <b>
                {p.voided ? 'Voided' : p.due ? money(p.due) + ' due' : p.net ? 'Paid' : 'No charge'}
              </b>
              <b>{money(p.net)}</b>
            </div>
          </div>
        ))}
      </div>
      <div className="bill-band">
        Full bill balance <b>{money(bill.remaining)}</b>
      </div>
    </section>
  );
}
export function elapsed(seconds: number) {
  const minutes = Math.max(0, Math.floor(seconds / 60));
  return minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
}

export function OutletAmounts({
  bill,
  money,
}: {
  bill?: SharedBill;
  money: (value: number) => string;
}) {
  if (!bill?.portions.length) return null;
  const totals = new Map<string, number>();
  for (const { outlet, net } of bill.portions) totals.set(outlet, (totals.get(outlet) ?? 0) + net);
  return (
    <span className="bill-amount-labels">
      {Array.from(totals, ([outlet, amount]) => (
        <span key={outlet}>
          {outlet} <b>{money(amount)}</b>
        </span>
      ))}
    </span>
  );
}
