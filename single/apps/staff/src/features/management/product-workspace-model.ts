import type { MenuItem, ProductOutletBinding } from './types.js';

export const productLabel = (item: MenuItem) =>
  item.baseNameI18n.en ?? Object.values(item.baseNameI18n)[0] ?? item.sku;
export const outletLabel = (outlet: { id: string; nameI18n: Record<string, string> }) =>
  outlet.nameI18n.en ?? Object.values(outlet.nameI18n)[0] ?? outlet.id;

export function productPriceMode(
  item: MenuItem,
  binding: ProductOutletBinding,
  baseCurrency?: string,
): 'default' | 'custom' {
  if (baseCurrency && binding.currency !== baseCurrency) return 'custom';
  if (binding.priceSource === 'default') return 'default';
  if (binding.priceSource === 'custom') return 'custom';
  return item.catalogManaged && binding.priceOverrideMinor == null ? 'default' : 'custom';
}

export function productAssigned(item: MenuItem, outletId: string): boolean {
  if (item.catalogAssignmentMode === 'selected') return !!item.catalogOutletIds?.includes(outletId);
  return (
    !!item.outletMenuItems?.some((binding) => binding.outletId === outletId) &&
    (!item.catalogManaged || !item.catalogOutletId || item.catalogOutletId === outletId)
  );
}

export const priceInput = (minor: number | null | undefined) =>
  minor == null ? '' : (minor / 100).toFixed(2);

export function parseProductPrice(value: string, label = 'Price'): number {
  const text = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text))
    throw new Error(`${label}: enter a non-negative amount with up to two decimal places.`);
  const [whole, fraction = ''] = text.split('.');
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor) || minor > 2147483647)
    throw new Error(`${label}: the amount must not exceed 21,474,836.47.`);
  return minor;
}
