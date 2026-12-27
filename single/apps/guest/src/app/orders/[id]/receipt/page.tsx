import { GuestLogo } from '../../../components/guest-logo';
import { guestLogoBrand } from '../../../lib/public-branding';
import { HotelContact } from '../../../hotel-contact';
import { guestText } from '../../../lib/journey-copy';
import { CustomerReceiptSchema, RECEIPT_PAPERS } from '@hotelqr/contracts';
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
    result = CustomerReceiptSchema.parse(
      await guestApi(`/orders/${encodeURIComponent(id)}/receipt`, sid),
    );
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

  const summary = result.document;
  const logo = await guestLogoBrand(context);
  const identity = context.branding.brandKit;
  const amount = (value: string, currency: string = result.order.currency) =>
    displayMoney(value, {
      ...context,
      baseCurrency: currency as typeof context.baseCurrency,
      displayCurrency: currency as typeof context.displayCurrency,
      displayRate: '1',
    });
  const totals = result.order.totalsMinor;
  const canInvoice = result.vatAvailable;
  const hasPayment = summary.payments.length > 0 || Number(summary.posted) > 0;
  return (
    <main
      lang={context.locale}
      dir={context.locale === 'ar' ? 'rtl' : 'ltr'}
      className="guest-shell receipt-shell"
    >
      <Link className="back-link" href={`/orders/${id}`}>
        {context.locale === 'ar' ? '→' : '←'} {t('Order status')}{' '}
      </Link>
      <article className="receipt-card">
        <div style={{ textAlign: 'center', marginBottom: '1.4rem' }}>
          <GuestLogo brand={{ ...logo, authLogoWidth: 196 }} />
          {identity && (
            <HotelContact
              showName={false}
              hotel={{
                ...identity,
                phone: summary.receiptPhone === false ? '' : identity.phone,
                email: summary.receiptEmail === false ? null : identity.email,
                websiteUrl: summary.receiptWebsite === false ? null : identity.websiteUrl,
              }}
            />
          )}
        </div>
        <div
          style={{
            textAlign: 'center',
            borderBottom: '1px solid currentColor',
            paddingBottom: '1rem',
          }}
        >
          <h1
            style={{
              fontSize: '1.25rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              margin: '0 0 .6rem',
            }}
          >
            {t(hasPayment ? 'Digital receipt' : 'Guest check')}
          </h1>
          <div
            style={{
              display: 'flex',
              gap: '.5rem',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
            }}
          >
            <strong>
              {result.order.number}
              {result.order.dailyNumber && (
                <>
                  <br />
                  Record ID: {result.order.dailyNumber}
                </>
              )}
            </strong>
            <span
              style={{
                background: 'var(--brand)',
                color: 'var(--brand-foreground)',
                padding: '.25rem .65rem',
                borderRadius: '.25rem',
              }}
            >
              {t(summary.status)}
            </span>
          </div>
        </div>
        <p>
          {summary.outlet}
          {summary.destination !== 'Pickup' ? ' (' + summary.destination + ')' : ''} ·{' '}
          {summary.date}
        </p>
        {summary.customer && <p>{summary.customer}</p>}
        {result.order.items.map((item, index) => (
          <div className="order-line" key={index}>
            <span>
              {item.quantity} × {item.name}
              {item.quantity > 1 && summary.items[index] && (
                <small> @ {amount(summary.items[index]!.unit)}</small>
              )}
              {summary.items[index]?.modifiers?.map((mod, i) => (
                <small key={i} style={{ display: 'block' }}>
                  + {mod}
                </small>
              ))}
              {item.notes && <small style={{ display: 'block' }}>{item.notes}</small>}
            </span>
            <strong>{amount(item.lineMinor)}</strong>
          </div>
        ))}
        <dl className="receipt-totals">
          {(summary.subtotal !== summary.total || Number(totals.serviceCharge) > 0) && (
            <div>
              <dt>{t('Subtotal')}</dt>
              <dd>{amount(summary.subtotal)}</dd>
            </div>
          )}
          {Number(summary.promotion) > 0 && (
            <div>
              <dt>{summary.promotionName ?? t('Discount (included)')}</dt>
              <dd>{amount(summary.promotion)}</dd>
            </div>
          )}
          {Number(summary.discount) > 0 && (
            <div>
              <dt>{t('Discount')}</dt>
              <dd>−{amount(summary.discount)}</dd>
            </div>
          )}
          {Number(summary.adjustment) > 0 && (
            <div>
              <dt>{t('Adjustment')}</dt>
              <dd>−{amount(summary.adjustment)}</dd>
            </div>
          )}
          {Number(totals.serviceCharge) > 0 && (
            <div>
              <dt>{t('Service charge')}</dt>
              <dd>{amount(totals.serviceCharge)}</dd>
            </div>
          )}
          {totals.gratuity && Number(totals.gratuity) > 0 && (
            <div>
              <dt>{t('Gratuity')}</dt>
              <dd>{amount(totals.gratuity)}</dd>
            </div>
          )}
          {Number(totals.ofWhichVat) > 0 && (
            <div>
              <dt>{summary.vat}</dt>
              <dd>{amount(totals.ofWhichVat)}</dd>
            </div>
          )}
          <div className="total-row">
            <dt>{t('Total')}</dt>
            <dd>{amount(summary.total)}</dd>
          </div>
          {summary.staffName && (
            <div>
              <dt>{t('Staff')}</dt>
              <dd>{summary.staffName}</dd>
            </div>
          )}
          {summary.payments.map((entry, i) => (
            <div key={i}>
              <dt>
                {t(entry.method)}
                {entry.time && <small style={{ display: 'block' }}>{entry.time}</small>}
                {entry.sender && <small style={{ display: 'block' }}>From {entry.sender}</small>}
                {entry.transferReference && (
                  <small style={{ display: 'block', overflowWrap: 'anywhere' }}>
                    Transfer ref {entry.transferReference}
                  </small>
                )}
                {entry.reference && (
                  <small style={{ display: 'block' }}>Ref {entry.reference}</small>
                )}
                {entry.change && entry.tendered && (
                  <small style={{ display: 'block' }}>
                    {t('Tendered')} {amount(entry.tendered)} · {t('Change')} {amount(entry.change)}
                  </small>
                )}
              </dt>
              <dd>{amount(entry.amount, entry.currency)}</dd>
            </div>
          ))}
          {Number(summary.posted) > 0 && (
            <div>
              <dt>{t('Room charge')}</dt>
              <dd>{amount(summary.posted)}</dd>
            </div>
          )}
          {Number(summary.refunded) > 0 && (
            <div>
              <dt>{t('Refunded')}</dt>
              <dd>{amount(summary.refunded)}</dd>
            </div>
          )}
          {Number(summary.outstanding) > 0 && (
            <div>
              <dt>{t('Balance outstanding')}</dt>
              <dd>{amount(summary.outstanding)}</dd>
            </div>
          )}
        </dl>
        {rateDisclosure(context) && (
          <p>
            {displayMoney(summary.total, context)} · {rateDisclosure(context)}
          </p>
        )}
        <p>{t('Thank you for choosing us.')}</p>
        <form
          className="receipt-downloads"
          action={`/guest-api/orders/${encodeURIComponent(id)}/receipt.pdf`}
          method="get"
        >
          <label htmlFor="receipt-document">{t('Document')}</label>
          <select
            id="receipt-document"
            name="document"
            defaultValue={hasPayment ? 'sales' : 'check'}
          >
            {hasPayment && <option value="sales">{t('Sales receipt')}</option>}
            {Number(summary.outstanding) > 0 && !Number(summary.refunded) && (
              <option value="check">{t('Guest check')}</option>
            )}
            <option value="digital">{t('Detailed digital receipt')} · A4</option>
            {canInvoice && <option value="vat">{t('VAT invoice')}</option>}
            {Number(summary.refunded) > 0 && <option value="refund">{t('Refund receipt')}</option>}
          </select>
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
