import { PromoCode } from '../cart/promo-code';
import { GuestActionLayout } from '../components/guest-action-layout';
import { guestText } from '../lib/journey-copy';
import { CartResponseSchema, textDirection } from '@hotelqr/contracts';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { guestApi, GuestApiError, guestPropertyContext } from '../lib/api';
import { guestLogoBrand } from '../lib/public-branding';
import { GuestLogo } from '../components/guest-logo';
import { GuestLocation } from '../components/guest-location';
import { CheckoutSummary } from './order-summary';
import { CheckoutForm } from './checkout-form';
export const dynamic = 'force-dynamic';
export default async function CheckoutPage() {
  const sid = (await cookies()).get('sid')?.value;
  if (!sid) redirect('/');
  let cart, context;
  try {
    [cart, context] = await Promise.all([
      guestApi('/cart', sid).then((value) => CartResponseSchema.parse(value)),
      guestPropertyContext(sid),
    ]);
  } catch (error) {
    if (error instanceof GuestApiError && error.status === 401) redirect('/');
    throw error;
  }
  if (!cart.items.length) redirect('/cart');
  const t = guestText(context.locale);
  const options = (await guestApi('/payments/direct', sid)) as { methods: string[]; mode: string };
  const brand = await guestLogoBrand(context);
  return (
    <main
      className="guest-shell commerce-shell guest-checkout"
      lang={context.locale}
      dir={textDirection(context.locale)}
      data-sticky-checkout={context.presentation?.stickyBasket ?? true}
    >
      <GuestActionLayout enabled={context.presentation?.stickyBasket ?? true} maxWidth={950}>
        <header className="guest-checkout-header">
          <Link className="back-link" href="/cart">
            {context.locale === 'ar' ? '→' : '←'} {t('Back to cart')}{' '}
          </Link>
          <GuestLogo brand={brand} />
          <span>{t('Review & confirm')}</span>
        </header>
        <div className="guest-checkout-heading">
          <div>
            <span className="checkout-eyebrow">{t('One last look')}</span>
            <h1>{t('Checkout')}</h1>
            <p>{t('Choose how to pay, confirm your details and review your order.')}</p>
          </div>
          <GuestLocation context={context} />
        </div>
        <PromoCode code={cart.promoCode} />
        <CheckoutForm
          options={options}
          cart={cart}
          context={context}
          summary={<CheckoutSummary cart={cart} context={context} />}
        />
      </GuestActionLayout>
    </main>
  );
}
