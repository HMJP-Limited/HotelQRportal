import { CartResponseSchema } from '@hotelqr/contracts';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { guestApi } from '../lib/api';
import { CartActions } from './cart-actions';

export const dynamic = 'force-dynamic';

export default async function CartPage() {
  const sid = (await cookies()).get('sid')?.value;
  if (!sid) redirect('/');
  const cart = CartResponseSchema.parse(await guestApi('/cart', sid));
  return (
    <main className="guest-shell commerce-shell">
      <Link className="back-link" href="/menu">
        ← Continue browsing
      </Link>
      <header className="commerce-heading">
        <span className="eyebrow eyebrow--dark">Your order</span>
        <h1>Cart</h1>
      </header>
      <CartActions cart={cart} />
      <Totals cart={cart} />
    </main>
  );
}

function Totals({ cart }: { cart: ReturnType<typeof CartResponseSchema.parse> }) {
  return (
    <dl className="totals-card">
      <div>
        <dt>Items (VAT included)</dt>
        <dd>{money(cart.totals.itemsSubtotal, cart.currency)}</dd>
      </div>
      <div>
        <dt>of which VAT</dt>
        <dd>{money(cart.totals.ofWhichVat, cart.currency)}</dd>
      </div>
      <div>
        <dt>Service charge</dt>
        <dd>{money(cart.totals.serviceCharge, cart.currency)}</dd>
      </div>
      <div className="total-row">
        <dt>Total</dt>
        <dd>{money(cart.totals.total, cart.currency)}</dd>
      </div>
    </dl>
  );
}

function money(value: string, currency: string) {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(
    Number(value) / 100,
  );
}
