import type { CartResponse, GuestPropertyContext } from '@hotelqr/contracts';
import { displayMoney } from '../lib/display-money';

export function CartTotals({
  cart,
  context,
}: {
  cart: CartResponse;
  context: GuestPropertyContext;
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
