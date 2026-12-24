import type { CartResponse, GuestPropertyContext } from '@hotelqr/contracts';
import { cartCopy } from './cart-copy';
import { displayMoney } from '../lib/display-money';

export function CartTotals({
  cart,
  context,
}: {
  cart: CartResponse;
  context: GuestPropertyContext;
}) {
  const copy = cartCopy(context.locale);
  return (
    <dl className="totals-card">
      <div>
        <dt>{copy.itemsSubtotal}</dt>
        <dd>
          {displayMoney(cart.promotion?.listSubtotalMinor ?? cart.totals.itemsSubtotal, context)}
        </dd>
      </div>
      {cart.promotion && (
        <div>
          <dt>{cart.promotion.name}</dt>
          <dd>−{displayMoney(cart.promotion.amountMinor, context)}</dd>
        </div>
      )}
      <div>
        <dt>{copy.vat}</dt>
        <dd>{displayMoney(cart.totals.ofWhichVat, context)}</dd>
      </div>
      <div>
        <dt>
          {copy.service}
          {cart.serviceChargeBasis?.type === 'percent'
            ? ' (' + cart.serviceChargeBasis.percent + '%)'
            : cart.serviceChargeBasis?.type === 'fixed'
              ? ' (' +
                (cart.serviceChargeBasis.unit
                  ? context.locale === 'ar'
                    ? cart.serviceChargeBasis.unit === 'tray'
                      ? 'لكل صينية'
                      : 'لكل شخص'
                    : 'per ' + cart.serviceChargeBasis.unit
                  : context.locale === 'ar'
                    ? 'ثابت'
                    : 'fixed fee') +
                ')'
              : ''}
        </dt>
        <dd>{displayMoney(cart.totals.serviceCharge, context)}</dd>
      </div>
      {cart.totals.gratuity !== null && (
        <div>
          <dt>{copy.gratuity}</dt>
          <dd>{displayMoney(cart.totals.gratuity, context)}</dd>
        </div>
      )}
      <div className="total-row">
        <dt>{copy.total}</dt>
        <dd>{displayMoney(cart.totals.total, context)}</dd>
      </div>
    </dl>
  );
}
