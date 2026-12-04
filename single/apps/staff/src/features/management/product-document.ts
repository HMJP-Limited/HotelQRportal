import { productAssigned, productLabel, outletLabel } from './product-workspace-model.js';
import type { MenuItem, Outlet, Property } from './types.js';
import { catalogueGroups, productCatalogueGroup } from './catalogue-groups.js';

import { productImageUrl } from './product-image-url.js';
export interface ProductPortrait {
  name: string;
  sku: string;
  url?: string;
  fit: 'cover' | 'contain';
}
export interface ProductDocument {
  property: string;
  logoUrl?: string;
  categories: { name: string; start: number; end: number }[];
  scope: string;
  date: string;
  count: number;
  detailed: boolean;
  portraits: ProductPortrait[];
  accent: 'red' | 'blue' | 'hotel';
  sections: { title: string; columns: string[]; widths: number[]; rows: string[][] }[];
}

export function productDocument(
  items: MenuItem[],
  property: Property,
  outlets: Outlet[],
  scope: string,
  detailed: boolean,
  outletId?: string,
): ProductDocument {
  const visibleOutlets = outlets.filter((o) => !outletId || outletId === o.id);
  const money = (minor: number | null | undefined, currency = property.baseCurrency) =>
    minor == null
      ? 'Not set'
      : new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(minor / 100);
  const label = (values?: Record<string, string> | null) =>
    values?.en || Object.values(values ?? {}).find(Boolean) || '';
  const category = (item: MenuItem) => label(item.category?.nameI18n) || 'Uncategorised';
  const byCategory = new Map<string, MenuItem[]>();
  for (const item of items) {
    const name = category(item).trim() || 'Uncategorised';
    if (!byCategory.has(name)) byCategory.set(name, []);
    byCategory.get(name)!.push(item);
  }
  const categories: ProductDocument['categories'] = [];
  const sortedItems: MenuItem[] = [];
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  for (const name of [...byCategory.keys()].sort(collator.compare)) {
    const members = byCategory.get(name)!;
    members.sort(
      (a, b) =>
        collator.compare(productLabel(a), productLabel(b)) || collator.compare(a.sku, b.sku),
    );
    categories.push({ name, start: sortedItems.length, end: sortedItems.length + members.length });
    sortedItems.push(...members);
  }
  const sections: ProductDocument['sections'] = [];
  if (!detailed) {
    sections.push({
      title: 'Product list',
      columns: ['Product / SKU', 'Category', 'Status', outletId ? 'Outlet price' : 'Base price'],
      widths: [0.4, 0.23, 0.15, 0.22],
      rows: sortedItems.map((item) => {
        const binding = item.outletMenuItems?.find((o) => o.outletId === outletId);
        return [
          productLabel(item) + '\n' + item.sku,
          category(item),
          item.isActive ? 'Published' : 'Hidden',
          outletId ? money(binding?.priceMinor, binding?.currency) : money(item.basePriceMinor),
        ];
      }),
    });
  } else {
    for (const item of sortedItems) {
      const group = productCatalogueGroup(item);
      const rows = [
        ['SKU', item.sku],
        ['Catalogue', group === 'ungrouped' ? 'Ungrouped' : catalogueGroups[group].title],
        ['Category', category(item)],
        ['Status', item.isActive ? 'Published' : 'Hidden'],
        ['Description', label(item.baseDescI18n)],
        ['Brand', item.brand],
        ['Package size', item.packageSize],
        ['Base selling price', money(item.basePriceMinor)],
        ['Cost price', money(item.costPriceMinor)],
        ['Dietary tags', item.dietaryTags?.join(', ')],
        ['Allergens', item.allergenTags?.join(', ')],
        ['Alcoholic', item.alcoholic == null ? '' : item.alcoholic ? 'Yes' : 'No'],
        ['Review', item.reviewRequired ? 'Needs review' : ''],
        ['Review note', item.reviewNote],
        ['Preparation station', item.kitchenStation],
        ['Stock tracking', item.stockTracked ? 'Tracked' : 'Off'],
      ].filter((r): r is string[] => !!r[1]);
      const assigned = visibleOutlets.filter((o) => productAssigned(item, o.id));
      const exceptions: string[][] = [];
      const notes = new Map<string, string[]>();
      for (const outlet of assigned) {
        const name = outletLabel(outlet);
        const binding = item.outletMenuItems?.find((b) => b.outletId === outlet.id);
        if (
          !binding ||
          binding.priceMinor == null ||
          binding.priceMinor !== item.basePriceMinor ||
          binding.currency !== property.baseCurrency
        ) {
          exceptions.push([
            'Outlet · ' + name,
            binding ? money(binding.priceMinor, binding.currency) : 'Price not configured',
          ]);
        }
        if (binding) {
          const note = [
            !binding.isAvailable && 'Unavailable',
            binding.featured && 'Featured',
            binding.kitchenStation !== item.kitchenStation && binding.kitchenStation,
          ]
            .filter(Boolean)
            .join(' · ');
          if (note) notes.set(note, [...(notes.get(note) ?? []), name]);
        }
      }
      if (!assigned.length) rows.push(['Assigned outlets', 'None']);
      else {
        const allOutlets = !outletId && assigned.length === outlets.length;
        if (!allOutlets) rows.push(['Assigned outlets', assigned.map(outletLabel).join(', ')]);
        if (!exceptions.length)
          rows.push([
            'Outlet pricing',
            allOutlets ? 'Same price at all outlets' : 'Base price at assigned outlets',
          ]);
        else {
          if (exceptions.length < assigned.length)
            rows.push(['Outlet pricing', 'Base price except where listed']);
          rows.push(...exceptions);
        }
        for (const [note, names] of notes) rows.push([note, names.join(', ')]);
      }
      if (item.stockTracked)
        for (const b of item.stockBalances ?? []) {
          const location = visibleOutlets.find((o) => o.id === b.locationKey);
          if (!location && b.locationKey !== 'shared') continue;
          rows.push([
            location ? 'Stock · ' + outletLabel(location) : 'Shared stock',
            b.onHand -
              b.reserved +
              ' ' +
              (item.stockUnit || 'units') +
              ' available · ' +
              b.onHand +
              ' on hand · ' +
              b.reserved +
              ' reserved',
          ]);
        }
      for (const g of item.modifierGroups ?? []) {
        rows.push([
          'Modifier · ' + label(g.nameI18n),
          [
            g.type + ' choice',
            ...g.options.map(
              (o) =>
                label(o.nameI18n) +
                ' · ' +
                money(o.priceDeltaMinor) +
                (o.isActive ? '' : ' · Hidden'),
            ),
          ].join('\n'),
        ]);
      }
      sections.push({
        title: productLabel(item),
        columns: ['Product detail', 'Saved value'],
        widths: [0.3, 0.7],
        rows,
      });
    }
  }
  const groups = new Set(items.map(productCatalogueGroup));
  return {
    categories,
    logoUrl: productImageUrl(property.branding?.logoUrl),
    portraits: sortedItems.map((item) => ({
      name: productLabel(item),
      sku: item.sku,
      url: productImageUrl(item.imageUrl || item.galleryPhotos?.[0]?.url),
      fit: item.imageFit || 'contain',
    })),
    accent:
      groups.size === 1 && groups.has('red')
        ? 'red'
        : groups.size === 1 && groups.has('blue')
          ? 'blue'
          : 'hotel',
    property: property.name,
    scope,
    date:
      new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: property.timeZone,
      }).format(new Date()) +
      ' · ' +
      property.timeZone,
    count: items.length,
    detailed,
    sections,
  };
}
