export type CatalogueGroup = 'all' | 'red' | 'blue' | 'other';
export const catalogueGroups = {
  all: {
    title: 'All Products',
    description: 'Manage products across every catalogue group.',
    to: '/management/dishes',
  },
  red: {
    title: 'Red Menu',
    description: 'Manage products from the Red Menu and their shared outlet settings.',
    to: '/management/catalogue/red',
  },
  blue: {
    title: 'Blue Menu',
    description: 'Manage products from the Blue Menu and their shared outlet settings.',
    to: '/management/catalogue/blue',
  },
  other: {
    title: 'Other Products',
    description: 'Manage products outside the imported Red and Blue Menus.',
    to: '/management/catalogue/other',
  },
} as const;

export function productCatalogueGroup(item: {
  sku: string;
  sourceData?: unknown;
}): Exclude<CatalogueGroup, 'all'> {
  const source = item.sourceData;
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    const data = source as Record<string, unknown>;
    // Import provenance survives an admin changing a product's name, category or SKU.
    if (typeof data.datasetId === 'string') {
      if (data.datasetId.startsWith('ternopil-dew-red-menu-')) return 'red';
      if (data.datasetId.startsWith('ternopil-dew-blue-menu-')) return 'blue';
    }
    if (data.source_group === 'red' || data.source_group === 'blue') return data.source_group;
  }
  if (item.sku.startsWith('TDH-RED-')) return 'red';
  if (item.sku.startsWith('TDH-BLUE-')) return 'blue';
  return 'other';
}
