export function productCatalogueGroup(item: {
  sku: string;
  sourceData?: unknown;
}): 'red' | 'blue' | 'other' | 'services' | 'ungrouped' {
  const source = item.sourceData;
  if (source && typeof source === 'object' && !Array.isArray(source)) {
    const data = source as Record<string, unknown>;
    if (data.catalogue_group === 'ungrouped') return 'ungrouped';
    if (typeof data.hotelService === 'string') return 'services';
    if (data.source_group === 'personal_care') return 'other';
    // Imported membership survives edits to the name, category and SKU.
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
