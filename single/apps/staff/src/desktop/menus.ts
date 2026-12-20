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
