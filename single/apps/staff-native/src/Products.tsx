import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import { Paths } from 'expo-file-system';
import { appLanguage, translate } from './i18n';
import { Text } from './locale';
import React, { useState } from 'react';
import { systemPrint } from './systemPrint';
import { productDocument } from '../../staff/src/features/management/product-document';
import { productPrintCss } from '../../staff/src/features/management/product-print-style';
import { Alert } from './locale';
import { View, Image, ScrollView, NativeModules, Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as Picker from 'expo-image-picker';
import { File } from 'expo-file-system';
import {
  productAssigned,
  productPriceMode,
} from '../../staff/src/features/management/product-workspace-model';
import { Action, minor } from './Action';
import { Button, Field, Tabs, name, money, s, useWork, Choice, useFeed } from './ui';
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
                  label: 'Menu periods',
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
          hint={
            kind === 'count'
              ? (v) => {
                  const b = balances.find((x) => x.locationKey === v.source);
                  if (!v.source || !v.quantity?.trim() || !/^\d+$/.test(v.quantity.trim()))
                    return 'Enter the physical count in individual units.';
                  const delta = Number(v.quantity) - (b?.onHand ?? 0);
                  return (
                    'On hand · ' +
                    (b?.onHand ?? 0) +
                    ' · Variance ' +
                    (delta > 0 ? '+' : '') +
                    delta +
                    (Number(v.quantity) < (b?.reserved ?? 0) ? ' · Below reserved stock' : '')
                  );
                }
              : undefined
          }
          path={'/admin/menu-items/' + item.id + '/store-operations'}
          fields={[
            { key: 'source', items: choices },
            ...(kind === 'transfer' ? [{ key: 'destination', items: choices }] : []),
            'quantity',
            ...(kind === 'receive' ? [{ key: 'unitsPerPack', initial: 1 }] : []),
            'reason',
          ]}
          body={(v) => {
            const quantity = Number(v.quantity),
              unitsPerPack = kind === 'receive' ? Number(v.unitsPerPack) : 1;
            if (
              !v.quantity?.trim() ||
              !v.source ||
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
            resizeMode={item.imageFit ?? 'contain'}
            accessibilityLabel={p.alt}
          />
          <Text style={s.small}>{p.alt || 'No image description'}</Text>
          <Action
            title="Edit photo details"
            path={path + '/gallery'}
            method="PUT"
            fields={[
              { key: 'alt', label: 'Image description', initial: p.alt, optional: true },
              {
                key: 'fit',
                label: 'Fit for all photos',
                options: ['default', 'contain', 'cover'],
                initial: item.imageFit ?? 'default',
              },
            ]}
            body={({ alt, fit }) => {
              if (alt?.length > 200) throw Error('Use up to 200 characters.');
              return {
                expectedRevision: item.revision,
                imageFit: fit === 'default' ? null : fit,
                photos: photos.map((v, index) =>
                  index === i ? { ...v, alt: alt?.trim() || '' } : v,
                ),
              };
            }}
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
  outletId,
}: {
  outletName: string;
  outletId?: string;
  single?: boolean;
  rows: any[];
  byId: Map<string, any>;
}) {
  const { o, client, access } = useWork();
  const [view, setView] = useState('outlet');
  const all = access.propertyWide && !client.profile?.outletId && view === 'all';
  const [progress, setProgress] = useState('');
  const lock = React.useRef(false);
  const create = async (detailed: boolean, action: 'print' | 'save' | 'share') => {
    if (lock.current) return;
    lock.current = true;
    try {
      setProgress('Preparing PDF');
      const target = outletId ?? o.id;
      const outlet = client.outlets.find((x) => x.propertyId === o.propertyId && x.id === target);
      if (!outlet || rows.some((r) => r.propertyId && r.propertyId !== o.propertyId))
        throw Error('Review the original outlet.');
      const hotel = await client.api('/staff/hotel-information/' + o.propertyId).catch(() => null);
      const available = client.outlets.filter((x) => x.propertyId === o.propertyId);
      const ids = new Set(available.map((x) => x.id));
      const items = rows.map((r) => {
        if (all)
          return { ...r, outletMenuItems: locations(r).filter((b: any) => ids.has(b.outletId)) };
        const b = byId.get(r.id);
        if (b?.outletId && b.outletId !== target) throw Error('Refresh outlet prices.');
        return { ...r, outletMenuItems: b ? [{ ...b, outletId: target }] : [] };
      });
      const report = productDocument(
        items,
        {
          name: hotel?.displayName ?? name(o),
          timeZone: client.hotelZone(o) || hotel?.timeZone || 'UTC',
          baseCurrency:
            hotel?.baseCurrency ||
            items.find((r) => r.outletMenuItems.length)?.outletMenuItems[0].currency ||
            'NGN',
          branding: { logoUrl: hotel?.logoUrl },
        } as any,
        (all ? available : [outlet]) as any,
        all ? 'All assigned outlets' : outletName,
        detailed,
        all ? undefined : target,
      );
      const sources = Array.from(
        new Set(
          [report.logoUrl, ...report.portraits.map((p) => p.url)].filter((v): v is string => !!v),
        ),
      );
      const valid = new Map<string, string>();
      let next = 0,
        done = 0;
      // Only load hotel-managed assets. Bound the number of simultaneous decodes on tills.
      await Promise.all(
        Array.from({ length: 4 }, async () => {
          while (next < sources.length) {
            const path = sources[next++]!;
            if (
              /^\/api\/v1\/(catalog\/images|brand-assets)\/[a-zA-Z0-9_./-]+$/.test(path) &&
              !path.includes('..')
            ) {
              const url = origin + path;
              await new Promise<void>((resolve) => {
                const timer = setTimeout(resolve, 5000);
                Image.getSize(
                  url,
                  () => {
                    clearTimeout(timer);
                    valid.set(path, url);
                    resolve();
                  },
                  () => {
                    clearTimeout(timer);
                    resolve();
                  },
                );
              });
            }
            setProgress(++done + ' / ' + sources.length);
          }
        }),
      );
      if (
        valid.size < sources.length &&
        !(await new Promise<boolean>((resolve) =>
          Alert.alert(
            'Some images are unavailable',
            'Continue with placeholders?',
            [
              { text: 'Cancel', onPress: () => resolve(false) },
              { text: 'Continue', onPress: () => resolve(true) },
            ],
            { cancelable: false },
          ),
        ))
      )
        return;
      const esc = (text: string) =>
        String(text ?? '')
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;')
          .replaceAll('"', '&quot;');
      const image = (path?: string, fit = 'contain') =>
        path && valid.has(path)
          ? '<img style="object-fit:' +
            (fit === 'cover' ? 'cover' : 'contain') +
            '" src="' +
            esc(valid.get(path)!) +
            '">'
          : '<span class="no-photo">' + esc(translate('No photo')) + '</span>';
      const html =
        '<!doctype html><html dir="' +
        (appLanguage() === 'ar' ? 'rtl' : 'ltr') +
        '"><head><meta charset="utf-8"><style>' +
        productPrintCss +
        '</style></head><body class="' +
        report.accent +
        '" style="--accent:' +
        { red: '#6e1d2b', blue: '#193e66', hotel: '#153a30' }[report.accent] +
        '"><header>' +
        (report.logoUrl && valid.has(report.logoUrl) ? image(report.logoUrl) : '') +
        '<h1>' +
        esc(report.property) +
        '</h1><p>' +
        esc(report.scope) +
        ' · ' +
        report.count +
        ' ' +
        esc(translate(report.count === 1 ? 'product' : 'products')) +
        '</p><p>' +
        report.dates.map(([label, value]) => esc(label) + ' · ' + esc(value)).join('<br>') +
        '</p></header>' +
        report.categories
          .map(
            (group) =>
              '<h2>' +
              esc(group.name) +
              '</h2><div class="' +
              (detailed ? 'details' : 'cards') +
              '">' +
              report.portraits
                .slice(group.start, group.end)
                .map((item, i) => {
                  const n = group.start + i,
                    photo = image(item.url, item.fit);
                  if (detailed) {
                    const section = report.sections[n]!;
                    return (
                      '<section><div class="detail-title">' +
                      photo +
                      '<h2>' +
                      esc(section.title) +
                      '</h2></div><table><colgroup>' +
                      section.widths.map((w) => '<col style="width:' + w * 100 + '%">').join('') +
                      '</colgroup><thead><tr>' +
                      section.columns.map((v) => '<th>' + esc(translate(v)) + '</th>').join('') +
                      '</tr></thead><tbody>' +
                      section.rows
                        .map(
                          (row) =>
                            '<tr>' +
                            row
                              .map((v, k) => '<td>' + esc(k === 0 ? translate(v) : v) + '</td>')
                              .join('') +
                            '</tr>',
                        )
                        .join('') +
                      '</tbody></table></section>'
                    );
                  }
                  const row = report.sections[0]!.rows[n]!;
                  return (
                    '<article>' +
                    photo +
                    '<div><small>' +
                    esc(item.sku) +
                    '</small><strong>' +
                    esc(item.name) +
                    '</strong><span>' +
                    esc(row[1]!) +
                    '</span></div><footer><span>' +
                    esc(translate(row[2]!)) +
                    '</span><strong>' +
                    esc(row[3]!) +
                    '</strong></footer></article>'
                  );
                })
                .join('') +
              '</div>',
          )
          .join('') +
        '</body></html>';
      const pdf = await Print.printToFileAsync({ html, width: 595, height: 842 });
      try {
        if (action === 'print') await systemPrint(pdf.uri);
        else if (action === 'save')
          Alert.alert('Saved to Downloads', await NativeModules.HotelPrinter.savePdf(pdf.uri));
        else await Sharing.shareAsync(pdf.uri, { mimeType: 'application/pdf' });
      } finally {
        new File(pdf.uri).delete();
      }
    } finally {
      lock.current = false;
      setProgress('');
    }
  };
  return (
    <View>
      {access.propertyWide && !client.profile?.outletId && (
        <>
          <Text style={s.cap}>PDF pricing</Text>
          <Tabs
            value={view}
            set={setView}
            items={{ outlet: outletName, all: 'All assigned outlets' }}
          />
          {all && (
            <Text style={s.small}>
              Lists use base prices. Detailed cards include outlet prices and costs.
            </Text>
          )}
        </>
      )}
      {!!progress && <Text style={s.small}>{progress}</Text>}
      {(single ? [true] : [false, true]).map((v) => (
        <View key={String(v)} style={s.row}>
          <Button
            small
            light
            disabled={!!progress || !rows.length}
            title={single ? 'Product PDF' : v ? 'Detailed PDF' : 'List PDF'}
            onPress={() => create(v, 'share')}
          />
          <Button
            small
            disabled={!!progress || !rows.length}
            title={single ? 'Print product card' : v ? 'Print details' : 'Print list'}
            onPress={() => create(v, 'print')}
          />
          {Platform.OS === 'android' && Number(Platform.Version) >= 29 && (
            <Button
              small
              light
              disabled={!!progress || !rows.length}
              title={v ? 'Save details' : 'Save list'}
              onPress={() => create(v, 'save')}
            />
          )}
        </View>
      ))}
    </View>
  );
}

import { overlappingCounts } from './pilot23';
import { mergeCounts } from './pilot22';
type CountLine = {
  id: string;
  source: string;
  revision: number;
  expected: number;
  quantity: number;
  at: number;
};
export function Stocktake({ products }: { products: any[] }) {
  const { client, o, online } = useWork();
  const [open, toggle] = useState(false),
    [code, find] = useState(''),
    [qty, enter] = useState('');
  const [permission, request] = useCameraPermissions();
  const [camera, scan] = useState(false);
  const last = React.useRef('');
  const key = 'stocktake-v1';
  const [sheet, update] = useState<CountLine[]>(() => client.read(o, key) ?? []);
  const matches = products.filter(
    (p) => code.trim() && p.sku?.toLowerCase() === code.trim().toLowerCase(),
  );
  const item = matches.length === 1 && matches[0].stockTracked ? matches[0] : undefined;
  const source = item && binding(item, o.id)?.stockMode === 'outlet' ? o.id : 'shared';
  const balances = useFeed(open && item && online ? '/admin/menu-items/' + item.id + '/stock' : '');
  const b = balances.data?.find((x: any) => x.locationKey === source);
  const save = (rows: CountLine[]) => {
    client.save(o, key, rows);
    update(rows);
  };
  if (!open)
    return <Button light title={'Stocktake · ' + sheet.length} onPress={() => toggle(true)} />;
  return (
    <View style={s.card}>
      <Text style={s.h}>Physical counts · {name(o)}</Text>
      <Text style={s.small}>
        Enter an exact tracked SKU. Add counts, then share a worksheet for approval or post
        individual corrections. A changed balance requires a recount.
      </Text>
      <Button
        light
        title={camera ? 'Stop scanning' : 'Scan stock continuously'}
        onPress={async () => {
          if (camera) {
            scan(false);
            return;
          }
          if (!permission?.granted && !(await request()).granted)
            throw Error('Allow camera access to scan products.');
          last.current = '';
          scan(true);
        }}
      />
      {camera && (
        <CameraView
          style={{ height: 210 }}
          barcodeScannerSettings={{
            barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'],
          }}
          onBarcodeScanned={({ data }) => {
            if (code || !data || data === last.current || data.length > 100) return;
            last.current = data;
            find(data);
            enter('');
          }}
        />
      )}
      {camera && (
        <Button
          light
          small
          title="Scan another code"
          onPress={() => {
            last.current = '';
            find('');
            enter('');
          }}
        />
      )}
      <Field
        label="SKU"
        value={code}
        onChangeText={(v) => {
          find(v);
          enter('');
        }}
        maxLength={100}
      />
      {code.trim() && !item && <Text style={s.small}>No unique tracked product</Text>}
      {item && (
        <>
          <Text style={s.text}>
            {productName(item)} · {source === 'shared' ? 'Shared stock' : name(o)}
          </Text>
          {balances.status}
          {Array.isArray(balances.data) && (
            <>
              <Text style={s.small}>
                On hand · {b?.onHand ?? 0} · Reserved · {b?.reserved ?? 0}
              </Text>
              <Field
                label="Individual units counted"
                keyboardType="number-pad"
                value={qty}
                onChangeText={enter}
                maxLength={8}
              />
              <Button
                title={
                  sheet.some((x) => x.id === item.id) ? 'Replace draft count' : 'Add to worksheet'
                }
                disabled={!online || !/^\d{1,8}$/.test(qty) || +qty < (b?.reserved ?? 0)}
                onPress={() => {
                  save([
                    ...sheet.filter((x) => x.id !== item.id),
                    {
                      id: item.id,
                      quantity: +qty,
                      source,
                      revision: b?.revision ?? 0,
                      expected: b?.onHand ?? 0,
                      at: Date.now(),
                    },
                  ]);
                  find('');
                  enter('');
                }}
              />
            </>
          )}
        </>
      )}
      <Text style={s.h}>
        {sheet.length} counts · {sheet.filter((x) => x.quantity !== x.expected).length} variances
      </Text>
      {!!sheet.length && (
        <Text style={s.small}>
          Short · {sheet.reduce((n, r) => n + Math.max(0, r.expected - r.quantity), 0)} · Over ·{' '}
          {sheet.reduce((n, r) => n + Math.max(0, r.quantity - r.expected), 0)}
        </Text>
      )}
      {sheet.map((row) => {
        const p = products.find((x) => x.id === row.id);
        const valid =
          p?.stockTracked &&
          row.source === (binding(p, o.id)?.stockMode === 'outlet' ? o.id : 'shared');
        const remove = () => save(sheet.filter((x) => x.id !== row.id));
        return (
          <View key={row.id} style={s.card}>
            <Text style={s.text}>
              {p ? productName(p) : 'Unavailable'} ·{' '}
              {row.source === 'shared' ? 'Shared stock' : name(o)}
            </Text>
            <Text style={s.small}>
              {new Date(row.at).toLocaleString()} · Count {row.quantity} · Variance{' '}
              {row.quantity - row.expected}
            </Text>
            {valid && (
              <Action
                title="Post count"
                disabled={!online}
                path={'/admin/menu-items/' + row.id + '/store-operations'}
                fields={['reason']}
                body={({ reason }) => ({
                  kind: 'count',
                  source: row.source,
                  revision: row.revision,
                  quantity: row.quantity,
                  unitsPerPack: 1,
                  reason,
                })}
                after={remove}
              />
            )}
            {p && (
              <Button
                small
                light
                title="Recount"
                onPress={() => {
                  find(p.sku);
                  enter('');
                }}
              />
            )}
            <Button small light title="Discard draft" onPress={remove} />
          </View>
        );
      })}
      <SharedCounts sheet={sheet} save={save} products={products} />
      <Button light title="Close worksheet" onPress={() => toggle(false)} />
    </View>
  );
}
function SharedCounts({
  sheet,
  save,
  products,
}: {
  sheet: CountLine[];
  save: (lines: CountLine[]) => void;
  products: any[];
}) {
  const { client, o, online, refresh } = useWork();
  const path = '/staff/mobile/station/' + o.id;
  const { data, status } = useFeed(online ? path : '', 30000);
  const [note, write] = useState(''),
    [active, pick] = useState<any>(),
    [confirm, ask] = useState(false);
  const rows: any[] = (data?.rows ?? []).filter((r: any) => r.after.type === 'stocktake');
  const latest = rows.filter((r, i) => rows.findIndex((x) => x.targetId === r.targetId) === i);
  const stale = active && latest.find((r) => r.targetId === active.targetId)?.id !== active.id;
  const changed = active && JSON.stringify(sheet) !== JSON.stringify(active.after.rows);
  const locked = ['posted', 'discarded'].includes(active?.after.status);
  const send = async (state: string) => {
    const result = await client.api(path, {
      type: 'stocktake',
      id: active?.targetId ?? Crypto.randomUUID(),
      previous: active?.id ?? null,
      rows: sheet,
      status: state,
      note,
    });
    write('');
    ask(false);
    refresh();
    if (state === 'posted' || state === 'discarded') {
      save([]);
      pick(undefined);
    } else pick(result);
  };
  const disabled =
    !online ||
    !data?.stock ||
    stale ||
    !sheet.length ||
    sheet.length > 500 ||
    note.trim().length < 3 ||
    locked;
  const restore = (r: any) => {
    const load = () => {
      pick(r);
      ask(false);
      save(r.after.rows);
    };
    if (!sheet.length) return load();
    Alert.alert('Replace local worksheet?', 'Save any unsent counts first.', [
      { text: 'Cancel' },
      { text: 'Restore', onPress: load },
    ]);
  };
  return (
    <View style={s.card}>
      <Text style={s.h}>Shared stocktakes</Text>
      <Text style={s.small}>
        Share up to 500 counts. A different administrator must approve the batch. Posting checks
        every balance together.
      </Text>
      {status}
      {!!sheet.length &&
        latest
          .filter((r) => r.after.status === 'draft' && r.targetId !== active?.targetId)
          .map((r) => (
            <Button
              light
              small
              key={'merge' + r.id}
              title={
                'Merge draft · ' +
                r.operator +
                ' · ' +
                r.after.rows.length +
                ' · ' +
                r.targetId.slice(-6)
              }
              onPress={() => {
                const incoming = r.after.rows as CountLine[];
                const conflicts = overlappingCounts(sheet, incoming);
                if (conflicts.length) {
                  Alert.alert(
                    'Conflicting counts. Recount the overlapping products before merging.',
                    conflicts
                      .slice(0, 10)
                      .map(([local, remote]) => {
                        const p = products.find((x) => x.id === local.id);
                        return (
                          (p ? productName(p) : local.id) +
                          ' · ' +
                          local.quantity +
                          ' / ' +
                          remote.quantity +
                          ' · v' +
                          local.revision +
                          ' / v' +
                          remote.revision
                        );
                      })
                      .join('\n') + (conflicts.length > 10 ? '\n+' + (conflicts.length - 10) : ''),
                  );
                  return;
                }
                const merged = mergeCounts(sheet, incoming, o.id);
                Alert.alert(
                  'Merge counts?',
                  merged.length +
                    ' products. Matching counts appear once. Review before submitting.',
                  [
                    { text: 'Cancel' },
                    {
                      text: 'Merge',
                      onPress: () => {
                        ask(false);
                        save(merged);
                      },
                    },
                  ],
                );
              }}
            />
          ))}
      {latest.map((r) => (
        <Button
          small
          key={r.id}
          light={r.id !== active?.id}
          title={
            r.after.status +
            ' · ' +
            r.operator +
            ' · ' +
            new Date(r.createdAt).toLocaleString() +
            ' · ' +
            r.after.rows.length
          }
          onPress={() => restore(r)}
        />
      ))}
      {active && (
        <>
          <Text verbatim style={s.text}>
            {active.after.note}
          </Text>
          <Button light small title="Start new worksheet" onPress={() => restoreNew()} />
        </>
      )}
      {stale && <Text style={s.text}>Updated by another station. Refresh and review.</Text>}
      <Field label="Stocktake note" maxLength={280} value={note} onChangeText={write} />
      <View style={s.row}>
        <Button
          small
          light
          title="Save shared draft"
          disabled={disabled}
          onPress={() => send('draft')}
        />
        <Button
          small
          title="Submit for approval"
          disabled={disabled}
          onPress={() => send('review')}
        />
        {active?.after.status === 'review' && active.actorId !== client.user.id && (
          <Button
            small
            title={confirm ? 'Confirm batch posting' : 'Approve batch'}
            disabled={disabled || changed}
            onPress={() => (confirm ? send('posted') : ask(true))}
          />
        )}
        <Button
          small
          light
          title="Export counts"
          disabled={!sheet.length}
          onPress={async () => {
            const file = new File(Paths.cache, 'Counts-' + Date.now() + '.csv');
            const text = [
              'SKU,Expected,Counted,Variance,Location',
              ...sheet.map((r) => {
                const sku = String(products.find((p) => p.id === r.id)?.sku ?? r.id).replaceAll(
                  '"',
                  '""',
                );
                return [
                  '"\'' + sku + '"',
                  r.expected,
                  r.quantity,
                  r.quantity - r.expected,
                  r.source,
                ].join(',');
              }),
            ].join('\r\n');
            try {
              file.create();
              file.write(text);
              await Sharing.shareAsync(file.uri);
            } finally {
              if (file.exists) file.delete();
            }
          }}
        />
      </View>
    </View>
  );
  function restoreNew() {
    Alert.alert('Clear local worksheet?', 'Shared records will remain available.', [
      { text: 'Cancel' },
      {
        text: 'Clear',
        onPress: () => {
          pick(undefined);
          ask(false);
          save([]);
        },
      },
    ]);
  }
}
