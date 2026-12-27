import { guestText } from '../../lib/journey-copy';
import { PlaceOrderResponseSchema } from '@hotelqr/contracts';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { guestApi, guestPropertyContext } from '../../lib/api';
import { displayMoney, rateDisclosure } from '../../lib/display-money';
import { GuestImage } from '../../components/guest-image';
import { GuestLocation } from '../../components/guest-location';
import { DirectPayment } from './direct-payment';
import { PaymentRetry } from './payment-retry';
import { ManualPayment } from '../../components/manual-payment';
import { MenuIcon } from '../../menu/menu-icon';
import './confirmation.css';
import { LiveOrderTracker } from './live-order-tracker';

export const dynamic = 'force-dynamic';

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, cookieStore] = await Promise.all([params, cookies()]);
  const sid = cookieStore.get('sid')?.value;
  if (!sid) redirect('/');
  const [result, context] = await Promise.all([
    guestApi(`/orders/${encodeURIComponent(id)}`, sid).then((value) =>
      PlaceOrderResponseSchema.parse(value),
    ),
    guestPropertyContext(sid),
  ]);
  const t = guestText(context.locale);
  return (
    <main
      lang={context.locale}
      dir={context.locale === 'ar' ? 'rtl' : 'ltr'}
      className="guest-shell commerce-shell order-confirmation"
    >
      <header className="commerce-heading">
        <h1>
          {t('Order')} {result.order.number}
        </h1>
      </header>
      <GuestLocation context={context} />
      {(result.order.paymentMethod === 'manual_transfer' ||
        result.order.paymentMethod === 'manual_pos') &&
        result.payment &&
        !['cancelled', 'voided'].includes(result.status) && (
          <ManualPayment
            key={result.order.id}
            method={result.order.paymentMethod}
            context={context}
            account={result.order.transferAccount}
            collection={result.order.posCollection}
            order={result.order}
            amount={result.payment.outstandingMinor}
          />
        )}
      <LiveOrderTracker
        language={context.locale}
        orderId={result.order.id}
        initialStatus={result.status}
        initialRevision={result.order.revision}
        etaSeconds={result.etaSeconds}
        servicesEnabled={context.presentation?.showServices ?? true}
        allergensEnabled={context.allergensEnabled !== false}
      />
      {result.status === 'cart_pending' && result.order.directChannel ? (
        <DirectPayment id={result.order.id} channel={result.order.directChannel} />
      ) : result.status === 'cart_pending' ? (
        <PaymentRetry
          orderId={result.order.id}
          outstandingMinor={result.payment?.outstandingMinor ?? result.order.totalsMinor.total}
          context={context}
        />
      ) : null}
      <section className="order-card">
        {result.order.items.map((item) => (
          <div className="order-line order-line--with-photo" key={item.id}>
            <GuestImage src={item.imageUrl} alt={item.name} className="commerce-item-photo" />
            <div>
              <strong>
                {item.quantity} × {item.name}
              </strong>
              {item.notes ? <small>{item.notes}</small> : null}
            </div>
            <strong>{displayMoney(item.lineMinor, context)}</strong>
          </div>
        ))}
        <div className="order-line order-line--total">
          <span>{t('Total')}</span>
          <strong>{displayMoney(result.order.totalsMinor.total, context)}</strong>
        </div>
      </section>
      {rateDisclosure(context) ? (
        <p className="currency-disclosure">{rateDisclosure(context)}</p>
      ) : null}
      {result.firs ? (
        <section className="firs-card">
          <span className="eyebrow eyebrow--dark">{t('FIRS e-invoice')}</span>
          <p>
            {t('Status:')} {humanise(result.firs.status)}
          </p>
          <p>
            {t('Invoice:')} {result.firs.invoiceNumber}
          </p>
          {result.firs.firsReference ? (
            <p>
              {t('Reference:')} {result.firs.firsReference}
            </p>
          ) : null}
        </section>
      ) : null}
      <div className="confirmation-links">
        {result.status !== 'cart_pending' && (
          <Link
            className="confirm-action confirm-primary"
            href={`/orders/${result.order.id}/receipt`}
          >
            <MenuIcon name="receipt" />
            {t('View receipt')}
          </Link>
        )}
        <Link className="confirm-action confirm-secondary" href="/menu">
          <MenuIcon name="categories" />
          {t('Back to menu')}
        </Link>
      </div>
    </main>
  );
}

function humanise(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
