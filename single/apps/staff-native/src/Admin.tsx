import { Text } from './locale';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Sheet } from './ui';
import { nativeKeys, ceremony } from './passkey';
import { matches } from './mobile';
import React, { useState } from 'react';
import { MCP } from './Access';
import { Linking, View, Image } from 'react-native';
import { productCatalogueGroup } from '../../staff/src/features/management/catalogue-groups';
import { SvgXml } from 'react-native-svg';
import {
  productName,
  Studio,
  Pricing,
  Inventory,
  Stocktake,
  Gallery,
  ExportList,
  tags,
} from './Products';
import { origin } from './client';
import { Action, Details, minor, ReadOnly } from './Action';
import { s, Button, Choice, Field, Tabs, useFeed, useWork, name, money } from './ui';
import { Manager, Finance, Reports } from './BackOffice';

export function Security() {
  const { client } = useWork();
  const [tab, set] = useState('sessions');
  const capabilities = useFeed('/auth/sso/status');
  const { data, status } = useFeed('/auth/' + tab);
  return (
    <>
      <MCP />
      {tab === 'passkeys' && nativeKeys(capabilities.data) && (
        <Button
          title="Create passkey on this device"
          onPress={async () => {
            await ceremony(client);
            set('sessions');
          }}
        />
      )}
      {tab === 'passkeys' && capabilities.data?.passkeyEnabled && (
        <Button
          title="Register a passkey in the browser"
          light
          onPress={() => Linking.openURL(origin + '/security')}
        />
      )}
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
  const [selected, choose] = useState<string[]>([]),
    [section, area] = useState(''),
    [reviewed, approve] = useState('');
  const designPath = '/admin/properties/' + o.propertyId + '/qr-design';
  const design = useFeed(!guest ? designPath : '', 30000);
  const proof = useFeed(
    guest
      ? data
        ? base + '/print?paper=' + paper + '&page=' + page + '&revision=' + data.revision
        : ''
      : design.data
        ? designPath +
          '/preview?design=' +
          design.data.activeDesign +
          '&type=' +
          (type === 'room' ? 'room' : 'table')
        : '',
  );
  const destinations =
    guest || type === 'outlet'
      ? []
      : (data ?? []).filter((r: any) => !section || r.section === section);
  const targets = destinations
    .filter((r: any) => id === '*' || (id === 'some' ? selected.includes(r.id) : id === r.id))
    .map((r: any) => r.id);
  const token = JSON.stringify([
    design.data?.revision,
    paper,
    section,
    type,
    id,
    targets,
    batch?.cards?.map((c: any) => c.id),
  ]);
  async function download(url: string, share = false, ext = 'pdf') {
    if (!guest) {
      const latest = await client.api(designPath);
      if (
        latest.revision !== design.data.revision ||
        latest.activeDesign !== design.data.activeDesign
      ) {
        approve('');
        throw Error('The active design changed. Refresh and review it again.');
      }
    }
    await client.document(url, share, ext);
  }
  const root = '/admin/qr/';
  return (
    <View style={s.card}>
      {status}
      <Tabs
        items={guest ? { a4: 'A4', a5: 'A5', letter: 'Letter' } : { a4: 'A4', a5: 'A5', a6: 'A6' }}
        value={paper}
        set={(v) => {
          size(v);
          change('1');
        }}
      />
      {design.status}
      {proof.status}
      {proof.data?.svg && (
        <View style={{ height: 320 }}>
          <SvgXml xml={proof.data.svg} width="100%" height="100%" />
        </View>
      )}
      {guest ? (
        <Choice
          label="Page"
          value={page}
          items={Array.from({ length: proof.data?.pages ?? 1 }, (_, i) => ({
            id: String(i + 1),
            name: 'Page ' + (i + 1),
          }))}
          set={change}
        />
      ) : (
        <>
          <Tabs
            value={type}
            set={(v) => {
              pick('');
              choose([]);
              area('');
              set(v);
              save(null);
            }}
            items={{ outlet: 'Outlet', room: 'Rooms', table: 'Tables' }}
          />
          {type !== 'outlet' && (
            <>
              <Choice
                label="Section"
                value={section}
                set={(v) => {
                  area(v);
                  save(null);
                  choose([]);
                  pick('');
                }}
                items={[
                  { id: '', name: 'All sections' },
                  ...Array.from(
                    new Set<string>((data ?? []).map((r: any) => r.section).filter(Boolean)),
                  ).map((id) => ({ id, name: id })),
                ]}
              />
              <Choice
                label="Destination"
                value={id}
                set={(v) => {
                  pick(v);
                  save(null);
                }}
                items={[
                  { id: '*', name: 'All destinations' },
                  { id: 'some', name: 'Pick multiple' },
                  ...destinations,
                ]}
              />
              {id === 'some' && (
                <View style={s.row}>
                  {destinations.map((x: any) => (
                    <Button
                      small
                      light={!selected.includes(x.id)}
                      key={x.id}
                      title={name(x)}
                      onPress={() => {
                        save(null);
                        choose(
                          selected.includes(x.id)
                            ? selected.filter((v) => v !== x.id)
                            : [...selected, x.id],
                        );
                      }}
                    />
                  ))}
                </View>
              )}
            </>
          )}
          <Action
            title="Generate QR cards"
            warning={
              'Generate cards for ' +
              (type === 'outlet' ? 'outlet' : targets?.length + ' destinations')
            }
            path={root + 'generate'}
            disabled={
              !proof.data || (type !== 'outlet' && (!targets.length || targets.length > 500))
            }
            fields={[
              {
                key: 'placement',
                options:
                  type === 'room' ? ['nightstand', 'desk', 'bathroom'] : ['table_tent', 'desk'],
              },
            ]}
            body={{ outletId: o.id, type, ...(type === 'outlet' ? {} : { targetIds: targets }) }}
            after={(r) => {
              if (
                r.outletId !== o.id ||
                r.generated !== r.cards.length ||
                r.cards.length !== (type === 'outlet' ? 1 : targets.length) ||
                new Set(r.cards.map((v: any) => v.id)).size !== r.generated ||
                r.cards.some((c: any) => c.type !== type)
              )
                throw Error('Card scope changed. Refresh and retry.');
              save(r);
              approve('');
            }}
          />
        </>
      )}
      {!guest && batch && proof.data && reviewed !== token && (
        <Button title="Confirm design and paper size" onPress={() => approve(token)} />
      )}
      {proof.data && (guest ? data : batch && reviewed === token) && (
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
                  onPress={() => download(url, true, guest || pdf ? format : 'zip')}
                />
                {pdf && <Button light title="Print" onPress={() => download(url)} />}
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
  const [q, search] = useState(''),
    [sort, order] = useState('asc');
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
                {
                  key: 'minMinor',
                  optional: true,
                  initial: row?.minOrderAmount == null ? '' : row.minOrderAmount / 100,
                },
                {
                  key: 'maxMinor',
                  optional: true,
                  initial: row?.maxOrderAmount == null ? '' : row.maxOrderAmount / 100,
                },
                {
                  key: 'schedule',
                  label: 'Periods · one per line, e.g. breakfast 07:00 10:30',
                  optional: true,
                  multi: true,
                  initial: row?.daypartConfig
                    ?.map((d: any) => [d.daypart, d.start, d.end].join(' '))
                    .join('\n'),
                },
              ]
            : [
                { key: room ? 'number' : 'label', initial },
                ...(room ? ['floor', 'wing'] : ['seats'])
                  .concat(['section', 'directions', 'mapUrl'])
                  .map((key) => ({ key, optional: true, initial: row?.[key] })),
              ]
        }
        body={({ requestId: _requestId, name, minutes, type, ...v }) => {
          if (v.mapUrl && !/^https:\/\//.test(v.mapUrl)) throw Error('Use an HTTPS map link');
          if (v.seats && (!Number.isInteger(Number(v.seats)) || Number(v.seats) < 1))
            throw Error('Check seat count');
          if (v.minMinor != null && v.maxMinor != null && v.minMinor > v.maxMinor)
            throw Error('Minimum exceeds maximum');
          return {
            ...(!row ? (tab === 'tables' ? { outletId: o.id } : { propertyId: o.propertyId }) : {}),
            ...(outlets
              ? {
                  nameI18n: { ...row?.nameI18n, en: name },
                  type,
                  leadTimeMinutes: Number(minutes),
                  minOrderAmount: v.minMinor ?? null,
                  maxOrderAmount: v.maxMinor ?? null,
                  daypartConfig: (v.schedule ?? '')
                    .split('\n')
                    .filter(Boolean)
                    .map((line: string, index: number) => {
                      const [daypart, start, end] = line.trim().split(/\s+/);
                      return { ...row?.daypartConfig?.[index], daypart, start, end };
                    }),
                }
              : { ...v, ...(v.seats ? { seats: Number(v.seats) } : {}) }),
          };
        }}
      />
    );
  }
  return (
    <>
      {!outlets && <Tabs value={tab} set={set} items={{ tables: 'Tables', rooms: 'Rooms' }} />}
      {status}
      <Field label="Search directory" value={q} onChangeText={search} />
      <Tabs items={{ asc: 'A–Z', desc: 'Z–A' }} value={sort} set={order} />
      {(tab === 'tables' || access.propertyWide) && form()}
      {data
        ?.filter((r: any) => (!outlets || access.propertyWide || r.id === o.id) && matches(r, q))
        .sort(
          (a: any, b: any) =>
            String(name(a)).localeCompare(String(name(b)), undefined, { numeric: true }) *
            (sort === 'asc' ? 1 : -1),
        )
        .map((r: any) => (
          <View key={r.id} style={s.card}>
            <Text verbatim style={s.h}>
              {name(r)}
            </Text>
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
            {!outlets && (access.propertyWide || tab === 'tables') && (
              <Action
                danger
                title="Remove destination"
                method="DELETE"
                path={base + '/' + r.id}
                warning={
                  'Remove ' + name(r) + '? Destinations with guest history cannot be deleted.'
                }
              />
            )}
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
  const [q, search] = useState(''),
    [groups, filter] = useState('active');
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
      <Tabs
        value={groups}
        set={filter}
        items={{ active: 'Active groups', dissolved: 'Past groups' }}
      />
      {merges.data
        ?.filter((m: any) => m.status === groups)
        .map((m: any) => (
          <View key={m.id} style={s.card}>
            <Text style={s.text}>
              {m.label} ·{' '}
              {m.members
                .filter((t: any) => groups !== 'active' || !t.leftAt)
                .map((t: any) => t.table.label)
                .join(' + ')}
            </Text>
            {groups === 'active' && (
              <Action
                fields={['reason']}
                key={m.id}
                title={'Split ' + m.label}
                path={'/admin/table-merges/' + m.id + '/split'}
              />
            )}
          </View>
        ))}
      <Text style={s.h}>Categories</Text>
      <Field label="Find category" value={q} onChangeText={search} />
      {status}
      {access.propertyWide && (
        <Action
          path="/admin/menu-categories"
          title="Create category"
          fields={['code', 'name']}
          body={({ code, name }) => ({ propertyId: o.propertyId, code, nameI18n: { en: name } })}
        />
      )}
      {data
        ?.filter((r: any) => (name(r) + ' ' + r.code).toLowerCase().includes(q.toLowerCase()))
        .map((r: any) => (
          <View style={s.card} key={r.id}>
            <Text verbatim style={s.h}>
              {name(r)}
            </Text>
            <Text style={s.small}>{r.code}</Text>
            {access.propertyWide && (
              <Action
                title={r.isActive ? 'Deactivate' : 'Activate'}
                danger={r.isActive}
                method="PUT"
                path={'/admin/menu-categories/' + r.id}
                warning="Move active child categories before deactivating their parent."
                body={{ isActive: !r.isActive }}
              />
            )}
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
                    items: [
                      { id: 'root', name: 'Top level' },
                      ...data.filter((d: any) => d.id !== r.id && d.parentId !== r.id),
                    ],
                    initial: r.parentId ?? 'root',
                    optional: true,
                  },
                ]}
                body={({ name, parentId }) => ({
                  nameI18n: { ...r.nameI18n, en: name },
                  parentId: parentId === 'root' ? null : parentId,
                })}
              />
            )}
          </View>
        ))}
    </>
  );
}
function ProductActions({ item }: { item: any }) {
  const path = '/admin/menu-items/' + item.id;
  const expectedRevision = item.revision;
  return (
    <>
      <Gallery item={item} />
      <Studio item={item} />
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
          {
            key: 'options',
            label: 'One option per line, e.g. Extra cheese | 500 | milk',
            multi: true,
          },
        ]}
        body={({ name, type, min, options }) => {
          const parsed = options
            .split(/\r?\n/)
            .filter((row: string) => row.trim())
            .map((row: string) => {
              const [label, amount = '0', allergens] = row.split('|');
              return {
                nameI18n: { en: label!.trim() },
                priceDeltaMinor: minor(amount.trim()),
                allergenTags: tags(allergens),
              };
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

function Catalogue({ path }: { path: string }) {
  const { o, access, client } = useWork();
  const [permission, request] = useCameraPermissions();
  const [scan, scanning] = useState(false),
    [category, selectCategory] = useState(''),
    [sort, sortBy] = useState('recent'),
    [assignedTo, setOutlet] = useState('');
  const key = 'catalogue:' + path;
  const [saved] = useState(() => client.read(o, key) ?? {});
  const [filter, choose] = useState<string>(saved.filter ?? 'all');
  const [q, search] = useState(''),
    [limit, more] = useState<number>(saved.limit ?? 20),
    [page, move] = useState(0),
    [layout, view] = useState<string>(saved.layout ?? 'grid'),
    [id, pick] = useState('');
  React.useEffect(
    () => client.save(o, key, { filter, limit, layout }),
    [client, o.id, key, filter, limit, layout],
  );
  const group = path.split('/').pop(),
    bindings = group === 'outlet-menu';
  const { data, status } = useFeed('/admin/menu-items?propertyId=' + o.propertyId);
  const priceOutlet =
    client.outlets.find((x) => x.id === assignedTo && x.propertyId === o.propertyId) ?? o;
  const readOnly = priceOutlet.id !== o.id;
  const assigned = useFeed('/admin/outlet-menu?outletId=' + priceOutlet.id);
  const categories = useFeed('/admin/menu-categories?propertyId=' + o.propertyId);
  const [stationScope, stationFilter] = useState('all'),
    [listing, listingFilter] = useState('all');
  const byId = new Map<string, any>(assigned.data?.map((r: any) => [r.menuItemId, r]));
  const rows = (data ?? []).filter(
    (r: any) =>
      (!category || r.categoryId === category || r.category?.id === category) &&
      (!assignedTo ||
        r.catalogOutletIds?.includes(assignedTo) ||
        r.outletMenuItems?.some((v: any) => v.outletId === assignedTo)) &&
      (!bindings ||
        ((stationScope === 'all' || byId.get(r.id)?.kitchenStation === stationScope) &&
          (listing === 'all' ||
            (listing === 'featured'
              ? byId.get(r.id)?.featured
              : byId.get(r.id)?.isAvailable === (listing === 'available'))))) &&
      (bindings ? byId.has(r.id) : group === 'dishes' || productCatalogueGroup(r) === group) &&
      (filter === 'all' ||
        (filter === 'active'
          ? r.isActive
          : filter === 'hidden'
            ? !r.isActive
            : filter === 'review'
              ? r.reviewRequired
              : filter === 'cost'
                ? r.costPriceMinor == null
                : filter === 'tracked'
                  ? r.stockTracked
                  : filter === 'untracked'
                    ? !r.stockTracked
                    : !r.imageUrl)) &&
      [r.sku, productName(r), name(r.category)].join(' ').toLowerCase().includes(q.toLowerCase()),
  );
  React.useEffect(
    () => move(0),
    [q, category, assignedTo, group, filter, sort, limit, o.id, listing, stationScope],
  );
  const pages = Math.max(1, Math.ceil(rows.length / limit)),
    current = Math.min(page, pages - 1);

  const pager = pages > 1 && (
    <View style={s.row}>
      <Button small light title="Previous" disabled={!current} onPress={() => move(current - 1)} />
      <Text style={s.text}>
        {current + 1} / {pages}
      </Text>
      <Button
        small
        light
        title="Next"
        disabled={current + 1 >= pages}
        onPress={() => move(current + 1)}
      />
    </View>
  );
  if (sort !== 'recent')
    rows.sort((a: any, b: any) =>
      sort === 'sku'
        ? String(a.sku).localeCompare(String(b.sku), undefined, { numeric: true })
        : sort === 'review'
          ? Number(!!b.reviewRequired) - Number(!!a.reviewRequired) ||
            productName(a).localeCompare(productName(b))
          : sort === 'price'
            ? (byId.get(a.id)?.priceMinor ?? a.basePriceMinor ?? 0) -
              (byId.get(b.id)?.priceMinor ?? b.basePriceMinor ?? 0)
            : productName(a).localeCompare(productName(b)) * (sort === 'asc' ? 1 : -1),
    );
  const visible = rows.slice(current * limit, (current + 1) * limit);
  const item = readOnly ? undefined : data?.find((r: any) => r.id === id);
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
          { key: 'description', initial: r?.baseDescI18n?.en, optional: true, multi: true },
          ...['brand', 'packageSize', 'reviewNote'].map((key) => ({
            key,
            optional: true,
            initial: r?.[key],
          })),
          ...['allergenTags', 'dietaryTags'].map((key) => ({
            key,
            label:
              key === 'allergenTags'
                ? 'Allergens · comma separated'
                : 'Dietary tags · comma separated',
            optional: true,
            initial: r?.[key]?.join(', '),
          })),
          { key: 'review', initial: r?.reviewRequired ? 'yes' : 'no', options: ['yes', 'no'] },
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
        body={({ name, requestId: _requestId, visible, description, review, ...v }) => ({
          ...v,
          reviewRequired: review === 'yes',
          baseDescI18n: { ...r?.baseDescI18n, en: description ?? '' },
          allergenTags: tags(v.allergenTags),
          dietaryTags: tags(v.dietaryTags),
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
          <Text style={s.h}>{productName(item)}</Text>
          <Text style={s.text}>
            {item.sku} · {item.isActive ? 'Published' : 'Hidden'}
          </Text>
          {access.task('catalogue.edit') && !access.propertyWide && !bindings && (
            <ReadOnly.Provider value={false}>{product(item)}</ReadOnly.Provider>
          )}
          {access.propertyWide && (
            <>
              {product(item)}
              <ProductActions item={item} key={item.revision} />
            </>
          )}
          <Text verbatim style={s.cap}>
            {name(o)}
          </Text>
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
                method="PUT"
                path={'/admin/outlet-menu/' + binding.id}
                title={binding.featured ? 'Remove from featured' : 'Feature item'}
                body={{ featured: !binding.featured }}
              />
              {binding.promotions?.map((p: any) => (
                <View style={s.col} key={p.id}>
                  <Text style={s.text}>
                    {name(p)} · {money(p.priceMinor, binding.currency)}
                  </Text>
                  <Action
                    title={p.isActive ? 'Pause promotion' : 'Enable promotion'}
                    method="PUT"
                    path={'/admin/promotions/' + p.id}
                    body={{ isActive: !p.isActive }}
                  />
                  <Action
                    title="Remove promotion"
                    method="DELETE"
                    danger
                    path={'/admin/promotions/' + p.id}
                  />
                </View>
              ))}
              {binding.recommendationsFrom?.map((r: any) => (
                <Action
                  key={r.id}
                  title={'Remove ' + r.type + ' · ' + productName(r.target.menuItem)}
                  method="DELETE"
                  danger
                  path={'/admin/recommendations/' + r.id}
                />
              ))}
              <Action
                title="Recommend another item"
                path={'/admin/outlet-menu/' + binding.id + '/recommendations'}
                fields={[
                  {
                    key: 'targetOutletMenuItemId',
                    label: 'Product',
                    items: (data ?? [])
                      .filter((r: any) => r.id !== id && byId.has(r.id))
                      .map((r: any) => ({ id: byId.get(r.id).id, name: productName(r) })),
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
                locationKey:
                  item.outletMenuItems?.find((b: any) => b.outletId === o.id)?.stockMode ===
                  'outlet'
                    ? o.id
                    : 'shared',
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
          {history === 'stock' && extra.data && access.propertyWide && item.stockTracked && (
            <Inventory item={item} balances={extra.data} />
          )}
          {extra.data && <Details data={extra.data} />}
        </View>
      </>
    );
  return (
    <>
      {status}
      {assigned.status}
      {group === 'services' && (
        <Text style={s.text}>
          Prices apply per unit. Zero is complimentary. Housekeeping, assistance and bill requests
          are always free.
        </Text>
      )}
      <Tabs
        value={filter}
        set={choose}
        items={{
          all: 'All',
          active: 'Published',
          hidden: 'Hidden',
          review: 'Review',
          photo: 'Missing photo',
          cost: 'Missing cost',
          tracked: 'Tracked',
          untracked: 'Untracked',
        }}
      />
      {access.propertyWide && !readOnly && data && <Stocktake key={o.id} products={data} />}
      <Field label="Product search" value={q} onChangeText={search} />
      <Button
        light
        title="Scan SKU"
        onPress={async () => {
          if (permission?.granted || (await request()).granted) scanning(true);
          else throw Error('Allow camera access to scan products.');
        }}
      />
      {scan && (
        <Sheet title="Scan SKU" close={() => scanning(false)}>
          <CameraView
            style={{ height: 320 }}
            barcodeScannerSettings={{
              barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'],
            }}
            onBarcodeScanned={({ data: code }) => {
              scanning(false);
              search(code.slice(0, 100));
              const matches = (data ?? []).filter(
                (r: any) =>
                  r.sku === code &&
                  (bindings
                    ? byId.has(r.id)
                    : group === 'dishes' || productCatalogueGroup(r) === group) &&
                  (!assignedTo ||
                    r.catalogOutletIds?.includes(assignedTo) ||
                    r.outletMenuItems?.some((v: any) => v.outletId === assignedTo)),
              );
              const match = matches.length === 1 ? matches[0] : undefined;
              if (match) {
                pick(match.id);
                if (match.stockTracked && access.propertyWide) show('stock');
              }
            }}
          />
        </Sheet>
      )}
      {bindings && (
        <>
          <Choice
            label="Station"
            value={stationScope}
            set={stationFilter}
            items={['all', 'general', 'hot', 'cold', 'bar', 'pastry'].map((id) => ({
              id,
              name: id,
            }))}
          />
          <Tabs
            value={listing}
            set={listingFilter}
            items={{
              all: 'All',
              available: 'Available',
              unavailable: 'Unavailable',
              featured: 'Featured',
            }}
          />
        </>
      )}
      <Choice
        label="Category"
        value={category}
        set={selectCategory}
        items={[{ id: '', name: 'All categories' }, ...(categories.data ?? [])]}
      />
      {!bindings && (
        <Choice
          label="Outlet"
          value={assignedTo}
          set={(v) => {
            pick('');
            pricing(false);
            setOutlet(v);
          }}
          items={[
            { id: '', name: 'All outlets' },
            ...client.outlets.filter((x) => x.propertyId === o.propertyId),
          ]}
        />
      )}
      <Tabs
        value={sort}
        set={sortBy}
        items={{
          recent: 'Default',
          asc: 'A–Z',
          desc: 'Z–A',
          price: 'Price',
          sku: 'SKU',
          review: 'Review first',
        }}
      />
      {access.propertyWide && bulk ? (
        <Pricing rows={rows} close={() => pricing(false)} />
      ) : (
        <>
          <View style={s.row}>
            {access.propertyWide && (
              <Button small light title="Bulk pricing" onPress={() => pricing(true)} />
            )}
            <Tabs value={layout} set={view} items={{ grid: 'Grid', table: 'Table' }} />
            <Text style={s.small}>{rows.length} products</Text>
            {(access.propertyWide || access.task('catalogue.edit')) &&
              !bindings &&
              group !== 'services' && (
                <ReadOnly.Provider value={false}>{product()}</ReadOnly.Provider>
              )}
          </View>
          <Tabs
            value={String(limit)}
            set={(v) => more(Number(v))}
            items={{ '10': '10', '20': '20', '50': '50', '100': '100', '1000000': 'All' }}
          />
          {pager}
          <Text style={s.cap}>Outlet price · {name(priceOutlet)}</Text>
          {readOnly && <Text style={s.small}>Switch to this outlet to edit its products.</Text>}
          {!!assigned.data && (
            <ExportList
              outletId={priceOutlet.id}
              rows={rows}
              byId={byId}
              outletName={name(priceOutlet)}
            />
          )}
          {layout === 'table' ? (
            <View style={s.card}>
              <View style={s.row}>
                <Text style={[s.cap, s.fill]}>Product</Text>
                <Text style={s.cap}>Outlet price</Text>
              </View>
              {visible.map((r: any) => (
                <View key={r.id} style={s.row}>
                  <View style={s.fill}>
                    <Text style={s.text}>{productName(r)}</Text>
                    <Text style={s.small}>
                      {r.sku} · {r.isActive ? 'Active' : 'Hidden'}
                    </Text>
                  </View>
                  <Button
                    small
                    light
                    title={
                      byId.has(r.id)
                        ? money(byId.get(r.id).priceMinor, byId.get(r.id).currency)
                        : 'Assign'
                    }
                    disabled={readOnly}
                    onPress={() => pick(r.id)}
                  />
                </View>
              ))}
            </View>
          ) : (
            <View style={[s.row, { alignItems: 'stretch', justifyContent: 'space-between' }]}>
              {visible.map((r: any) => {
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
                    <Text verbatim style={s.small}>
                      {r.sku}
                    </Text>
                    <Text style={[s.text, { flexGrow: 1 }]}>{productName(r)}</Text>
                    <Text style={s.small}>
                      {b ? money(b.priceMinor, b.currency) : 'Unassigned'} ·{' '}
                      {r.isActive ? 'Active' : 'Hidden'}
                    </Text>
                    <Button
                      small
                      light
                      title="Manage"
                      disabled={readOnly}
                      onPress={() => pick(r.id)}
                    />
                  </View>
                );
              })}
            </View>
          )}
          {pager}
        </>
      )}
    </>
  );
}
export function Admin({ path }: { path: string }) {
  const { access } = useWork();
  const readonly =
    !access.basic(path) &&
    !(
      (path === '/finance' && access.task('finance.expenses')) ||
      path === '/reports' ||
      path === '/management/guest-information' ||
      path === '/management/qr-cards'
    );
  return (
    <ReadOnly.Provider value={readonly}>
      <Workspace path={path} />
    </ReadOnly.Provider>
  );
}
function Workspace({ path }: { path: string }) {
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
