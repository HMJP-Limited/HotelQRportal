import { PaymentReturn } from './payment-return';

export default function PaymentReturnPage({
  searchParams,
}: {
  searchParams: { orderId?: string };
}) {
  return <PaymentReturn orderId={searchParams.orderId} />;
}
