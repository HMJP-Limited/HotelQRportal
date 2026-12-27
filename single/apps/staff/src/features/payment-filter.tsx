import type { PaymentMethod } from '@hotelqr/contracts';

export const paymentLabels: Record<PaymentMethod | 'owner_internal', string> = {
  cash_on_delivery: 'Cash',
  manual_pos: 'POS terminal',
  manual_transfer: 'Bank transfer',
  card: 'Online card',
  room_charge: 'Room charge',
  owner_internal: 'Executive Account',
};

export function PaymentFilter({
  value,
  change,
  label = 'Filter by payment method',
  emptyLabel = 'All payment methods',
  outstanding = false,
}: {
  value: string;
  change: (method: string) => void;
  label?: string;
  emptyLabel?: string;
  outstanding?: boolean;
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
      <option value="">{emptyLabel}</option>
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
