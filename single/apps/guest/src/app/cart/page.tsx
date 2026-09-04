import { CartResponseSchema } from '@hotelqr/contracts';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { guestApi, guestPropertyContext } from '../lib/api';
import { CartActions } from './cart-actions';
import { displayMoney, rateDisclosure } from '../lib/display-money';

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
      <CartActions cart={cart} context={context} />
      <Totals cart={cart} context={context} />
      {rateDisclosure(context) ? (
        <p className="currency-disclosure">{rateDisclosure(context)}</p>
      ) : null}
    </main>
  );
}

function Totals({
  cart,
  context,
}: {
  cart: ReturnType<typeof CartResponseSchema.parse>;
  context: Awaited<ReturnType<typeof guestPropertyContext>>;
}) {
  return (
    <dl className="totals-card">
      <div>
        <dt>Items (VAT included)</dt>
        <dd>{displayMoney(cart.totals.itemsSubtotal, context)}</dd>
      </div>
      <div>
        <dt>of which VAT</dt>
        <dd>{displayMoney(cart.totals.ofWhichVat, context)}</dd>
      </div>
      <div>
        <dt>Service charge</dt>
        <dd>{displayMoney(cart.totals.serviceCharge, context)}</dd>
      </div>
      <div className="total-row">
        <dt>Total</dt>
        <dd>{displayMoney(cart.totals.total, context)}</dd>
      </div>
    </dl>
  );
}
