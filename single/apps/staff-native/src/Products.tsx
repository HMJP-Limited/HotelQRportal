import { appLanguage, translate } from './i18n';
import { Text } from './locale';
import React, { useState } from 'react';
import { systemPrint } from './systemPrint';
import { View, Image, ScrollView } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as Picker from 'expo-image-picker';
import { File } from 'expo-file-system';
import {
  productAssigned,
  productPriceMode,
} from '../../staff/src/features/management/product-workspace-model';
import { Action, minor } from './Action';
import { Button, Field, Tabs, name, money, s, useWork, Choice } from './ui';
import { origin } from './client';

export const tags = (text = '') =>
  Array.from(
    new Set(
      text
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  );
const stations = ['general', 'hot', 'cold', 'pastry', 'bar'];
export const productName = (item: any) =>
  item.translations?.find((r: any) => r.language === appLanguage())?.name ||
  item.baseNameI18n?.[appLanguage()] ||
  item.baseNameI18n.en;
const locations = (item: any) => item.outletMenuItems ?? [];
const binding = (item: any, id: string) => locations(item).find((b: any) => b.outletId === id);
const revisions = (item: any) =>
  locations(item).map((b: any) => ({ outletId: b.outletId, expectedRevision: b.revision }));
const toggle = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id];

export function Studio({ item }: { item: any }) {
  const { o, client } = useWork();
  const outlets = client.outlets.filter((x) => x.propertyId === o.propertyId);
  const assigned = Array.from(
    new Set<string>([
      ...(item.catalogOutletIds ?? []),
      ...locations(item).map((b: any) => b.outletId),
    ]),
  ).filter((id) => productAssigned(item, id));
  const patch = (changes: any) => ({
    propertyId: o.propertyId,
    products: [{ menuItemId: item.id, expectedRevision: item.revision, ...changes }],
  });
  return (
    <View style={s.col}>
      <Text style={s.h}>Product Studio</Text>
      <ExportList
        rows={[item]}
        byId={new Map([[item.id, binding(item, o.id)]])}
        outletName={name(o)}
        single
      />
      <Text style={s.small}>
        A default price change affects every outlet following that price. Custom prices stay
        unchanged.
      </Text>
      <Action
        title="Default selling price"
        path="/admin/product-workspace"
        method="PUT"
        fields={[
          {
            key: 'basePriceMinor',
            initial: item.basePriceMinor == null ? '' : item.basePriceMinor / 100,
          },
        ]}
        body={(v) => patch({ basePriceMinor: v.basePriceMinor, outlets: revisions(item) })}
      />
      {outlets.map((x) => {
        const b = binding(item, x.id),
          active = assigned.includes(x.id);
        return (
          <View key={x.id} style={s.card}>
            <Text verbatim style={s.text}>
              {name(x)}
            </Text>
            <Text style={s.small}>
              {active && b
                ? money(b.priceMinor, b.currency) +
                  ' · ' +
                  productPriceMode(item, b) +
                  ' · ' +
                  b.stockMode +
                  ' stock'
                : 'Unassigned'}
            </Text>
            <Action
              title={active ? 'Edit terms' : 'Assign product'}
              path="/admin/product-workspace"
              method="PUT"
              warning="Changing a stock source does not move stock. Check the destination balance."
              fields={[
                {
                  key: 'priceMode',
                  options: ['default', 'custom'],
                  initial: b ? productPriceMode(item, b) : 'default',
                },
                {
                  key: 'priceMinor',
                  optional: true,
                  label: 'Custom price only',
                  initial: b ? b.priceMinor / 100 : '',
                },
                {
                  key: 'stockMode',
                  options: ['outlet', 'shared'],
                  initial: b?.stockMode ?? 'shared',
                },
                {
                  key: 'kitchenStation',
                  options: stations,
                  initial: b?.kitchenStation ?? item.kitchenStation ?? 'general',
                },
                {
                  key: 'available',
                  options: ['yes', 'no'],
                  initial: b?.isAvailable === false ? 'no' : 'yes',
                },
                { key: 'featured', options: ['yes', 'no'], initial: b?.featured ? 'yes' : 'no' },
                { key: 'sortOrder', initial: b?.sortOrder ?? 0 },
                {
                  key: 'periods',
                  label: 'Menu periods · separate with commas',
                  initial: b?.availabilityWindows?.join(', ') ?? 'all_day',
                },
              ]}
              body={(v) => {
                if (v.priceMode === 'default' && item.basePriceMinor == null)
                  throw Error('Set a default price first');
                if (v.priceMode === 'custom' && v.priceMinor == null)
                  throw Error('Enter a custom price');
                const edit = {
                  outletId: x.id,
                  expectedRevision: b?.revision ?? null,
                  priceMode: v.priceMode,
                  ...(v.priceMode === 'custom' ? { priceMinor: v.priceMinor } : {}),
                  isAvailable: v.available === 'yes',
                  featured: v.featured === 'yes',
                  kitchenStation: v.kitchenStation,
                  stockMode: v.stockMode,
                  sortOrder: Number(v.sortOrder),
                  availabilityWindows: tags(v.periods),
                };
                return patch({
                  ...(active ? {} : { assignedOutletIds: [...assigned, x.id] }),
                  outlets: [
                    edit,
                    ...(active ? [] : revisions(item).filter((r: any) => r.outletId !== x.id)),
                  ],
                });
              }}
            />
            {active && (
              <Action
                danger
                title="Unassign"
                warning={'Remove ' + productName(item) + ' from ' + name(x) + '?'}
                method="PUT"
                path="/admin/product-workspace"
                body={patch({
                  assignedOutletIds: assigned.filter((id) => id !== x.id),
                  outlets: revisions(item),
                })}
              />
            )}
          </View>
        );
      })}
    </View>
  );
}

export function Pricing({ rows, close }: { rows: any[]; close: () => void }) {
  const { o, client } = useWork();
  const [chosen, set] = useState<string[]>([o.id]),
    [mode, change] = useState('custom'),
    [amount, enter] = useState(''),
    [selected, pick] = useState<Record<string, any>>({}),
    [limit, more] = useState(25);
  const [offset, turn] = useState(0);
  const outlets = client.outlets.filter((x) => x.propertyId === o.propertyId);
  const [cells, setCells] = useState<Record<string, string>>({});
  const [modes, override] = useState<Record<string, string>>({});
  const pricing = (item: any, id: string) => modes[item.id + ':' + id] ?? mode;
  const cell = (item: any, id: string, price: string) =>
    cells[item.id + ':' + id]?.trim() || price || amount;
  const changes = Object.values(selected);
  const base = mode === 'base';
  const page = rows.slice(offset, offset + limit);
  const describe = base
    ? changes.map(
        ({ item, price }) =>
          productName(item) +
          ' · ' +
          (item.basePriceMinor == null ? '—' : item.basePriceMinor / 100) +
          ' → ' +
          (price || amount || 'missing') +
          ' · All inheriting outlets',
      )
    : changes.flatMap(({ item, price }) =>
        outlets
          .filter((x) => chosen.includes(x.id) && productAssigned(item, x.id))
          .map((x) => {
            const b = binding(item, x.id);
            return (
              productName(item) +
              ' · ' +
              name(x) +
              ' · ' +
              money(b?.priceMinor, b?.currency) +
              ' → ' +
              (pricing(item, x.id) === 'default'
                ? 'default ' + (item.basePriceMinor == null ? 'missing' : item.basePriceMinor / 100)
                : cell(item, x.id, price) || 'missing')
            );
          }),
      );
  return (
    <View style={s.col}>
      <Button light title="Back to products" onPress={close} />
      <Text style={s.h}>Bulk pricing</Text>
      <Text style={s.small}>
        Only existing assignments change. Select outlets and products, then review the changes.
      </Text>
      {base ? (
        <Text style={s.text}>
          Changes the default for all outlets using it. Custom selling prices stay unchanged.
        </Text>
      ) : (
        <View style={s.row}>
          {outlets.map((x) => (
            <Button
              small
              key={x.id}
              title={name(x)}
              light={!chosen.includes(x.id)}
              onPress={() => set(toggle(chosen, x.id))}
            />
          ))}
        </View>
      )}
      <Tabs
        items={{ custom: 'Set price', default: 'Restore default', base: 'Default price' }}
        value={mode}
        set={(v) => {
          change(v);
          override({});
        }}
      />
      <View style={s.row}>
        <Button
          small
          light
          title={'Select page · ' + page.length}
          onPress={() => {
            const next = {
              ...selected,
              ...Object.fromEntries(
                page.map((row) => [row.id, selected[row.id] ?? { item: row, price: '' }]),
              ),
            };
            if (Object.keys(next).length > 100) throw Error('Select up to 100 products');
            pick(next);
          }}
        />
        <Button small light title={'Clear · ' + changes.length} onPress={() => pick({})} />
      </View>
      {mode !== 'default' && (
        <Field
          label="Common price"
          value={amount}
          onChangeText={enter}
          keyboardType="decimal-pad"
        />
      )}
      <Action
        title={'Review ' + describe.length + ' changes'}
        method="PUT"
        warning={describe.join('\n')}
        path="/admin/product-workspace"
        disabled={!describe.length || changes.length > 100}
        after={close}
        body={() => ({
          propertyId: o.propertyId,
          products: changes.map(({ item, price }) => {
            if (base) {
              const value = minor(price || amount);
              if (value < 1) throw Error('Enter a positive price for ' + productName(item));
              if (new Set(locations(item).map((b: any) => b.currency)).size > 1)
                throw Error('Apply one currency at a time.');
              return {
                menuItemId: item.id,
                expectedRevision: item.revision,
                basePriceMinor: value,
                outlets: revisions(item),
              };
            }
            const targets = chosen.filter((id) => productAssigned(item, id));
            if (!targets.length)
              throw Error(
                productName(item) + ' has no matching outlet. Deselect it or change outlets.',
              );
            if (
              targets.some((id) => pricing(item, id) === 'default') &&
              item.basePriceMinor == null
            )
              throw Error('Missing default for ' + productName(item));
            const currencies = new Set(targets.map((id) => binding(item, id)?.currency));
            if (currencies.size > 1) throw Error('Apply one currency at a time.');
            return {
              menuItemId: item.id,
              expectedRevision: item.revision,
              outlets: targets.map((id) => ({
                outletId: id,
                expectedRevision: binding(item, id).revision,
                priceMode: pricing(item, id),
                ...(pricing(item, id) === 'default'
                  ? {}
                  : { priceMinor: minor(cell(item, id, price)) }),
              })),
            };
          }),
        })}
      />
      {page.map((r) => (
        <View style={s.card} key={r.id}>
          <Button
            small
            light={!selected[r.id]}
            title={productName(r)}
            onPress={() => {
              const next = { ...selected };
              if (next[r.id]) delete next[r.id];
              else next[r.id] = { item: r, price: '' };
              pick(next);
            }}
          />
          {base && (
            <Text style={s.small}>
              Current default · {r.basePriceMinor == null ? '—' : r.basePriceMinor / 100}
            </Text>
          )}
          {!base && selected[r.id] && (
            <ScrollView horizontal contentContainerStyle={{ gap: 12 }}>
              {outlets
                .filter((x) => chosen.includes(x.id) && productAssigned(r, x.id))
                .map((x) => {
                  const key = r.id + ':' + x.id,
                    b = binding(r, x.id);
                  return (
                    <View key={key} style={[s.col, { width: 268 }]}>
                      <Text style={s.small}>{name(x)}</Text>
                      <Tabs
                        items={{ custom: 'Set price', default: 'Restore default' }}
                        value={pricing(r, x.id)}
                        set={(v) => override({ ...modes, [key]: v })}
                      />
                      {pricing(r, x.id) === 'custom' && (
                        <Field
                          label={name(x) + ' · ' + money(b.priceMinor, b.currency)}
                          keyboardType="decimal-pad"
                          value={cells[key] ?? ''}
                          placeholder={selected[r.id].price || amount || 'Enter price'}
                          onChangeText={(v) => setCells({ ...cells, [key]: v })}
                        />
                      )}
                    </View>
                  );
                })}
            </ScrollView>
          )}
          {mode !== 'default' && selected[r.id] && (
            <Field
              label="Override common price"
              keyboardType="decimal-pad"
              value={selected[r.id].price}
              onChangeText={(price) => pick({ ...selected, [r.id]: { ...selected[r.id], price } })}
            />
          )}
        </View>
      ))}
      <View style={s.row}>
        <Button
          small
          light
          title="Previous"
          disabled={!offset}
          onPress={() => turn(Math.max(0, offset - limit))}
        />
        <Button
          small
          light
          title="Next"
          disabled={offset + limit >= rows.length}
          onPress={() => turn(offset + limit)}
        />
        <Button
          small
          light
          title={limit === 25 ? '100 per page' : '25 per page'}
          onPress={() => {
            more(limit === 25 ? 100 : 25);
            turn(0);
          }}
        />
      </View>
    </View>
  );
}

export function Inventory({ item, balances }: { item: any; balances: any[] }) {
  const { client, o } = useWork();
  const choices = [
    { id: 'shared', name: 'Shared stock' },
    ...client.outlets.filter(
      (x) => x.propertyId === o.propertyId && binding(item, x.id)?.stockMode === 'outlet',
    ),
  ];
  return (
    <>
      <Text style={s.h}>Store operations</Text>
      {choices.map((x) => {
        const b = balances.find((v) => v.locationKey === x.id);
        return (
          <Text key={x.id} style={s.small}>
            {name(x)} · {b?.onHand ?? 0} on hand · {b?.reserved ?? 0} reserved
          </Text>
        );
      })}
      {['receive', 'transfer', 'count', 'waste'].map((kind) => (
        <Action
          key={kind}
          title={
            kind === 'count'
              ? 'Physical count'
              : kind === 'receive'
                ? 'Receive packs'
                : kind === 'transfer'
                  ? 'Transfer'
                  : 'Record waste'
          }
          path={'/admin/menu-items/' + item.id + '/store-operations'}
          fields={[
            { key: 'source', items: choices },
            ...(kind === 'transfer' ? [{ key: 'destination', items: choices }] : []),
            'quantity',
            { key: 'unitsPerPack', initial: 1 },
            'reason',
          ]}
          body={(v) => {
            const quantity = Number(v.quantity),
              unitsPerPack = Number(v.unitsPerPack);
            if (
              !Number.isSafeInteger(quantity) ||
              quantity < (kind === 'count' ? 0 : 1) ||
              !Number.isSafeInteger(unitsPerPack) ||
              unitsPerPack < 1 ||
              v.destination === v.source
            )
              throw Error('Check quantities and locations');
            return {
              ...v,
              kind,
              quantity,
              unitsPerPack,
              revision: balances.find((b) => b.locationKey === v.source)?.revision ?? 0,
            };
          }}
        />
      ))}
    </>
  );
}
export function Gallery({ item }: { item: any }) {
  const { client, refresh, online } = useWork();
  const path = '/admin/menu-items/' + item.id;
  const photos = [
    ...(item.imageUrl ? [{ url: item.imageUrl, alt: item.imageAlt ?? '' }] : []),
    ...(item.galleryPhotos ?? []).map(({ url, alt }: any) => ({ url, alt: alt ?? '' })),
  ];
  const [lang, change] = useState('fr');
  const tr = item.translations?.find((r: any) => r.language === lang);
  async function upload(replaceUrl?: string) {
    const result = await Picker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      quality: 0.45,
      base64: true,
    });
    if (result.canceled) return;
    const data = result.assets[0]?.base64;
    if (!data || data.length > 950000) throw Error('Crop more closely or choose a smaller photo.');
    await client.api(path + '/image', {
      data,
      expectedRevision: item.revision,
      ...(replaceUrl ? { replaceUrl } : { append: true }),
    });
    refresh();
  }
  return (
    <>
      <Text style={s.h}>Photos · {photos.length}/5</Text>
      {photos.map((p, i) => (
        <View key={p.url} style={s.col}>
          <Image
            source={{ uri: p.url.startsWith('/') ? origin + p.url : p.url }}
            style={{ width: '100%', height: 160 }}
            resizeMode="contain"
          />
          <View style={s.row}>
            <Button light small title="Replace" disabled={!online} onPress={() => upload(p.url)} />
            {[
              'Remove',
              ...(i ? ['Move earlier'] : []),
              ...(i < photos.length - 1 ? ['Move later'] : []),
            ].map((title) => {
              const next = photos.filter((_, idx) => idx !== i);
              if (title !== 'Remove') next.splice(i + (title === 'Move earlier' ? -1 : 1), 0, p);
              return (
                <Action
                  key={title}
                  title={title}
                  danger={title === 'Remove'}
                  method="PUT"
                  path={path + '/gallery'}
                  body={{
                    photos: next,
                    expectedRevision: item.revision,
                    imageFit: item.imageFit ?? null,
                  }}
                />
              );
            })}
          </View>
        </View>
      ))}
      {photos.length < 5 && (
        <Button light disabled={!online} title="Add photo" onPress={() => upload()} />
      )}
      <Choice
        label="Translation"
        value={lang}
        set={change}
        items={[
          'en',
          'en-NG',
          'pcm',
          'yo',
          'ha',
          'ig',
          'fr',
          'de',
          'es',
          'pt-BR',
          'zh-CN',
          'ja',
          'ar',
        ].map((id) => ({ id, name: id }))}
      />
      <Action
        key={lang}
        title="Save translation"
        path={path + '/translations'}
        fields={[
          { key: 'name', initial: tr?.name },
          ...['description', 'allergenDisclosure'].map((key) => ({
            key,
            optional: true,
            initial: tr?.[key],
            multi: true,
          })),
          { key: 'status', options: ['pending', 'approved'], initial: tr?.status ?? 'pending' },
        ]}
        body={{ language: lang }}
      />
    </>
  );
}

export function ExportList({
  single = false,
  rows,
  byId,
  outletName,
}: {
  outletName: string;
  single?: boolean;
  rows: any[];
  byId: Map<string, any>;
}) {
  const { o, client } = useWork();
  const escape = (s: string) =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const create = async (detailed: boolean, print = false) => {
    const hotel = await client.api('/staff/hotel-information/' + o.propertyId).catch(() => null);
    const image = (url?: string) =>
      url && /^\/[a-zA-Z0-9][a-zA-Z0-9_./-]*$/.test(url) && !url.includes('..') ? origin + url : '';
    const logo = image(hotel?.logoUrl);
    const html =
      '<html dir="' +
      (appLanguage() === 'ar' ? 'rtl' : 'ltr') +
      '"><style>body{font:14px sans-serif;color:#193e35}h1{border-bottom:3px solid #c09e5d;padding-bottom:12px}th{background:#193e35;color:white}td,th{padding:9px}td{border-bottom:1px solid #ddd}tr:nth-child(even){background:#f4f6f3}</style><body>' +
      (logo ? '<img style="max-width:180px;max-height:62px" src="' + logo + '">' : '') +
      '<h1>' +
      escape(hotel?.displayName ?? name(o)) +
      '</h1>' +
      escape([hotel?.address, hotel?.phone].filter(Boolean).join(' · ')) +
      '<h2>' +
      escape(outletName) +
      '</h2><table style="width:100%;text-align:start"><thead><tr><th>' +
      translate('Product') +
      '</th><th>' +
      translate('Price') +
      '</th><th>' +
      translate('Status') +
      '</th></tr></thead><tbody>' +
      rows
        .map((r) => {
          const b = byId.get(r.id);
          const notes = [
            r.baseDescI18n?.[appLanguage()] ?? r.baseDescI18n?.en,
            r.category?.nameI18n?.[appLanguage()] ?? r.category?.nameI18n?.en,
            b?.kitchenStation,
            b?.stockMode,
            ...client.outlets
              .filter((x) => x.propertyId === o.propertyId && productAssigned(r, x.id))
              .map((x) => {
                const link = binding(r, x.id);
                return link
                  ? [
                      name(x),
                      money(link.priceMinor, link.currency),
                      productPriceMode(r, link),
                      link.stockMode + ' stock',
                    ].join(' · ')
                  : '';
              }),
            r.basePriceMinor != null && b?.currency
              ? 'Base · ' + money(r.basePriceMinor, b.currency)
              : '',
            ...(r.allergenTags ?? []),
            ...(r.dietaryTags ?? []),
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            '<tr style="break-inside:avoid"><td>' +
            (detailed && image(r.imageUrl)
              ? '<img width="148" height="148" style="object-fit:contain" src="' +
                image(r.imageUrl) +
                '"><br>'
              : '') +
            escape(productName(r)) +
            '<br>' +
            escape(r.sku) +
            (detailed ? '<br>' + escape(notes) : '') +
            '</td><td>' +
            (b ? escape(money(b.priceMinor, b.currency)) : translate('Unassigned')) +
            '</td><td>' +
            translate(r.isActive && b?.isAvailable ? 'Available' : 'Hidden') +
            '</td></tr>'
          );
        })
        .join('') +
      '</tbody></table></body></html>';
    const pdf = await Print.printToFileAsync({ html });
    try {
      if (print) await systemPrint(pdf.uri);
      else await Sharing.shareAsync(pdf.uri, { mimeType: 'application/pdf' });
    } finally {
      new File(pdf.uri).delete();
    }
  };
  return (
    <View style={s.row}>
      {single ? (
        <>
          <Button small light title="Product PDF" onPress={() => create(true)} />
          <Button small title="Print product card" onPress={() => create(true, true)} />
        </>
      ) : (
        [false, true].map((v) => (
          <Button
            light
            small
            key={String(v)}
            title={v ? 'Detailed PDF' : 'List PDF'}
            disabled={!rows.length}
            onPress={() => create(v)}
          />
        ))
      )}
    </View>
  );
}
