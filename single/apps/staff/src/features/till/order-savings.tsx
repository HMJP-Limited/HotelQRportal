import './order-savings.css';

export type OrderSavings = {
  discountMinor?: number;
  promotionMinor?: number;
  promotionName?: string;
};

export function OrderSavingsLabels({ bill }: { bill: OrderSavings | undefined }) {
  return (
    <>
      {!!bill?.discountMinor && <span className="order-savings-label is-discount">Discount</span>}
      {!!bill?.promotionMinor && (
        <span className="order-savings-label is-promotion" title={bill.promotionName}>
          Promo
        </span>
      )}
    </>
  );
}
