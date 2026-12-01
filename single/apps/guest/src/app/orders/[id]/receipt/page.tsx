import { PlaceOrderResponseSchema } from '@hotelqr/contracts';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { GuestApiError, guestApi, guestPropertyContext } from '../../../lib/api';
import { displayMoney, rateDisclosure } from '../../../lib/display-money';

export const dynamic = 'force-dynamic';

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, cookieStore] = await Promise.all([params, cookies()]);
  const sid = cookieStore.get('sid')?.value;
  if (!sid) redirect('/');
  let result;
  try {
    result = PlaceOrderResponseSchema.parse(
      await guestApi(`/orders/${encodeURIComponent(id)}/receipt`, sid),
    );
  } catch (error) {
    if (error instanceof GuestApiError && error.status === 409) {
      return (
        <main className="guest-shell centre-state">
          <div className="centre-state__icon">!</div>
          <h1>Receipt pending</h1>
          <p>Payment or FIRS clearance is still pending. Your order remains visible and safe.</p>
          <Link href={`/orders/${id}`}>Return to order</Link>
        </main>
      );
    }
    throw error;
  }
  const context = await guestPropertyContext(sid);
  return (
    <main className="guest-shell receipt-shell">
      <Link className="back-link" href={`/orders/${result.order.id}`}>
        ← Order status
      </Link>
      <article className="receipt-card">
        <span className="eyebrow eyebrow--dark">Receipt</span>
        <h1>{result.order.number}</h1>
        {result.order.items.map((item) => (
          <div className="order-line" key={item.id}>
            <span>
              {item.quantity} × {item.name}
            </span>
            <strong>{displayMoney(item.lineMinor, context)}</strong>
          </div>
        ))}
        <dl className="receipt-totals">
          <div>
            <dt>Items (VAT included)</dt>
            <dd>{displayMoney(result.order.totalsMinor.itemsSubtotal, context)}</dd>
          </div>
          <div>
            <dt>of which VAT</dt>
            <dd>{displayMoney(result.order.totalsMinor.ofWhichVat, context)}</dd>
          </div>
          <div>
            <dt>Service charge</dt>
            <dd>{displayMoney(result.order.totalsMinor.serviceCharge, context)}</dd>
          </div>
          {result.order.totalsMinor.gratuity ? (
            <div>
              <dt>Gratuity</dt>
              <dd>{displayMoney(result.order.totalsMinor.gratuity, context)}</dd>
            </div>
          ) : null}
          <div className="total-row">
            <dt>Total</dt>
            <dd>{displayMoney(result.order.totalsMinor.total, context)}</dd>
          </div>
        </dl>
        {rateDisclosure(context) ? (
          <p className="currency-disclosure">{rateDisclosure(context)}</p>
        ) : null}
        {result.firs ? (
          <section className="receipt-firs">
            <h2>FIRS e-invoice</h2>
            <p>Hotel TIN: {result.firs.merchantTin}</p>
            {result.firs.buyer ? (
              <>
                <p>Buyer: {result.firs.buyer.name}</p>
                <p>Buyer TIN: {result.firs.buyer.tin}</p>
              </>
            ) : null}
            <p>Invoice: {result.firs.invoiceNumber}</p>
            {result.firs.firsReference ? <p>Reference: {result.firs.firsReference}</p> : null}
            {result.firs.firsQr ? (
              <img
                src={result.firs.firsQr}
                alt="FIRS invoice verification QR"
                width="180"
                height="180"
              />
            ) : null}
          </section>
        ) : null}
        <a
          className="primary-link"
          href={`/guest-api/orders/${encodeURIComponent(result.order.id)}/receipt.pdf`}
          download
        >
          Download A4 receipt
        </a>
        <a
          className="secondary-link"
          href={`/guest-api/orders/${encodeURIComponent(result.order.id)}/receipt.pdf?paper=80mm`}
          download
        >
          Download 80 mm receipt
        </a>
      </article>
    </main>
  );
}
