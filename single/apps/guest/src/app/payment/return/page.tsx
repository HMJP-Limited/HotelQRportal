import { PaymentReturn } from './payment-return';

export default async function PaymentReturnPage({
  searchParams,
}: {
  searchParams: Promise<{ orderId?: string }>;
}) {
  return <PaymentReturn orderId={(await searchParams).orderId} />;
}
