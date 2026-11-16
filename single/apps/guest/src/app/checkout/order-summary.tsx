import Link from 'next/link';
import type { CartResponse, GuestPropertyContext } from '@hotelqr/contracts';
import { GuestImage } from '../components/guest-image';
import { CartTotals } from '../cart/cart-totals';
import { displayMoney } from '../lib/display-money';
import { menuTagLabel } from '../lib/guest-copy';
export function CheckoutSummary({
  cart,
  context,
}: {
  cart: CartResponse;
  context: GuestPropertyContext;
}) {
  return (
    <>
      <header className="checkout-summary-heading">
        <div>
          <span>Review your order</span>
          <h2>Order summary</h2>
        </div>
        <Link href="/cart">Edit cart</Link>
      </header>
      <details className="checkout-summary" open>
        <summary>
          {cart.items.reduce((sum, item) => sum + item.quantity, 0)} items · view details
        </summary>
        {cart.items.map((item) => {
          const choices = item.selectedModifiers.flatMap((selected) => {
            const group = item.modifierGroups?.find((group) => group.id === selected.groupId),
              option = group?.options.find((option) => option.id === selected.optionId);
            return option
              ? [
                  {
                    name: `${group?.name}: ${option.name}${selected.qty > 1 ? ` ×${selected.qty}` : ''}`,
                    allergens: option.allergenTags,
                  },
                ]
              : [{ name: 'Saved option', allergens: [] }];
          });
          const allergens = [
            ...new Set([
              ...(item.allergenTags ?? []),
              ...choices.flatMap((choice) => choice.allergens),
            ]),
          ];
          return (
            <article className="checkout-summary__line" key={item.id}>
              <GuestImage src={item.imageUrl} alt={item.name} className="commerce-item-photo" />
              <div>
                <h3>
                  {item.quantity} × {item.name}
                </h3>
                {choices.length > 0 && (
                  <ul>
                    {choices.map((choice, index) => (
                      <li key={index}>{choice.name}</li>
                    ))}
                  </ul>
                )}
                {item.notes && <p>{item.notes}</p>}
                {context.allergensEnabled !== false && allergens.length > 0 && (
                  <p className="checkout-allergen-tags">
                    Contains:{' '}
                    {allergens.map((tag) => menuTagLabel(tag, context.locale)).join(' · ')}
                  </p>
                )}
                <strong>{displayMoney(item.linePriceMinor, context)}</strong>
              </div>
            </article>
          );
        })}
      </details>
      <CartTotals cart={cart} context={context} />
    </>
  );
}
