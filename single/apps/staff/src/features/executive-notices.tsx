import { OrderTimes, type OrderTiming } from './order-times';
export type RequestNotice = OrderTiming & {
  id: string;
  outlet: string;
  destination: string;
  lines: { qty: number; name: string; station: string | null }[];
};
// Requests have no payable order and must never enter the preparation, print or bulk action lists.
export function ExecutiveNotices({
  rows,
  kitchen = false,
}: {
  rows?: RequestNotice[];
  kitchen?: boolean;
}) {
  if (!rows?.length) return null;
  return (
    <section className="executive-notices" aria-label="Executive requests">
      <strong>Executive requests · {rows.length}</strong>
      {kitchen && (
        <p>
          Do not prepare or print these requests. Approved orders appear in the preparation queue.
        </p>
      )}
      {rows.map((r) => (
        <article key={r.id}>
          <div>
            <b>
              Request {r.id.slice(0, 8).toUpperCase()} · {r.outlet} · {r.destination}
            </b>
            <OrderTimes order={r} />
          </div>
          <div>{r.lines.map((l) => l.qty + ' × ' + l.name).join(' · ')}</div>
        </article>
      ))}
    </section>
  );
}
