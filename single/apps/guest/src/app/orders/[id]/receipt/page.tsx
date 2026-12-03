import { guestText } from '../../../lib/journey-copy';
import {
  DEFAULT_RECEIPT_PRINT,
  PlaceOrderResponseSchema,
  RECEIPT_PAPERS,
  ReceiptPrintValuesSchema,
} from '@hotelqr/contracts';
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
  const context = await guestPropertyContext(sid);
  const t = guestText(context.locale);
  let result;
  try {
    result = PlaceOrderResponseSchema.extend({
      printing: ReceiptPrintValuesSchema.default(DEFAULT_RECEIPT_PRINT),
    }).parse(await guestApi(`/orders/${encodeURIComponent(id)}/receipt`, sid));
  } catch (error) {
    if (error instanceof GuestApiError && error.status === 409) {
      return (
        <main
          lang={context.locale}
          dir={context.locale === 'ar' ? 'rtl' : 'ltr'}
          className="guest-shell centre-state"
        >
          <div className="centre-state__icon">!</div>
          <h1>{t('Receipt pending')}</h1>
          <p>
            {t('Payment or FIRS clearance is still pending. Your order remains visible and safe.')}
          </p>
          <Link href={`/orders/${id}`}>{t('Return to order')}</Link>
        </main>
      );
    }
    throw error;
  }

  return (
    <main
      lang={context.locale}
      dir={context.locale === 'ar' ? 'rtl' : 'ltr'}
      className="guest-shell receipt-shell"
    >
      <Link className="back-link" href={`/orders/${result.order.id}`}>
        {context.locale === 'ar' ? '→' : '←'} {t('Order status')}{' '}
      </Link>
      <article className="receipt-card">
        <span className="eyebrow eyebrow--dark">{t('Receipt')}</span>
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
            <dt>{t('Items (VAT included)')}</dt>
            <dd>{displayMoney(result.order.totalsMinor.itemsSubtotal, context)}</dd>
          </div>
          <div>
            <dt>{t('of which VAT')}</dt>
            <dd>{displayMoney(result.order.totalsMinor.ofWhichVat, context)}</dd>
          </div>
          <div>
            <dt>{t('Service charge')}</dt>
            <dd>{displayMoney(result.order.totalsMinor.serviceCharge, context)}</dd>
          </div>
          {result.order.totalsMinor.gratuity ? (
            <div>
              <dt>{t('Gratuity')}</dt>
              <dd>{displayMoney(result.order.totalsMinor.gratuity, context)}</dd>
            </div>
          ) : null}
          <div className="total-row">
            <dt>{t('Total')}</dt>
            <dd>{displayMoney(result.order.totalsMinor.total, context)}</dd>
          </div>
        </dl>
        {rateDisclosure(context) ? (
          <p className="currency-disclosure">{rateDisclosure(context)}</p>
        ) : null}
        {result.firs ? (
          <section className="receipt-firs">
            <h2>{t('FIRS e-invoice')}</h2>
            <p>
              {t('Hotel TIN:')} {result.firs.merchantTin}
            </p>
            {result.firs.buyer ? (
              <>
                <p>
                  {t('Buyer:')} {result.firs.buyer.name}
                </p>
                <p>
                  {t('Buyer TIN:')} {result.firs.buyer.tin}
                </p>
              </>
            ) : null}
            <p>
              {t('Invoice:')} {result.firs.invoiceNumber}
            </p>
            {result.firs.firsReference ? (
              <p>
                {t('Reference:')} {result.firs.firsReference}
              </p>
            ) : null}
            {result.firs.firsQr ? (
              <img
                src={result.firs.firsQr}
                alt={t('FIRS invoice verification QR')}
                width="180"
                height="180"
              />
            ) : null}
          </section>
        ) : null}
        <form
          className="receipt-downloads"
          action={`/guest-api/orders/${encodeURIComponent(result.order.id)}/receipt.pdf`}
          method="get"
        >
          <label htmlFor="receipt-paper">{t('Receipt paper size')}</label>
          <select id="receipt-paper" name="paper" defaultValue={result.printing.paper}>
            {Object.entries(RECEIPT_PAPERS).map(([value, paper]) => (
              <option key={value} value={value}>
                {paper.label}
                {value === result.printing.paper ? ' · ' + t('hotel default') : ''}
              </option>
            ))}
          </select>
          <button type="submit" className="primary-link">
            {t('Download receipt PDF')}{' '}
          </button>
          <p>
            {t('Print at actual size (100%) and select matching paper in your printer settings.')}
          </p>
        </form>
      </article>
    </main>
  );
}
