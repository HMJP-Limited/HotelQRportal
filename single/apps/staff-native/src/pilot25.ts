export const menuLabels = { food: 'Food', drinks: 'Drinks', services: 'Services' };
export type Section = keyof typeof menuLabels;
type Product = { menuSection?: Section; serviceType?: string; sku?: string };
export function sectionOf(item: Product): Section {
  return item.serviceType
    ? 'services'
    : (item.menuSection ?? (item.sku?.toUpperCase().startsWith('TDH-RED-') ? 'drinks' : 'food'));
}
export function sections(
  menu: { items: Product[]; posMenus?: { order: Section[]; initial: Section; hideEmpty: boolean } },
  selection?: Section,
) {
  const config = menu.posMenus;
  const available = new Set(menu.items.map(sectionOf));
  const tabs = (config?.order ?? (Object.keys(menuLabels) as Section[])).filter(
    (id) => !config?.hideEmpty || id === 'services' || available.has(id),
  );
  const active =
    selection && tabs.includes(selection)
      ? selection
      : config && tabs.includes(config.initial)
        ? config.initial
        : (tabs.find((t) => available.has(t)) ?? tabs[0]);
  return { tabs, active };
}
export function requestBody(
  type: string,
  target: string,
  details: string,
  amount: string,
  time: string,
  now = Date.now(),
) {
  const [kind, location] = target.split('/');
  if (!location || !['room', 'table'].includes(kind!)) throw Error('Choose a room or table');
  const quantity = type === 'towels' ? Number(amount) : null;
  if (quantity !== null && (!Number.isInteger(quantity) || quantity < 1 || quantity > 10))
    throw Error('Choose 1 to 10 towels');
  const text = details.trim();
  if ((text || ['spa', 'concierge'].includes(type)) && text.length < 3)
    throw Error('Enter at least 3 characters');
  const when = time ? new Date(time.trim().replace(' ', 'T')).getTime() : NaN;
  if (
    (time || type === 'spa') &&
    (!Number.isFinite(when) || when < now + 900000 || when > now + 90 * 86400000)
  )
    throw Error('Choose a time between 15 minutes and 90 days from now');
  return {
    kind,
    location,
    request: {
      type,
      details: text || null,
      quantity,
      requestedFor: time ? new Date(when).toISOString() : null,
    },
  };
}
export function department(type: string, details?: string) {
  if (type === 'maintenance' || details?.startsWith('[Maintenance]')) return 'Maintenance';
  if (type === 'laundry' || details?.startsWith('[Laundry]')) return 'Laundry';
  return (
    (
      {
        housekeeping: 'Housekeeping',
        towels: 'Housekeeping',
        concierge: 'Reception',
        spa: 'Spa',
        bill: 'Cashier',
        waiter: 'Service',
      } as Record<string, string>
    )[type] ?? 'Service'
  );
}
