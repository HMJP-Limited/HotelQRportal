import { CartResponseSchema } from '@hotelqr/contracts';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { guestApi, guestPropertyContext } from '../lib/api';
import { CartActions } from './cart-actions';
import { CartTotals } from './cart-totals';
import { GuestLocation } from '../components/guest-location';
import { rateDisclosure } from '../lib/display-money';

export const dynamic = 'force-dynamic';

export default async function CartPage() {
  const sid = (await cookies()).get('sid')?.value;
  if (!sid) redirect('/');
  const [cart, context] = await Promise.all([
    guestApi('/cart', sid).then((value) => CartResponseSchema.parse(value)),
    guestPropertyContext(sid),
  ]);
  return (
    <main className="guest-shell commerce-shell">
      <Link className="back-link" href="/menu">
        ← Continue browsing
      </Link>
      <header className="commerce-heading">
        <span className="eyebrow eyebrow--dark">Your order</span>
        <h1>Cart</h1>
      </header>
      <GuestLocation context={context} />
      <CartActions cart={cart} context={context} />
      <CartTotals cart={cart} context={context} />
      {rateDisclosure(context) ? (
        <p className="currency-disclosure">{rateDisclosure(context)}</p>
      ) : null}
      <Link className="primary-link" href={cart.items.length ? '/checkout' : '/menu'}>
        {cart.items.length ? 'Continue to checkout' : 'Browse the menu'}
      </Link>
    </main>
  );
}
