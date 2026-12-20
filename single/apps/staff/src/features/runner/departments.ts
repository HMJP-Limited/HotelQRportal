export function team(type: string, details?: string | null) {
  if (details?.startsWith('[Maintenance]')) return 'Maintenance';
  if (details?.startsWith('[Laundry]')) return 'Laundry';
  return (
    (
      {
        housekeeping: 'Housekeeping',
        laundry: 'Laundry',
        maintenance: 'Maintenance',
        towels: 'Housekeeping',
        concierge: 'Reception',
        spa: 'Spa',
        bill: 'Cashier',
        waiter: 'Service',
      } as Record<string, string>
    )[type] ?? 'Service'
  );
}
