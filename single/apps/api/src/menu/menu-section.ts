import { productCatalogueGroup, type GuestMenuSection } from '@hotelqr/contracts';
export function menuSection(item: {
  sku: string;
  sourceData: unknown;
  category: { code: string } | null;
}): GuestMenuSection {
  const group = productCatalogueGroup(item);
  return group === 'red' || (group === 'ungrouped' && item.category?.code.startsWith('tdh-red-'))
    ? 'drinks'
    : 'food';
}
