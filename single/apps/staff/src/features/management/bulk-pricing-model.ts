import type { ProductWorkspaceUpdate, ProductWorkspaceOutlet } from '@hotelqr/contracts';
import type { MenuItem, Outlet } from './types.js';
import {
  parseProductPrice,
  productLabel,
  productPriceMode,
  outletLabel,
} from './product-workspace-model.js';

export interface BulkOutletDraft {
  mode: 'default' | 'custom';
  price: string;
}
export interface BulkProductDraft {
  baseline: MenuItem;
  basePrice?: string;
  outlets: Record<string, BulkOutletDraft>;
}
export type BulkDrafts = Record<string, BulkProductDraft>;
export interface BulkPriceChange {
  product: string;
  outlet: string;
  currency: string;
  before: number | null;
  after: number;
  beforeMode: string;
  afterMode: string;
  inherited: boolean;
}

/** Review and submission share the same exact, integer-valued calculation. */
export function buildBulkPricing(
  drafts: BulkDrafts,
  propertyId: string,
  baseCurrency: string,
  outlets: Outlet[],
): { request: ProductWorkspaceUpdate; changes: BulkPriceChange[] } {
  const products: ProductWorkspaceUpdate['products'] = [];
  const changes: BulkPriceChange[] = [];
  for (const { baseline: item, basePrice, outlets: edits } of Object.values(drafts)) {
    const name = productLabel(item);
    const nextDefault =
      basePrice === undefined
        ? item.basePriceMinor
        : parseProductPrice(basePrice, `${name}: default price`);
    const baseChanged = basePrice !== undefined && nextDefault !== item.basePriceMinor;
    const patches = new Map<string, ProductWorkspaceOutlet>();
    if (baseChanged) {
      changes.push({
        product: name,
        outlet: 'Product default',
        currency: baseCurrency,
        before: item.basePriceMinor ?? null,
        after: nextDefault!,
        beforeMode: 'Default',
        afterMode: 'Default',
        inherited: false,
      });
      // Include a complete revision snapshot, even for custom-price rows, to protect the review.
      for (const binding of item.outletMenuItems ?? [])
        patches.set(binding.outletId, {
          outletId: binding.outletId,
          expectedRevision: binding.revision,
        });
    }
    for (const binding of item.outletMenuItems ?? []) {
      const edit = edits[binding.outletId];
      const beforeMode = productPriceMode(item, binding, baseCurrency);
      const mode = edit?.mode ?? beforeMode;
      const currency = binding.currency || baseCurrency;
      if (edit?.mode === 'default' && currency !== baseCurrency)
        throw new Error(
          `${name}: ${currency} outlet prices cannot inherit a ${baseCurrency} default.`,
        );
      if (edit?.mode === 'default' && nextDefault == null)
        throw new Error(`${name}: set a product default price before using inheritance.`);
      const after =
        edit?.mode === 'custom'
          ? parseProductPrice(edit.price, `${name}: outlet price`)
          : mode === 'default' && currency === baseCurrency && nextDefault != null
            ? nextDefault
            : binding.priceMinor;
      const modeChanged = edit !== undefined && beforeMode !== mode;
      const priceChanged = after !== binding.priceMinor;
      if (edit && (modeChanged || priceChanged)) {
        patches.set(binding.outletId, {
          outletId: binding.outletId,
          expectedRevision: binding.revision,
          priceMode: mode,
          ...(mode === 'custom' ? { priceMinor: after } : {}),
        });
      }
      if (
        (edit && (modeChanged || priceChanged)) ||
        (baseChanged && mode === 'default' && currency === baseCurrency && priceChanged)
      ) {
        changes.push({
          product: name,
          outlet: outlets.find((o) => o.id === binding.outletId)
            ? outletLabel(outlets.find((o) => o.id === binding.outletId)!)
            : binding.outletId,
          currency,
          before: binding.priceMinor,
          after,
          beforeMode: beforeMode === 'default' ? 'Inherited' : 'Custom',
          afterMode: mode === 'default' ? 'Inherited' : 'Custom',
          inherited: !edit && baseChanged,
        });
      }
    }
    if (baseChanged || [...patches.values()].some((p) => p.priceMode !== undefined)) {
      products.push({
        menuItemId: item.id,
        expectedRevision: item.revision ?? 0,
        ...(baseChanged ? { basePriceMinor: nextDefault! } : {}),
        ...(patches.size ? { outlets: [...patches.values()] } : {}),
      });
    }
  }
  return { request: { propertyId, products }, changes };
}

export function bulkDraftIsStale(draft: BulkProductDraft, current?: MenuItem) {
  if (!current || current.revision !== draft.baseline.revision) return true;
  const before = draft.baseline.outletMenuItems ?? [];
  const after = current.outletMenuItems ?? [];
  return (
    before.length !== after.length ||
    before.some((binding) => {
      const latest = after.find((row) => row.id === binding.id);
      return !latest || latest.revision !== binding.revision;
    })
  );
}
