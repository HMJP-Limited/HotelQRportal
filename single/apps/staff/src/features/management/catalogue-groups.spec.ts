import { describe, expect, it } from 'vitest';
import { productCatalogueGroup } from './catalogue-groups.js';

describe('catalogue menu grouping', () => {
  it('preserves imported membership when an admin renames a SKU', () => {
    expect(
      productCatalogueGroup({
        sku: 'KITCHEN-RICE',
        sourceData: { datasetId: 'ternopil-dew-blue-menu-v1-2026-11-03' },
      }),
    ).toBe('blue');
    expect(
      productCatalogueGroup({ sku: 'CUSTOM-WATER', sourceData: { source_group: 'red' } }),
    ).toBe('red');
  });
  it('uses import provenance before a conflicting SKU prefix', () => {
    expect(
      productCatalogueGroup({
        sku: 'TDH-RED-001',
        sourceData: { datasetId: 'ternopil-dew-blue-menu-v1-2026-11-03', source_group: 'red' },
      }),
    ).toBe('blue');
  });
  it('supports older imports without provenance and keeps manual products accessible', () => {
    expect(productCatalogueGroup({ sku: 'TDH-RED-002' })).toBe('red');
    expect(productCatalogueGroup({ sku: 'TDH-BLUE-160' })).toBe('blue');
    expect(productCatalogueGroup({ sku: 'PERF-JOLLOF' })).toBe('ungrouped');
  });
  it('recognises managed personal care products and hotel services independently of SKU', () => {
    expect(productCatalogueGroup({ sku: 'T', sourceData: { source_group: 'personal_care' } })).toBe(
      'other',
    );
    expect(productCatalogueGroup({ sku: 'T', sourceData: { hotelService: 'towels' } })).toBe(
      'services',
    );
  });
  it('handles incomplete metadata without losing products', () => {
    for (const sourceData of [null, [], false, 'blue', { datasetId: 123, source_group: 'unknown' }])
      expect(productCatalogueGroup({ sku: 'MANUAL-001', sourceData })).toBe('ungrouped');
  });
});
