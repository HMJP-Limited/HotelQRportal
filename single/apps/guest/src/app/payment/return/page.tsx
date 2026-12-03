import { cookies } from 'next/headers';
import { guestPropertyContext } from '../../lib/api';
import { PaymentReturn } from './payment-return';

export default async function PaymentReturnPage({
  searchParams,
}: {
  searchParams: Promise<{ orderId?: string }>;
}) {
  const sid = (await cookies()).get('sid')?.value;
  const locale = sid ? (await guestPropertyContext(sid).catch(() => null))?.locale : 'en';
  return <PaymentReturn language={locale ?? 'en'} orderId={(await searchParams).orderId} />;
}
