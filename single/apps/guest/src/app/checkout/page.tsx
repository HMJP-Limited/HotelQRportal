import { CartResponseSchema } from '@hotelqr/contracts';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { guestApi, guestPropertyContext } from '../lib/api';
import { CheckoutForm } from './checkout-form';

export const dynamic = 'force-dynamic';

export default async function CheckoutPage() {
  const sid = (await cookies()).get('sid')?.value;
  if (!sid) redirect('/');
  const [cart, context] = await Promise.all([
    guestApi('/cart', sid).then((value) => CartResponseSchema.parse(value)),
    guestPropertyContext(sid),
  ]);
  if (cart.items.length === 0) redirect('/cart');
  return (
    <main className="guest-shell commerce-shell">
      <Link className="back-link" href="/cart">
        ← Back to cart
      </Link>
      <header className="commerce-heading">
        <span className="eyebrow eyebrow--dark">Review & confirm</span>
        <h1>Checkout</h1>
      </header>
      <CheckoutForm cart={cart} context={context} />
    </main>
  );
}
