import React, { useState } from 'react';
import { View, Text, Image } from 'react-native';
import { productCatalogueGroup } from '../../staff/src/features/management/catalogue-groups';
import * as Picker from 'expo-image-picker';
import { origin } from './client';
import { Action, Details, minor } from './Action';
import { s, Button, Choice, Field, Tabs, useFeed, useWork, name, money } from './ui';
import { Manager, Finance, Reports } from './BackOffice';

export function Security() {
  const { client } = useWork();
  const [tab, set] = useState('sessions');
  const { data, status } = useFeed('/auth/' + tab);
  return (
    <>
      <Action
        title="Change password"
        path="/auth/password/change"
        fields={['currentPassword', 'newPassword']}
        after={() => client.close()}
      />
      <Tabs
        value={tab}
        set={set}
        items={{ sessions: 'Sessions', badges: 'Badges', passkeys: 'Passkeys' }}
      />
      {status}
      {data?.map((row: any, i: number) => (
        <View key={row.id ?? i} style={s.card}>
          <Details data={row} />
          {tab === 'badges' && !row.revokedAt && (
            <Action
              path={'/auth/badges/' + row.id + '/pin'}
              title="Change PIN"
              fields={['currentPin', 'newPin']}
            />
          )}
          {tab === 'passkeys' && (
            <Action
              path={'/auth/passkeys/' + row.id}
              method="DELETE"
              title="Remove passkey"
              danger
            />
          )}
        </View>
      ))}
      <Action
        path="/auth/sessions"
        method="DELETE"
        title="Sign out everywhere"
        danger
        after={() => client.close()}
      />
    </>
  );
}
function Cards({ guest }: { guest: boolean }) {
  const { o, client } = useWork();
  const [type, set] = useState('outlet'),
    [id, pick] = useState(''),
    [paper, size] = useState('a5'),
    [batch, save] = useState<any>(),
    [page, change] = useState('1');
  const base = '/admin/properties/' + o.propertyId + '/guest-information';
  const { data, status } = useFeed(
    guest
      ? base
      : type === 'room'
        ? '/admin/rooms?propertyId=' + o.propertyId
        : type === 'table'
          ? '/admin/tables?outletId=' + o.id
          : '',
  );
  const targets = id === '*' ? data?.map((r: any) => r.id) : [id];
  const root = '/admin/qr/';
  return (
    <View style={s.card}>
      {status}
      <Tabs items={{ a4: 'A4', a5: 'A5' }} value={paper} set={size} />
      {guest ? (
        <Field label="Page" value={page} keyboardType="number-pad" onChangeText={change} />
      ) : (
        <>
          <Tabs
            value={type}
            set={(v) => {
              pick('');
              set(v);
              save(null);
            }}
            items={{ outlet: 'Outlet', room: 'Rooms', table: 'Tables' }}
          />
          {type !== 'outlet' && (
            <Choice
              label="Destination"
              value={id}
              set={(v) => {
                pick(v);
                save(null);
              }}
              items={[{ id: '*', name: 'All destinations' }, ...(data || [])]}
            />
          )}
          <Action
            title="Generate QR cards"
            warning={
              'Generate cards for ' +
              (type === 'outlet' ? 'outlet' : targets?.length + ' destinations')
            }
            path={root + 'generate'}
            disabled={type !== 'outlet' && !id}
            fields={[
              {
                key: 'placement',
                options:
                  type === 'room' ? ['nightstand', 'desk', 'bathroom'] : ['table_tent', 'desk'],
              },
            ]}
            body={{ outletId: o.id, type, ...(type === 'outlet' ? {} : { targetIds: targets }) }}
            after={save}
          />
        </>
      )}
      {(guest ? data : batch) && (
        <View style={s.row}>
          {(guest ? ['pdf', 'png', 'jpeg'] : ['pdf', 'png', 'jpeg', 'svg']).map((format) => {
            const pdf = format === 'pdf';
            const url = guest
              ? base +
                '/print?paper=' +
                paper +
                '&page=' +
                Number(page) +
                '&revision=' +
                data.revision +
                '&format=' +
                format
              : root +
                (pdf ? 'pdf' : 'export') +
                '?outletId=' +
                o.id +
                '&tokenIds=' +
                batch.cards.map((r: any) => r.id).join(',') +
                '&paperSize=' +
                paper +
                (pdf ? '' : '&format=' + format);
            return (
              <React.Fragment key={format}>
                <Button
                  title={format.toUpperCase()}
                  onPress={() => client.document(url, true, guest || pdf ? format : 'zip')}
                />
                {pdf && <Button light title="Print" onPress={() => client.document(url)} />}
              </React.Fragment>
            );
          })}
        </View>
      )}
    </View>
  );
}
function Locations({ outlets }: { outlets: boolean }) {
  const { o, access } = useWork();
  const [tab, set] = useState(outlets ? 'outlets' : 'tables');
  const base = '/admin/' + tab;
  const { data, status } = useFeed(
    base + '?' + (tab === 'tables' ? 'outletId=' + o.id : 'propertyId=' + o.propertyId),
  );
  function form(row?: any) {
    const initial = name(row);
    const room = tab === 'rooms';
    return (
      <Action
        title={row ? 'Edit details' : 'Add ' + tab.slice(0, -1)}
        path={base + (row ? '/' + row.id : '')}
        method={row ? 'PUT' : 'POST'}
        fields={
          outlets
            ? [
                { key: 'name', initial },
                {
                  key: 'type',
                  options: ['restaurant', 'in_room_dining', 'lobby_bar', 'pool_bar', 'spa'],
                  initial: row?.type,
                },
                { key: 'minutes', initial: row?.leadTimeMinutes ?? 15 },
              ]
            : [
                { key: room ? 'number' : 'label', initial },
                ...(room ? ['floor', 'wing'] : ['seats'])
                  .concat(['section', 'directions', 'mapUrl'])
                  .map((key) => ({ key, optional: true, initial: row?.[key] })),
              ]
        }
        body={({ requestId: _requestId, name, minutes, type, ...v }) => ({
          ...(!row ? (tab === 'tables' ? { outletId: o.id } : { propertyId: o.propertyId }) : {}),
          ...(outlets
            ? { nameI18n: { ...row?.nameI18n, en: name }, type, leadTimeMinutes: Number(minutes) }
            : { ...v, ...(v.seats ? { seats: Number(v.seats) } : {}) }),
        })}
      />
    );
  }
  return (
    <>
      {!outlets && <Tabs value={tab} set={set} items={{ tables: 'Tables', rooms: 'Rooms' }} />}
      {status}
      {(tab === 'tables' || access.propertyWide) && form()}
      {data
        ?.filter((r: any) => !outlets || r.id === o.id)
        .map((r: any) => (
          <View key={r.id} style={s.card}>
            <Text style={s.h}>{name(r)}</Text>
            <Text style={s.text}>
              {[
                r.type,
                r.status,
                r.section,
                r.directions,
                r.floor,
                r.wing,
                r.seats && r.seats + ' seats',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {(access.propertyWide || tab === 'tables' || outlets) && form(r)}
          </View>
        ))}
    </>
  );
}
function Restaurant() {
  const { o, access } = useWork();
  const { data, status } = useFeed('/admin/menu-categories?propertyId=' + o.propertyId);
  const tables = useFeed('/admin/tables?outletId=' + o.id);
  const merges = useFeed('/admin/table-merges?outletId=' + o.id);
  const [ids, pick] = useState<string[]>([]);
  return (
    <>
      <Text style={s.h}>Table groups</Text>
      {tables.status}
      {merges.status}
      <View style={s.row}>
        {tables.data?.map((r: any) => (
          <Button
            small
            key={r.id}
            title={r.label}
            light={!ids.includes(r.id)}
            onPress={() =>
              pick(ids.includes(r.id) ? ids.filter((i) => i !== r.id) : [...ids, r.id])
            }
          />
        ))}
      </View>
      <Action
        disabled={ids.length < 2}
        path="/admin/table-merges"
        title="Merge selected tables"
        fields={['label']}
        body={{ outletId: o.id, tableIds: ids }}
        after={() => pick([])}
      />
      {merges.data?.map((m: any) => (
        <Action
          key={m.id}
          title={'Split ' + m.label}
          path={'/admin/table-merges/' + m.id + '/split'}
        />
      ))}
      <Text style={s.h}>Categories</Text>
      {status}
      {access.propertyWide && (
        <Action
          path="/admin/menu-categories"
          title="Create category"
          fields={['code', 'name']}
          body={({ code, name }) => ({ propertyId: o.propertyId, code, nameI18n: { en: name } })}
        />
      )}
      {data?.map((r: any) => (
        <View style={s.card} key={r.id}>
          <Text style={s.h}>{name(r)}</Text>
          <Text style={s.small}>{r.code}</Text>
          {access.propertyWide && (
            <Action
              path={'/admin/menu-categories/' + r.id}
              method="PUT"
              title="Edit category"
              fields={[
                { key: 'name', initial: name(r) },
                {
                  key: 'parentId',
                  label: 'Parent',
                  items: data.filter((d: any) => d.id !== r.id),
                  optional: true,
                },
              ]}
              body={({ name, parentId }) => ({ nameI18n: { ...r.nameI18n, en: name }, parentId })}
            />
          )}
        </View>
      ))}
    </>
  );
}
function ProductActions({ item }: { item: any }) {
  const { client, refresh, online } = useWork();
  const path = '/admin/menu-items/' + item.id;
  const expectedRevision = item.revision;
  return (
    <>
      <Button
        title="Add product photo"
        light
        disabled={!online}
        onPress={async () => {
          const result = await Picker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.45,
            base64: true,
          });
          if (result.canceled) return;
          const data = result.assets[0]?.base64;
          if (!data || data.length > 950000) throw Error('Choose a smaller photo.');
          await client.api(path + '/image', { data, expectedRevision, append: true });
          refresh();
        }}
      />
      <Action
        title="Stock tracking"
        method="PUT"
        path={path}
        fields={[
          { key: 'tracking', options: ['on', 'off'], initial: item.stockTracked ? 'on' : 'off' },
          { key: 'stockUnit', initial: item.stockUnit || 'unit' },
        ]}
        body={({ tracking, stockUnit }) => ({
          expectedRevision,
          stockUnit,
          stockTracked: tracking === 'on',
        })}
      />
      <Action
        title="Add modifier group"
        path={path + '/modifiers'}
        fields={[
          'name',
          { key: 'type', initial: 'single', options: ['single', 'multiple'] },
          { key: 'min', label: 'Minimum choices', initial: '0' },
          { key: 'options', label: 'One option per line, e.g. Extra cheese | 500', multi: true },
        ]}
        body={({ name, type, min, options }) => {
          const parsed = options
            .split(/\r?\n/)
            .filter((row: string) => row.trim())
            .map((row: string) => {
              const [label, amount = '0'] = row.split('|');
              return { nameI18n: { en: label!.trim() }, priceDeltaMinor: minor(amount.trim()) };
            });
          return {
            nameI18n: { en: name },
            type,
            min: Number(min),
            max: type === 'single' ? 1 : parsed.length,
            options: parsed,
          };
        }}
      />
    </>
  );
}

type PriceEdit = { name: string; amount: string; revision: number; outletRevision: number };
function BulkPrices({
  rows,
  byId,
  close,
}: {
  rows: any[];
  byId: Map<string, any>;
  close: () => void;
}) {
  const { o, dirty } = useWork();
  const [edits, set] = useState<Record<string, PriceEdit>>({});
  const changes = Object.entries(edits);
  React.useEffect(() => {
    dirty(changes.length > 0);
    return () => dirty(false);
  }, [dirty, changes.length]);
  return (
    <>
      <Text style={s.h}>Bulk pricing · {name(o)}</Text>
      <Text style={s.small}>
        Choose up to 100 assigned products. Only prices at this outlet will change.
      </Text>
      <View style={s.row}>
        <Button small light title={changes.length ? 'Discard changes' : 'Back'} onPress={close} />
        <Action
          title={'Save prices (' + changes.length + ')'}
          disabled={!changes.length || changes.length > 100}
          method="PUT"
          path="/admin/product-workspace"
          warning={changes.map(([, e]) => e.name + ' · ' + e.amount).join('\n')}
          body={() => ({
            propertyId: o.propertyId,
            products: changes.map(([menuItemId, e]) => ({
              menuItemId,
              expectedRevision: e.revision,
              outlets: [
                {
                  outletId: o.id,
                  expectedRevision: e.outletRevision,
                  priceMode: 'custom',
                  priceMinor: minor(e.amount),
                },
              ],
            })),
          })}
          after={close}
        />
      </View>
      {rows
        .filter((r) => byId.has(r.id))
        .map((r) => {
          const b = byId.get(r.id),
            entry = edits[r.id],
            price = String(Number(b.priceMinor) / 100);
          return (
            <Field
              key={r.id}
              label={r.baseNameI18n.en + ' · ' + b.currency}
              keyboardType="decimal-pad"
              value={entry?.amount ?? price}
              onChangeText={(amount) =>
                set((old) => {
                  const updated = { ...old };
                  if (amount === price) delete updated[r.id];
                  else
                    updated[r.id] = {
                      ...(entry ?? {
                        name: r.baseNameI18n.en,
                        revision: r.revision,
                        outletRevision: b.revision,
                      }),
                      amount,
                    };
                  return updated;
                })
              }
            />
          );
        })}
    </>
  );
}
function Catalogue({ path }: { path: string }) {
  const { o, access } = useWork();
  const [q, search] = useState(''),
    [limit, more] = useState(20),
    [layout, view] = useState('grid'),
    [id, pick] = useState('');
  const group = path.split('/').pop(),
    bindings = group === 'outlet-menu';
  const { data, status } = useFeed('/admin/menu-items?propertyId=' + o.propertyId);
  const assigned = useFeed('/admin/outlet-menu?outletId=' + o.id);
  const categories = useFeed('/admin/menu-categories?propertyId=' + o.propertyId);
  const byId = new Map<string, any>(assigned.data?.map((r: any) => [r.menuItemId, r]));
  const rows = (data ?? []).filter(
    (r: any) =>
      (bindings ? byId.has(r.id) : group === 'dishes' || productCatalogueGroup(r) === group) &&
      [r.sku, r.baseNameI18n.en].join(' ').toLowerCase().includes(q.toLowerCase()),
  );
  const item = data?.find((r: any) => r.id === id);
  const binding = byId.get(id);
  const [history, show] = useState('');
  const [bulk, pricing] = useState(false);
  const extra = useFeed(item && history ? '/admin/menu-items/' + id + '/' + history : '');
  function product(r?: any) {
    return (
      <Action
        title={r ? 'Edit product' : 'Create product'}
        path={'/admin/menu-items' + (r ? '/' + id : '')}
        method={r ? 'PUT' : 'POST'}
        fields={[
          { key: 'name', initial: r?.baseNameI18n.en },
          { key: 'sku', initial: r?.sku },
          {
            key: 'categoryId',
            items: categories.data ?? [],
            optional: true,
            initial: r?.categoryId,
          },
          {
            key: 'costPriceMinor',
            optional: true,
            initial: r?.costPriceMinor == null ? '' : r.costPriceMinor / 100,
          },
          { key: 'imageUrl', label: 'Photo URL', optional: true, initial: r?.imageUrl },
          {
            key: 'visible',
            options: ['published', 'hidden'],
            initial: r?.isActive ? 'published' : 'hidden',
          },
        ]}
        body={({ name, requestId: _requestId, visible, ...v }) => ({
          ...v,
          isActive: visible === 'published',
          baseNameI18n: { ...r?.baseNameI18n, en: name },
          ...(r
            ? { expectedRevision: r.revision }
            : {
                propertyId: o.propertyId,
                ...(group === 'dishes' ? {} : { catalogueGroup: group }),
              }),
        })}
      />
    );
  }
  if (item)
    return (
      <>
        <Button
          light
          title="All results"
          onPress={() => {
            pick('');
            show('');
          }}
        />
        <View style={s.card}>
          <Text style={s.h}>{item.baseNameI18n.en}</Text>
          <Text style={s.text}>
            {item.sku} · {item.isActive ? 'Published' : 'Hidden'}
          </Text>
          {access.propertyWide && (
            <>
              {product(item)}
              <ProductActions item={item} />
            </>
          )}
          <Text style={s.cap}>{name(o)}</Text>
          {binding && (
            <Text style={s.h}>
              {money(binding.priceMinor, binding.currency)} ·{' '}
              {binding.isAvailable ? 'Available' : 'Unavailable'}
            </Text>
          )}
          <Action
            title={binding ? 'Edit outlet price' : 'Assign to outlet'}
            path={'/admin/outlet-menu' + (binding ? '/' + binding.id : '')}
            method={binding ? 'PUT' : 'POST'}
            fields={[
              { key: 'priceMinor', initial: binding ? binding.priceMinor / 100 : '' },
              { key: 'currency', initial: binding?.currency ?? 'NGN' },
              {
                key: 'kitchenStation',
                initial: binding?.kitchenStation ?? 'general',
                options: ['general', 'hot', 'cold', 'pastry', 'bar'],
              },
            ]}
            body={binding ? {} : { outletId: o.id, menuItemId: id }}
          />
          {binding && (
            <>
              <Action
                method="PUT"
                path={'/admin/outlet-menu/' + binding.id}
                title={binding.isAvailable ? 'Hide at outlet' : 'Make available'}
                body={{ isAvailable: !binding.isAvailable }}
              />
              <Action
                title="Recommend another item"
                path={'/admin/outlet-menu/' + binding.id + '/recommendations'}
                fields={[
                  {
                    key: 'targetOutletMenuItemId',
                    label: 'Product',
                    items: (data ?? [])
                      .filter((r: any) => r.id !== id && byId.has(r.id))
                      .map((r: any) => ({ id: byId.get(r.id).id, name: r.baseNameI18n.en })),
                  },
                  { key: 'type', options: ['upsell', 'cross_sell'] },
                ]}
              />
              <Action
                title="Add promotion"
                path={'/admin/outlet-menu/' + binding.id + '/promotions'}
                fields={['name', 'priceMinor', 'startsAt', 'endsAt']}
                body={({ name, requestId: _requestId, ...v }) => ({ ...v, nameI18n: { en: name } })}
              />
            </>
          )}
          {!!item.stockTracked && (
            <Action
              title="Adjust stock"
              path={'/admin/menu-items/' + id + '/stock-adjustments'}
              fields={[
                { key: 'kind', options: ['receipt', 'adjustment', 'return'] },
                'quantity',
                'reason',
              ]}
              body={({ requestId, quantity, ...v }) => ({
                ...v,
                idempotencyKey: requestId,
                quantity: Number(quantity),
                locationKey: item.stockMode === 'shared' ? 'shared' : o.id,
                expectedRevision: item.revision,
              })}
            />
          )}
          <Tabs
            items={{ history: 'History', stock: 'Stock', '': 'Hide' }}
            value={history}
            set={show}
          />
          {extra.status}
          {extra.data && <Details data={extra.data} />}
        </View>
      </>
    );
  return (
    <>
      {status}
      {assigned.status}
      <Field label="Product search" value={q} onChangeText={search} />
      {access.propertyWide && bulk ? (
        <BulkPrices rows={rows} byId={byId} close={() => pricing(false)} />
      ) : (
        <>
          <View style={s.row}>
            {access.propertyWide && (
              <Button small light title="Bulk pricing" onPress={() => pricing(true)} />
            )}
            <Tabs value={layout} set={view} items={{ grid: 'Grid', table: 'Table' }} />
            <Text style={s.small}>{rows.length} products</Text>
            {access.propertyWide && !bindings && group !== 'services' && product()}
          </View>
          <View style={[s.row, { alignItems: 'stretch', justifyContent: 'space-between' }]}>
            {rows.slice(0, limit).map((r: any) => {
              const b = byId.get(r.id);
              return (
                <View
                  key={r.id}
                  style={[s.card, { width: layout === 'grid' ? '48%' : '100%', padding: 12 }]}
                >
                  {layout === 'grid' && !!r.imageUrl && (
                    <Image
                      style={{ height: 92, borderRadius: 10 }}
                      resizeMode="contain"
                      source={{
                        uri: r.imageUrl.startsWith('/') ? origin + r.imageUrl : r.imageUrl,
                      }}
                    />
                  )}
                  <Text style={s.small}>{r.sku}</Text>
                  <Text style={[s.text, { flexGrow: 1 }]}>{r.baseNameI18n.en}</Text>
                  <Text style={s.small}>
                    {b ? money(b.priceMinor, b.currency) : 'Unassigned'} ·{' '}
                    {r.isActive ? 'Active' : 'Hidden'}
                  </Text>
                  <Button small light title="Manage" onPress={() => pick(r.id)} />
                </View>
              );
            })}
          </View>
          {limit < rows.length && (
            <View style={s.row}>
              <Button title="Show more" onPress={() => more(limit + 20)} />
              <Button light title="All" onPress={() => more(rows.length)} />
            </View>
          )}
        </>
      )}
    </>
  );
}
export function Admin({ path }: { path: string }) {
  switch (path) {
    case '/reports':
      return <Reports />;
    case '/finance':
      return <Finance />;
    case '/manager':
      return <Manager />;
    case '/management/guest-information':
    case '/management/qr-cards':
      return <Cards guest={path.endsWith('information')} />;
    case '/restaurant':
      return <Restaurant />;
    case '/management/outlets':
    case '/management/destinations':
      return <Locations outlets={path.endsWith('outlets')} />;
    default:
      return <Catalogue path={path} />;
  }
}
