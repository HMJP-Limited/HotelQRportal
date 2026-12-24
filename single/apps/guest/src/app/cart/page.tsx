import { PromoCode } from '../cart/promo-code';
import { GuestActionLayout } from '../components/guest-action-layout';
import { CartResponseSchema, LanguageTagSchema, textDirection } from '@hotelqr/contracts';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { guestApi, guestPropertyContext, GuestApiError } from '../lib/api';
import { CartActions } from './cart-actions';
import { cartCopy } from './cart-copy';
import { GuestLogo } from '../components/guest-logo';
import { guestLogoBrand } from '../lib/public-branding';
import { GuestLocation } from '../components/guest-location';
import { rateDisclosure } from '../lib/display-money';
import { menuFilterHref, readMenuQuery, type MenuQuery } from '../menu/menu-navigation';

export const dynamic = 'force-dynamic';

export default async function CartPage({
  searchParams,
}: {
  searchParams: Promise<MenuQuery & { edit?: string }>;
}) {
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
  const copy = cartCopy(context.locale),
    brand = await guestLogoBrand(context);
  const params = await searchParams;
  const browse = readMenuQuery(params, context.allergensEnabled !== false);
  const language = LanguageTagSchema.safeParse(params.lang).data ?? context.locale;
  const backToMenu = menuFilterHref(
    language,
    browse.allergens,
    browse.dietary,
    browse.query,
    browse.category,
    browse.section,
  );
  return (
    <main
      className="guest-shell commerce-shell guest-cart"
      lang={context.locale}
      dir={textDirection(context.locale)}
      data-sticky-checkout={context.presentation?.stickyBasket ?? true}
    >
      <GuestActionLayout enabled={context.presentation?.stickyBasket ?? true} maxWidth={950}>
        <header className="guest-cart-header">
          <Link className="back-link" href={backToMenu}>
            {context.locale === 'ar' ? '→' : '←'} {copy.continueBrowsing}
          </Link>
          <GuestLogo brand={brand} />
          <span className="guest-cart-header-label">{copy.eyebrow}</span>
        </header>
        <div className="guest-cart-heading">
          <div>
            <span className="guest-cart-eyebrow">{copy.eyebrow}</span>
            <h1 tabIndex={-1}>{copy.title}</h1>
            <p>{copy.intro}</p>
          </div>
          <GuestLocation context={context} />
        </div>
        {!!cart.items.length && <PromoCode code={cart.promoCode} />}
        <CartActions editLine={params.edit} cart={cart} context={context} backToMenu={backToMenu} />
        {rateDisclosure(context) && (
          <p className="currency-disclosure">{rateDisclosure(context)}</p>
        )}
      </GuestActionLayout>
    </main>
  );
}
