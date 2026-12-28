import type { Item, Context } from '../features/assisted-orders/page.js';

export const menuLabels = { food: 'Food menu', drinks: 'Drink menu', services: 'Services' };
export type Section = keyof typeof menuLabels;
export type PosMenus = { order: Section[]; initial: Section; hideEmpty: boolean };

export function sectionOf(item: Item): Section {
  if (item.serviceType) return 'services';
  return item.menuSection ?? (item.sku?.toUpperCase().startsWith('TDH-RED-') ? 'drinks' : 'food');
}

export function menuView(menu: Context | undefined, selected?: Section) {
  const all = menu?.items ?? [];
  const policy = menu?.posMenus;
  const enabled = policy?.order ?? (Object.keys(menuLabels) as Section[]);
  const available = new Set(all.map(sectionOf));
  const tabs = policy?.hideEmpty === false ? enabled : enabled.filter((t) => available.has(t));
  const initial = policy?.initial ?? 'food';
  const active =
    selected && tabs.includes(selected)
      ? selected
      : available.has(initial) && enabled.includes(initial)
        ? initial
        : (tabs.find((t) => available.has(t)) ?? tabs[0]);
  return { tabs, active, items: all.filter((i) => sectionOf(i) === active) };
}

// A blank explicit selection means the cashier chose the full menu.
export function menuCategory(
  section: Section | undefined,
  selection: string | undefined,
  query: string,
  favouriteCount: number,
) {
  if (selection !== undefined) return selection;
  return (section === 'food' || section === 'drinks') && favouriteCount > 0 && !query.trim()
    ? 'fav'
    : '';
}

// These requests have no catalogue product. Ship their photos with the till.
// Maintenance and laundry still route via housekeeping, with distinct names.
export const serviceShortcuts: Item[] = (
  [
    [
      'housekeeping',
      'Housekeeping',
      new URL('./service-images/housekeeping.webp', import.meta.url),
    ],
    ['waiter', 'Call staff', new URL('./service-images/waiter.webp', import.meta.url)],
    ['bill', 'Request bill', new URL('./service-images/bill.webp', import.meta.url)],
    ['housekeeping', 'Maintenance', new URL('./service-images/maintenance.webp', import.meta.url)],
    ['housekeeping', 'Laundry inquiry', new URL('./service-images/laundry.webp', import.meta.url)],
  ] as const
).map(([serviceType, name, image]) => ({
  id: 'shortcut-' + name,
  name,
  serviceType,
  imageUrl: image.href,
  photoFit: 'contain',
  priceMinor: '0',
  modifierGroups: [],
  allergenTags: [],
}));

// Rank eligible items before search and pagination. Manual picks are kept
// separately so they survive dropping out of the automatic top 24.
export function favouriteMenu(items: Item[], ranked: readonly string[], manual: readonly string[]) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const ordered = [...new Set(ranked)].filter((id) => byId.has(id));
  const automatic = new Set(ordered.slice(0, 24));
  const ids = new Set([...automatic, ...ordered.filter((id) => manual.includes(id)), ...manual]);
  return { automatic, items: [...ids].flatMap((id) => byId.get(id) ?? []) };
}
