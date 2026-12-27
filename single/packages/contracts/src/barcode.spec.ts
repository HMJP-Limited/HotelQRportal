import { describe, expect, it } from 'vitest';
import { expandUpce, resolveScan, retailCode } from './barcode.js';
describe('Hotel SKU', () => {
  it('uses one retail key for equivalent identifiers, preserving leading zeros', () => {
    const gtin = '00036000291452';
    for (const value of [
      '036000291452',
      '0036000291452',
      gtin,
      '(01)' + gtin,
      ']d201' + gtin + '10ABC',
      'https://id.gs1.org/01/' + gtin,
    ])
      expect(retailCode(value)).toBe(gtin);
    expect(expandUpce('04252614')).toBe('042100005264');
  });
  it('rejects malformed codes, non-product QR links and wrong check digits', () => {
    for (const v of [
      '',
      '00000000',
      '1234567890123',
      'https://example.org/room/1',
      '4006381333932',
    ])
      expect(retailCode(v)).toBeNull();
  });
  it('resolves only a unique outlet match and honors pack quantities', () => {
    const product = {
      id: 'outlet-item',
      sku: 'RED-001',
      barcodes: [{ key: 'HS-ABC', units: 6, label: '6 pack' }],
    };
    expect(resolveScan([product], 'hs-abc')?.units).toBe(6);
    expect(resolveScan([product], 'red-001')?.units).toBe(1);
    expect(resolveScan([product], 'RED-00')).toBeUndefined();
    expect(resolveScan([product, { ...product, id: 'other' }], 'HS-ABC')).toBeUndefined();
    expect(resolveScan([], 'HS-ABC')).toBeUndefined();
  });
});
