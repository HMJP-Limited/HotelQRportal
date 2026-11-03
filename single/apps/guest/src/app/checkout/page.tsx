import { CartResponseSchema } from '@hotelqr/contracts';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { guestApi, guestPropertyContext } from '../lib/api';
import { CartTotals } from '../cart/cart-totals';
import { GuestImage } from '../components/guest-image';
import { GuestLocation } from '../components/guest-location';
import { displayMoney } from '../lib/display-money';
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
      <GuestLocation context={context} />
      <details className="checkout-summary" open>
        <summary>
          Order summary ({cart.items.reduce((sum, item) => sum + item.quantity, 0)} items)
        </summary>
        {cart.items.map((item) => (
          <div className="checkout-summary__line" key={item.id}>
            <GuestImage src={item.imageUrl} alt={item.name} className="commerce-item-photo" />
            <div>
              <strong>
                {item.quantity} × {item.name}
              </strong>
              {item.notes ? <small>{item.notes}</small> : null}
            </div>
            <strong>{displayMoney(item.linePriceMinor, context)}</strong>
          </div>
        ))}
      </details>
      <CartTotals cart={cart} context={context} />
      <CheckoutForm cart={cart} context={context} />
    </main>
  );
}
