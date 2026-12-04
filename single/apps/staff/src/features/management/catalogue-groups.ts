export type CatalogueGroup = 'all' | 'red' | 'blue' | 'other' | 'services';
export const catalogueGroups = {
  all: {
    title: 'All Products',
    description: 'Manage products across every catalogue group.',
    to: '/management/dishes',
  },
  red: {
    title: 'Red Menu · Drinks & Wine',
    description: 'Manage drinks, wine, spirits and non-alcoholic beverages.',
    to: '/management/catalogue/red',
  },
  blue: {
    title: 'Blue Menu · Food & Meals',
    description: 'Manage food, snacks, sides and prepared meals.',
    to: '/management/catalogue/blue',
  },
  other: {
    title: 'Personal Care & Toiletries',
    description: 'Manage toiletries and personal care essentials sold by the hotel.',
    to: '/management/catalogue/other',
  },
  services: {
    title: 'Hotel Services',
    description:
      'Manage fresh towels, concierge and spa availability and prices by outlet. A zero price makes a service complimentary. Housekeeping, team assistance and bill requests are always complimentary.',
    to: '/management/catalogue/services',
  },
} as const;

export function productCatalogueGroup(item: {
  sku: string;
  sourceData?: unknown;
}): Exclude<CatalogueGroup, 'all'> | 'ungrouped' {
  const source = item.sourceData;
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    const data = source as Record<string, unknown>;
    if (data.catalogue_group === 'ungrouped') return 'ungrouped';
    if (typeof data.hotelService === 'string') return 'services';
    if (data.source_group === 'personal_care') return 'other';
    // Import provenance survives an admin changing a product's name, category or SKU.
    if (typeof data.datasetId === 'string') {
      if (data.datasetId.startsWith('ternopil-dew-red-menu-')) return 'red';
      if (data.datasetId.startsWith('ternopil-dew-blue-menu-')) return 'blue';
    }
    if (data.source_group === 'red' || data.source_group === 'blue') return data.source_group;
  }
  if (item.sku.startsWith('TDH-RED-')) return 'red';
  if (item.sku.startsWith('TDH-BLUE-')) return 'blue';
  return 'ungrouped';
}
