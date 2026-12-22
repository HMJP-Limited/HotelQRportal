import type { PaymentMethod } from '@hotelqr/contracts';

export const paymentLabels: Record<PaymentMethod | 'owner_internal', string> = {
  cash_on_delivery: 'Cash',
  manual_pos: 'POS terminal',
  manual_transfer: 'Bank transfer',
  card: 'Online card',
  room_charge: 'Room charge',
  owner_internal: 'Owner account',
};

export function PaymentFilter({
  value,
  change,
  label = 'Filter by payment method',
  outstanding = false,
}: {
  value: string;
  change: (method: string) => void;
  label?: string;
  outstanding?: boolean;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
      <option value="">All payment methods</option>
      {Object.entries(paymentLabels).map(
        ([id, name]) =>
          (!outstanding || ['manual_pos', 'manual_transfer', 'cash_on_delivery'].includes(id)) && (
            <option key={id} value={id}>
              {name}
            </option>
          ),
      )}
    </select>
  );
}
