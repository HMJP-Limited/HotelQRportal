import {
  ProductWorkspaceUpdateSchema,
  type ProductWorkspaceProduct,
  type ProductWorkspaceOutlet,
} from '@hotelqr/contracts';
import type { MenuItem, Outlet } from './types.js';
import {
  outletLabel,
  parseProductPrice,
  priceInput,
  productAssigned,
  productPriceMode,
} from './product-workspace-model.js';
import { formatMoney } from './ui.js';

export interface StudioOutletDraft {
  assigned: boolean;
  priceMode: 'default' | 'custom';
  price: string;
  isAvailable: boolean;
  stockMode: 'shared' | 'outlet';
  kitchenStation: string;
  availabilityWindows: string[];
  featured: boolean;
  sortOrder: string;
}
export interface StudioDraft {
  basePrice: string;
  outlets: Record<string, StudioOutletDraft>;
}
export interface StudioChange {
  label: string;
  field: string;
  before: string;
  after: string;
}

export function studioDraft(item: MenuItem, outlets: Outlet[], baseCurrency?: string): StudioDraft {
  return {
    basePrice: priceInput(item.basePriceMinor),
    outlets: Object.fromEntries(
      outlets.map((outlet) => {
        const binding = item.outletMenuItems?.find((row) => row.outletId === outlet.id);
        return [
          outlet.id,
          {
            assigned: productAssigned(item, outlet.id),
            priceMode: binding
              ? productPriceMode(item, binding, baseCurrency)
              : item.basePriceMinor == null
                ? 'custom'
                : 'default',
            price: priceInput(binding?.priceMinor ?? item.basePriceMinor),
            isAvailable: binding?.isAvailable ?? true,
            stockMode: binding?.stockMode ?? 'shared',
            kitchenStation: binding?.kitchenStation ?? item.kitchenStation ?? 'general',
            availabilityWindows: binding?.availabilityWindows ?? ['all_day'],
            featured: binding?.featured ?? false,
            sortOrder: String(binding?.sortOrder ?? 0),
          },
        ];
      }),
    ),
  };
}

export function studioPatch(
  item: MenuItem,
  outlets: Outlet[],
  draft: StudioDraft,
  baseCurrency: string,
) {
  const baseline = studioDraft(item, outlets, baseCurrency);
  const changes: StudioChange[] = [];
  const patch: ProductWorkspaceProduct = {
    menuItemId: item.id,
    expectedRevision: item.revision ?? 0,
    outlets: [],
  };
  const defaultPrice = draft.basePrice.trim()
    ? parseProductPrice(draft.basePrice, 'Default selling price')
    : null;
  const baseChanged = defaultPrice !== (item.basePriceMinor ?? null);
  if (baseChanged) {
    if (defaultPrice == null)
      throw new Error('Enter a default price. Existing outlet prices can remain custom.');
    patch.basePriceMinor = defaultPrice;
    changes.push({
      label: 'Shared product',
      field: 'Default selling price',
      before:
        item.basePriceMinor == null ? 'Not set' : formatMoney(item.basePriceMinor, baseCurrency),
      after: formatMoney(defaultPrice, baseCurrency),
    });
  }
  const assignmentChanged = outlets.some(
    (outlet) => draft.outlets[outlet.id].assigned !== baseline.outlets[outlet.id].assigned,
  );
  if (assignmentChanged)
    patch.assignedOutletIds = outlets
      .filter((outlet) => draft.outlets[outlet.id].assigned)
      .map((outlet) => outlet.id);
  for (const outlet of outlets) {
    const row = draft.outlets[outlet.id],
      original = baseline.outlets[outlet.id];
    const binding = item.outletMenuItems?.find((entry) => entry.outletId === outlet.id);
    const label = outletLabel(outlet),
      currency = binding?.currency ?? baseCurrency;
    const creating = !binding && row.assigned;
    const updated: ProductWorkspaceOutlet = {
      outletId: outlet.id,
      expectedRevision: binding?.revision ?? null,
    };
    if (row.assigned !== original.assigned)
      changes.push({
        label,
        field: 'Outlet assignment',
        before: original.assigned ? 'Assigned' : 'Not assigned',
        after: row.assigned ? 'Assigned' : 'Not assigned (history retained)',
      });
    if (!binding && !creating) continue;
    const priceChanged =
      row.priceMode !== original.priceMode ||
      (row.priceMode === 'custom' &&
        parseProductPrice(row.price, `${label} price`) !==
          (binding?.priceMinor ?? item.basePriceMinor));
    if (creating || priceChanged) {
      if (row.priceMode === 'default') {
        if (defaultPrice == null)
          throw new Error(`${label}: set a default price or enter a custom price.`);
        if (currency !== baseCurrency)
          throw new Error(
            `${label}: its ${currency} price cannot inherit a ${baseCurrency} default.`,
          );
        updated.priceMode = 'default';
      } else {
        updated.priceMode = 'custom';
        updated.priceMinor = parseProductPrice(row.price, `${label} price`);
      }
    }
    const effectivePrice =
      row.priceMode === 'default' ? defaultPrice : parseProductPrice(row.price, `${label} price`);
    if (
      creating ||
      priceChanged ||
      (baseChanged && row.priceMode === 'default' && currency === baseCurrency)
    ) {
      changes.push({
        label,
        field: row.priceMode === 'default' ? 'Price · follows default' : 'Price · custom',
        before: binding ? formatMoney(binding.priceMinor, currency) : 'Not configured',
        after: effectivePrice == null ? 'Not set' : formatMoney(effectivePrice, currency),
      });
    }
    const fields = [
      ['isAvailable', 'Ordering availability'],
      ['stockMode', 'Stock source'],
      ['kitchenStation', 'Preparation station'],
      ['featured', 'Featured on menu'],
    ] as const;
    for (const [field, fieldLabel] of fields) {
      if (creating || row[field] !== original[field]) {
        Object.assign(updated, { [field]: row[field] });
        if (!creating || row[field] !== original[field])
          changes.push({
            label,
            field: fieldLabel,
            before: String(original[field]),
            after: String(row[field]),
          });
      }
    }
    if (
      creating ||
      JSON.stringify(row.availabilityWindows) !== JSON.stringify(original.availabilityWindows)
    ) {
      updated.availabilityWindows =
        row.availabilityWindows as ProductWorkspaceOutlet['availabilityWindows'];
      changes.push({
        label,
        field: 'Service periods',
        before: binding ? original.availabilityWindows.join(', ') : 'Not configured',
        after: row.availabilityWindows.join(', '),
      });
    }
    if (creating || Number(row.sortOrder) !== Number(original.sortOrder)) {
      if (!/^-?\d+$/.test(row.sortOrder) || Math.abs(Number(row.sortOrder)) > 100000)
        throw new Error(
          `${label}: menu position must be a whole number between −100,000 and 100,000.`,
        );
      updated.sortOrder = Number(row.sortOrder);
      if (!creating)
        changes.push({
          label,
          field: 'Menu position',
          before: original.sortOrder,
          after: row.sortOrder,
        });
    }
    if (creating || Object.keys(updated).length > 2 || baseChanged || assignmentChanged)
      patch.outlets!.push(updated);
  }
  if (baseChanged || assignmentChanged) {
    for (const binding of item.outletMenuItems ?? [])
      if (!patch.outlets!.some((row) => row.outletId === binding.outletId))
        patch.outlets!.push({ outletId: binding.outletId, expectedRevision: binding.revision });
  }
  const body = ProductWorkspaceUpdateSchema.safeParse({
    propertyId: item.propertyId,
    products: [patch],
  });
  if (!body.success) throw new Error(body.error.issues.map((issue) => issue.message).join(' '));
  return { body: body.data, changes };
}
