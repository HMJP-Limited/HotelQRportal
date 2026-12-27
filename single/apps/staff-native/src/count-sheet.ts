import { retailCode } from '../../../packages/contracts/src/barcode';
type Product = {
  id: string;
  sku?: string;
  name: string;
  active: boolean;
  tracked: boolean;
  offers: {
    outletId: string;
    assigned: boolean;
    routed: boolean;
    supplyLocation?: string;
    stockMode: string;
  }[];
};
type Link = { item_id: string; state: string; code: string; details: { units: number } };
export function countCatalogue(
  data: { access: { stock?: boolean }; products: Product[]; links: Link[] },
  outlet: string,
) {
  if (!data.access.stock) return [];
  return data.products.flatMap((p) => {
    const offer = p.offers.find((o) => o.outletId === outlet && o.assigned);
    if (!p.active || !p.tracked || !offer || (offer.routed && offer.supplyLocation !== outlet))
      return [];
    const source = offer.routed || offer.stockMode === 'outlet' ? outlet : 'shared';
    const codes = data.links
      .filter((l) => l.item_id === p.id && l.state === 'active')
      .map((l) => ({ key: retailCode(l.code), units: l.details.units }))
      .filter((l) => l.key && Number.isInteger(l.units) && l.units >= 1 && l.units <= 99);
    return [{ id: p.id, sku: p.sku, name: p.name, source, codes }];
  });
}
export type SheetData = { catalogue: ReturnType<typeof countCatalogue>; at: number; key: string };
export function countAccess(sheet: SheetData | undefined, key: string, now: number) {
  return !!sheet && sheet.key === key && sheet.at <= now && now - sheet.at < 8 * 3600000;
}
export function scanCount(items: SheetData['catalogue'], code: string) {
  const raw = code.trim().toUpperCase(),
    key = retailCode(raw);
  if (!raw) return;
  const hits = items.flatMap((p) => {
    const codes = p.codes.filter((c) => c.key && c.key === key);
    if (!codes.length && raw !== p.sku?.trim().toUpperCase()) return [];
    return codes.length > 1 ||
      (codes[0] && codes[0].units !== 1 && raw === p.sku?.trim().toUpperCase())
      ? [null]
      : [{ ...p, units: codes[0]?.units ?? 1 }];
  });
  return hits.length === 1 ? hits[0] : undefined;
}
