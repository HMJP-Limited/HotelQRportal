import { cachePhotos, productPhoto } from './photos34';
import { OwnerRequest } from './Workspaces31';
import { basketQuote } from './pilot29';
import { Charge } from './Charge';
import { sections, sectionOf, menuLabels, requestBody, type Section } from './pilot25';
import {
  resolveScan,
  expandUpce,
  retailCode,
  type ScanLink,
} from '../../../packages/contracts/src/barcode';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { formats } from './i18n';
import { Alert, TextInput, Text, Pressable } from './locale';
import { tint, surface, night } from './theme';
import { Page, Rows } from './Pages';
import { tillLayout, recordSales, popular } from './pilot23';
import { recentIds, repeatBasket, repeatLine, restoreTransfer } from './mobile';
import { Star, List, Repeat2 } from 'lucide-react-native';
import { useLanguage } from './locale';
import React, { useEffect, useState } from 'react';
import {
  NativeModules,
  AppState,
  DeviceEventEmitter,
  ScrollView,
  View,
  Image,
  Linking,
  useWindowDimensions,
} from 'react-native';
import {
  Pencil,
  Search,
  LayoutGrid,
  MapPin,
  ReceiptText,
  ShoppingBag,
  Plus,
  CheckCircle2,
} from 'lucide-react-native';
import Svg, { Path, Rect, LinearGradient, Stop, Defs } from 'react-native-svg';
import { destinations } from './inbox';
import { randomUUID } from 'expo-crypto';
import {
  s,
  green,
  muted,
  ink,
  line,
  gold,
  Field,
  Button,
  Choice,
  Sheet,
  useWork,
  useFeed,
  money,
  Documents,
  red,
  name,
  cream,
} from './ui';
import { orders, Failure, message } from './client';
import { localMethod } from './pilot32';
import { buildLine, cash } from './policy';

const methods: Record<string, string> = {
  manual_pos: 'POS terminal',
  manual_transfer: 'Bank transfer',
  cash_on_delivery: 'Cash on delivery',
  card: 'Online card',
  room_charge: 'Verified room charge',
};
type Line = ReturnType<typeof buildLine>;
function Counter({
  n,
  set,
  max = 99,
  min = 0,
}: {
  n: number;
  set: (n: number) => void;
  max?: number;
  min?: number;
}) {
  return (
    <View style={s.row}>
      <Button small light title="−" disabled={n <= min} onPress={() => set(n - 1)} />
      <Text style={s.h}>{n}</Text>
      <Button small light title="+" disabled={n >= max} onPress={() => set(n + 1)} />
    </View>
  );
}
export function Editor({
  item,
  add,
  close,
  currency,
}: {
  item: any;
  add: (l: Line) => void;
  close: () => void;
  currency: string;
}) {
  const [counts, set] = useState<Record<string, number>>({}),
    [qty, change] = useState(1),
    [notes, note] = useState('');
  let line: Line | undefined,
    warn = '';
  try {
    line = buildLine(item, counts, qty, notes);
  } catch (e) {
    warn = message(e);
  }
  return (
    <Sheet title={item.name} close={close}>
      <Text style={s.h}>{money(item.priceMinor, currency)}</Text>
      {!!item.allergenTags?.length && (
        <Text style={{ color: red }}>Allergens · {item.allergenTags.join(', ')}</Text>
      )}
      {item.modifierGroups?.map((g: any) => (
        <View key={g.id} style={s.card}>
          <Text verbatim style={s.h}>
            {g.name}
          </Text>
          <Text style={s.small}>
            Choose {g.min || 0} to {g.max ?? 'any'}
          </Text>
          {g.options.map((o: any) => (
            <View key={o.id} style={s.row}>
              <View style={s.fill}>
                <Text style={s.text}>
                  {o.name} · {money(o.priceDeltaMinor, currency)}
                </Text>
                <Text style={[s.small, { color: red }]}>{o.allergenTags?.join(', ')}</Text>
              </View>
              <Counter
                n={counts[o.id] || 0}
                max={g.type === 'single' ? 1 : (g.max ?? 99)}
                set={(n) => set({ ...counts, [o.id]: n })}
              />
            </View>
          ))}
        </View>
      ))}
      <Field label="Kitchen notes" value={notes} onChangeText={note} maxLength={500} />
      <Counter min={1} n={qty} set={change} />
      <Button
        title={line ? 'Add to order · ' + money(line.entry.unitPriceMinor * qty, currency) : warn}
        disabled={!line}
        onPress={() => add(line!)}
      />
    </Sheet>
  );
}
function Result({ receipt, reset }: { receipt: any; reset: () => void }) {
  const { client, o } = useWork();
  const [email, set] = useState('');
  const base = orders + '/' + receipt.id;
  const check = useFeed(
    ['card', 'room_charge'].includes(receipt.paymentMethod) ? base + '/payment-status' : '',
    7000,
  );
  const pending = (check.data?.status ?? receipt.status) === 'cart_pending';
  useEffect(() => {
    if (receipt.paymentMethod === 'card' && check.data?.status && !pending)
      client.save(o, 'pending-card:' + receipt.id);
  }, [client, o.id, receipt.id, check.data?.status, pending]);
  return (
    <View style={s.card}>
      <CheckCircle2 color={green} size={32} />
      <Text verbatim style={s.h}>
        {receipt.number}
      </Text>
      <Text style={s.title}>{money(receipt.totalMinor, receipt.currency)}</Text>
      {receipt.breakdown && <Text style={s.small}>{receipt.breakdown}</Text>}
      <Text style={s.text}>
        {methods[receipt.paymentMethod]} · {check.data?.paymentStatus ?? receipt.status}
      </Text>
      {check.status}
      {receipt.paymentMethod === 'room_charge' && (
        <Text style={s.text}>
          Room posting · {check.data?.paymentStatus ?? 'Checking with reception'}
        </Text>
      )}
      {receipt.paymentMethod === 'card' && pending && (
        <>
          <Field
            label="Guest email"
            value={email}
            onChangeText={set}
            keyboardType="email-address"
          />
          <Button
            title="Open card checkout"
            disabled={!check.data || !pending}
            onPress={async () => {
              const fresh = await client.api(base + '/payment-status');
              if (fresh.status !== 'cart_pending')
                throw Error('Payment status changed. Refresh this order.');
              const r = await client.api(base + '/card-checkout', { email: email.trim() });
              if (new URL(r.checkoutUrl).protocol !== 'https:') throw Error('Invalid checkout');
              await Linking.openURL(r.checkoutUrl);
            }}
          />
        </>
      )}
      <Documents reference={receipt.number} />
      <Button title="New order" onPress={reset} />
    </View>
  );
}
export function Outbox() {
  const { o, client, online } = useWork();
  const jobs = client.jobs(o);
  if (!jobs.length) return null;
  return (
    <View style={s.card}>
      <Text style={s.h}>Waiting to send · {jobs.length}</Text>
      {jobs.map((job) => (
        <View key={job.id} style={s.col}>
          <Text style={s.text}>
            {job.label} · {money(job.body.expectedTotalMinor, job.currency)}
          </Text>
          <Text style={s.small}>{job.summary}</Text>
          <Text style={[s.small, { color: red }]}>
            {job.problem || 'Awaiting server confirmation. Do not re-enter.'}
          </Text>
          {job.lines && !job.expired && !job.problem && !client.read(o, 'replaying:' + job.id) && (
            <View style={s.row}>
              {(['receipt', 'kitchen', 'bar'] as const)
                .filter((r) => r === 'receipt' || job.lines.some((l: any) => l.route === r))
                .map((route) => {
                  const old = client.read(o, 'local-print:Saved ' + job.id + ':' + route);
                  const run = () =>
                    client.print(o, async () => {
                      Alert.alert(await client.savedTicket(o, job.id, route));
                    });
                  return (
                    <Button
                      light
                      small
                      key={route}
                      title={
                        (old ? 'Copy · ' : 'Print · ') +
                        (route === 'receipt' ? 'Guest check' : route)
                      }
                      onPress={() =>
                        old
                          ? Alert.alert('Check paper before reprinting', old.result, [
                              { text: 'Cancel' },
                              {
                                text: 'Print copy',
                                onPress: () => void run().catch((e) => Alert.alert(message(e))),
                              },
                            ])
                          : run()
                      }
                    />
                  );
                })}
            </View>
          )}
          <Button
            light
            title="Retry original order"
            disabled={!online || job.expired || client.profile?.cash === false}
            onPress={() => client.sync(o, job.id)}
          />
          {job.problem && (
            <Button
              title="Discard failed order"
              danger
              light
              onPress={() =>
                Alert.alert(
                  'Remove from this device?',
                  'First verify this order with the kitchen. Removing it will not cancel an order already received.',
                  [
                    { text: 'Keep' },
                    {
                      text: 'Discard',
                      style: 'destructive',
                      onPress: () => {
                        try {
                          client.discard(o, job.id);
                        } catch (e) {
                          Alert.alert(message(e));
                        }
                      },
                    },
                  ],
                )
              }
            />
          )}
        </View>
      ))}
    </View>
  );
}
export function Order() {
  const { t } = useLanguage();
  const { client, o, online, access, dirty, setBasket, selectOutlet, refresh, initialValue } =
    useWork();
  const cards = useFeed(online ? orders + '/pending-cards' : '', 30000);
  const cardList = new Map<string, any>();
  for (const row of client.records(o, 'pending-card:')) cardList.set(row.value.id, row.value);
  for (const row of cards.data ?? []) if (row.outletId === o.id) cardList.set(row.id, row);
  const [details, configure] = useState(false);
  type Held = { units?: string; at: number; dest: string; method: string; cart: Line[] };
  const held = (): Held[] =>
    (client.read(o, 'held') ?? []).filter((v: Held) => Date.now() - v.at < 8 * 3600000);
  const [holding, display] = useState(false);
  const [saved] = useState(() => client.read(o, 'draft'));
  const [units, setUnits] = useState<string>(saved?.units ?? '1');
  const [exemption, waive] = useState<string | null>(null);
  const [unresolved, uncertain] = useState(() => !!client.read(o, 'placing'));
  const [dest, select] = useState<string>(initialValue ?? saved?.dest ?? 'pickup'),
    [method, pay] = useState<string>(initialValue ? '' : (saved?.method ?? '')),
    [guest, who] = useState('');
  const [camera, requestCamera] = useCameraPermissions();
  const [selection, pick] = useState<Section>();
  const [handoff, showHandoff] = useState('');
  const touch = React.useRef({ x: 0, y: 0 });
  const [scan, scanning] = useState(false),
    [low, lowOnly] = useState(false);
  const captured = React.useRef(false);
  const [continuous, cycle] = useState(false),
    [lastScan, announce] = useState('');
  const lastCode = React.useRef({ value: '', at: 0 });
  const [cart, update] = useState<Line[]>(saved?.cart ?? []),
    [item, edit] = useState<any>(),
    [q, search] = useState(''),
    [category, filter] = useState('*'),
    [compact, setCompact] = useState<boolean>(() => !!client.read(o, 'compact')),
    [savedIds, stars] = useState<string[]>(() => client.read(o, 'favourites') ?? []),
    [recent, recently] = useState<string[]>(() => client.read(o, 'recent') ?? []),
    [last, remember] = useState<Line | undefined>(
      () =>
        client.read(o, 'last-line') ??
        (client.read(o, 'repeat')?.entry ? client.read(o, 'repeat') : undefined),
    );
  function record(l: Line) {
    const ids = recentIds(recent, l.entry.outletMenuItemId);
    client.save(o, 'recent', ids);
    recently(ids);
    // Never retain guest instructions for the next order.
    const copy = { ...l, entry: { ...l.entry, notes: '' } };
    client.save(o, 'last-line', copy);
    remember(copy);
  }
  function star(id: string) {
    const next = savedIds.includes(id) ? savedIds.filter((v) => v !== id) : [...savedIds, id];
    client.save(o, 'favourites', next);
    stars(next);
  }

  const [confirm, review] = useState(false),
    [attempt, quote] = useState<any>(() => client.read(o, 'placing')),
    [receipt, setReceipt] = useState<any>(() => client.read(o, 'receipt'));
  const [busy, wait] = useState(false);
  const { width, height, fontScale } = useWindowDimensions();
  const preferred = client.read(o, 'order-layout') ?? 'auto';
  const layout = client.profile?.operations?.layout ?? preferred;
  const wide = splitCheckout(width, layout) && height >= 475 && fontScale <= 1.4;
  const {
    landscape: till,
    side,
    columns,
    photoHeight,
  } = tillLayout(width, height, fontScale, wide, compact, layout === 'pos');
  const dense = till;
  const outletPath = '/staff/mobile/printing/' + o.id;
  const floor = useFeed(online ? outletPath + '/floor' : '', 60000);
  const shares = useFeed(online && holding ? outletPath + '/basket' : '', 15000);
  const favourites = [
    ...new Set<string>([
      ...(floor.data?.popular ?? []),
      ...popular(client.read(o, 'sales-history') ?? []),
    ]),
  ];
  const [threshold, stockAt] = useState<number>(() => client.read(o, 'stock-alert') ?? 5);
  const isLow = (r: any) => (r.stockBand != null ? r.stockBand <= threshold : !!r.lowStock);
  const previousCart: Line[] = client.read(o, 'repeat-basket') ?? [];
  const cartNow = React.useRef(cart);
  cartNow.current = cart;
  const searchField = React.useRef<TextInput>(null);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('staffShortcut', (key) => {
      if (key === 2) searchField.current?.focus();
    });
    return () => sub.remove();
  }, []);
  const checks = useFeed(
    details && online && access.pages.some((p) => p.to === '/assisted-orders/table-checks')
      ? '/staff/outlets/' + o.id + '/checks'
      : '',
    15000,
  );
  const { data: menu, status } = useFeed(orders + '/outlets/' + o.id + '?posMenus=1', 30000);
  useEffect(() => {
    client.save(o, 'draft', cart.length ? { cart, dest, method, units } : null);
    dirty(!!cart.length);
    return () => dirty(false);
  }, [cart, dirty, client, o.id, dest, method, units]);
  const count = cart.reduce((n, r) => n + r.entry.quantity, 0);
  const subtotal = cart.reduce((n, l) => n + l.entry.quantity * l.entry.unitPriceMinor, 0);
  React.useEffect(() => {
    if (online && menu?.items && client.profile?.cash) void cachePhotos(client, o, menu.items);
  }, [client, online, o.id, menu]);
  const charge = basketQuote(menu, dest, cart, units, exemption, online);
  const estimate = charge.totals;
  useEffect(() => {
    waive(null);
  }, [dest, online, menu?.canWaive]);
  useEffect(() => {
    if (!count) {
      setUnits('1');
      waive(null);
    }
  }, [count]);
  const feeNote = charge.input.waiverReason
    ? t('Service charge waived')
    : charge.rate
      ? t(charge.rate.type === 'tray' ? 'Trays' : 'People') +
        ' · ' +
        units +
        ' × ' +
        money(charge.rate.value, menu.currency)
      : '';
  const amount = estimate ? money(estimate.total, menu?.currency) : t('Pending');
  const menuLoaded = !!menu;
  const [presenting, present] = useState(false);
  useEffect(() => {
    if (!wide) return;
    const listener = DeviceEventEmitter.addListener('staffShortcut', (key) => {
      if (
        key === 5 &&
        count &&
        !receipt &&
        !client.closed &&
        !client.paused &&
        Date.now() < client.deadline
      )
        present((v) => !v);
    });
    return () => listener.remove();
  }, [wide, count, receipt, client]);
  const displayLines = [
    o.nameI18n.en,
    '',
    ...cart.map(
      (l) =>
        l.entry.quantity +
        ' × ' +
        l.name +
        '   ' +
        money(l.entry.quantity * l.entry.unitPriceMinor, menu?.currency),
    ),
  ].join('\n');
  const feeLabel = dest.startsWith('room/') ? 'Room service charge' : 'Service charge';
  const breakdown = estimate
    ? [
        t('Subtotal') + '  ' + money(subtotal, menu.currency),
        t('VAT included') + '  ' + money(estimate.ofWhichVat, menu.currency),
        ...(feeNote ? [feeNote] : []),
        t(feeLabel) + '  ' + money(estimate.serviceCharge, menu.currency),
      ].join(' · ')
    : t('Reconnect to confirm the applicable rate.');
  useEffect(() => {
    if (!presenting || !count || receipt) {
      if (presenting) present(false);
      return;
    }
    let valid = true;
    NativeModules.HotelPrinter?.customerDisplay?.(displayLines + '\n\n' + breakdown, amount)
      .then((ok: boolean) => {
        if (valid && !ok) {
          present(false);
          Alert.alert(t('Connect a customer display'));
        }
      })
      .catch(() => {
        if (valid) present(false);
      });
    const timeout = setTimeout(() => present(false), 90000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') present(false);
    });
    return () => {
      valid = false;
      clearTimeout(timeout);
      sub.remove();
      NativeModules.HotelPrinter?.hideDisplay?.();
    };
  }, [presenting, displayLines, amount, breakdown, count, receipt]);
  useEffect(() => {
    setBasket({
      count,
      amount,
      open: count && menuLoaded && !attempt ? () => review(true) : undefined,
    });
    return () => setBasket({ count: 0, amount: '' });
  }, [count, amount, menuLoaded, attempt, setBasket]);
  if (receipt)
    return (
      <Page>
        <Result
          receipt={receipt}
          reset={() => {
            client.save(o, 'receipt');
            setReceipt(null);
            select('pickup');
            pay('');
            search('');
            filter('*');
          }}
        />
      </Page>
    );
  if (!menu)
    return (
      <Page>
        <Outbox />
        {status}
      </Page>
    );
  const currency = menu.currency;
  const dests = destinations(menu);
  const label = dests.find((d) => d.id === dest)?.name;
  const [kind, id] = dest.split('/');
  const available: string[] = [
    ...(menu.checkoutMethods ?? [cash]).filter(
      (m: string) => methods[m] && !['room_charge', 'card'].includes(m),
    ),
    ...(menu.cardAvailable ? ['card'] : []),
    ...(kind === 'room' && menu.rooms.some((r: any) => r.id === id && r.roomChargeAvailable)
      ? ['room_charge']
      : []),
  ].filter((m) => online || (localMethod(m) && !!client.profile?.cash));
  const selected = available.includes(method)
    ? method
    : method
      ? undefined
      : available.includes('manual_pos')
        ? 'manual_pos'
        : available[0];
  const offline = !online;

  const currentLast = menu.items.find((v: any) => v.id === last?.entry.outletMenuItemId);
  const { tabs, active } = sections(menu, selection);
  function changeMenu(v: Section) {
    pick(v);
    filter('*');
    lowOnly(false);
    search('');
  }
  const displayed = menu.items.filter((i: any) => sectionOf(i) === active);
  const items = displayed.filter(
    (r: any) =>
      (category === '@saved'
        ? savedIds.includes(r.id)
        : category === '@popular'
          ? favourites.includes(r.id)
          : category === '@recent'
            ? recent.includes(r.id)
            : category === '*' || r.category?.name === category) &&
      (!low || isLow(r)) &&
      [r.name, r.sku].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  );
  if (category === '@popular')
    items.sort((a: any, b: any) => favourites.indexOf(a.id) - favourites.indexOf(b.id));
  if (category === '@recent')
    items.sort((a: any, b: any) => recent.indexOf(a.id) - recent.indexOf(b.id));
  const categories = [
    ...new Set<string>(displayed.map((r: any) => r.category?.name).filter(Boolean)),
  ];
  const reset = () => {
    waive(null);
    setUnits('1');
    quote(null);
    review(false);
    update([]);
    who('');
  };
  async function verify() {
    if (!charge.valid || !estimate) throw Error('Review the service charge and menu');
    const requestId = randomUUID();
    const draft = {
      ...charge.input,
      pricingRevision: menu.pricingRevision,
      outletId: o.id,
      destination: kind === 'pickup' ? { kind } : { kind, id },
      items: cart.map((l) => l.entry),
    };
    if (offline && (!localMethod(selected) || draft.waiverReason))
      throw Error('Reconnect to verify this order');
    const totals = offline
      ? estimate
      : await client.api(orders + '/review', {
          ...draft,
          payment:
            selected === 'room_charge'
              ? { method: selected, guestName: guest, checkoutId: requestId }
              : { method: selected },
        });
    quote({
      totals,
      feeNote,
      offline,
      body: {
        ...draft,
        payment:
          selected === 'room_charge'
            ? { method: selected, verification: totals.verification }
            : { method: selected },
        requestId,
        expectedTotalMinor: Number(totals.total),
      },
    });
  }
  async function place() {
    const body = attempt.body;
    if (body.outletId !== o.id) throw Error('Check selected outlet');
    wait(true);
    try {
      if (!unresolved && !available.includes(body.payment.method))
        throw Error('Payment availability changed. Review the order again.');
      if (online) {
        client.save(o, 'placing', attempt);
        uncertain(true);
        try {
          const r = await client.api(orders, body);
          if (!r?.number) throw Error('Awaiting order confirmation');
          if (!unresolved && cart.length && !cart.some((l) => l.entry.notes))
            client.save(o, 'repeat-basket', cart);
          client.save(
            o,
            'sales-history',
            recordSales(
              client.read(o, 'sales-history') ?? [],
              cart.map((l) => l.entry.outletMenuItemId),
            ),
          );
          r.breakdown = breakdown;
          client.finishOrder(o, r);
          uncertain(false);
          setReceipt(r);
          reset();
          return;
        } catch (e) {
          if (e instanceof Failure && e.status < 500 && ![408, 429].includes(e.status)) {
            if (!unresolved) {
              client.save(o, 'placing');
              uncertain(false);
            }
            throw e;
          }
          if (body.waiverReason || !localMethod(body.payment.method))
            throw Error('Connection interrupted. Retry this same order to check its status.', {
              cause: e,
            });
        }
      }
      if (body.waiverReason || !localMethod(body.payment.method))
        throw Error('Reconnect to place this order');
      client.enqueue(o, {
        body,
        totals: attempt.totals,
        label,
        lines: cart.map((l) => {
          const product = menu.items.find((v: any) => v.id === l.entry.outletMenuItemId);
          return {
            ...l,
            allergens: product?.allergenTags,
            route:
              product?.kitchenStation === 'bar' ||
              (product?.kitchenStation !== 'kitchen' && sectionOf(product || {}) === 'drinks')
                ? 'bar'
                : 'kitchen',
          };
        }),
        summary: cart.map((l) => l.entry.quantity + ' × ' + l.name).join(', '),
        currency,
      });
      client.finishOrder(o);
      uncertain(false);
      reset();
      Alert.alert(
        'Saved on this device',
        'The kitchen will receive the order after the server confirms it. Keep this outlet selected to sync.',
      );
      if (online) void client.sync(o);
    } finally {
      wait(false);
    }
  }
  const paused = menu.paused || !o.isAcceptingOrders;
  const destination = name(o) + ' · ' + (label ?? 'Choose a destination');
  const drinkBackground = night ? '#30464c' : undefined;
  const menuBackground = active === 'drinks' ? drinkBackground : undefined;
  const photo = (r: any) => productPhoto(r?.imageUrl, offline);
  function lookup(text: string) {
    const hit = resolveScan(
      menu.items as { sku: string; id: string; name: string; barcodes?: ScanLink[] }[],
      text,
    );
    if (online && text.length <= 64 && retailCode(text))
      void client
        .api('/staff/sku/' + o.propertyId, {
          action: 'scan',
          outlet: o.id,
          code: text,
          result: hit ? 'matched' : 'unknown',
        })
        .catch(() => {});
    return hit;
  }
  function sale(hit: NonNullable<ReturnType<typeof lookup>>) {
    const alt = hit.alternative;
    if (alt)
      return Alert.alert('Choose a selling unit', hit.label, [
        { text: hit.item.name, onPress: () => quick({ ...hit.item, scanLinkId: hit.scanLinkId }) },
        { text: alt.name, onPress: () => quick({ ...alt, scanLinkId: hit.scanLinkId }) },
        { text: 'Cancel', style: 'cancel' },
      ]);
    if (
      hit.units > 1 &&
      ((hit.item as any).modifierGroups?.length || (hit.item as any).allergenTags?.length)
    )
      return Alert.alert('Review this product manually before selling a pack.');
    quick({ ...hit.item, scanLinkId: hit.scanLinkId }, hit.units);
  }
  function quick(r: any, units = 1) {
    if (sectionOf(r) !== active) changeMenu(sectionOf(r));
    if (r.serviceType) return edit(r);
    if (r.modifierGroups?.some((g: any) => g.min > 0) || r.allergenTags?.length) return edit(r);
    try {
      const addition = buildLine(r, {}, units, '');
      record(addition);
      update((old) => {
        const match = old.find(
          (l) =>
            l.entry.outletMenuItemId === r.id &&
            l.entry.scanLinkId === r.scanLinkId &&
            !l.entry.notes &&
            !l.options &&
            l.entry.quantity + units <= 99 &&
            addition.entry.unitPriceMinor === l.entry.unitPriceMinor,
        );
        return match
          ? old.map((l) =>
              l === match ? { ...l, entry: { ...l.entry, quantity: l.entry.quantity + units } } : l,
            )
          : [...old, addition];
      });
    } catch {
      edit(r);
    }
  }
  if (attempt)
    return (
      <Page>
        <View style={[s.card, { gap: 11 }]}>
          <View style={s.row}>
            <View style={{ backgroundColor: tint('#e9eee4'), padding: 11, borderRadius: 12 }}>
              <ReceiptText size={20} color={green} />
            </View>
            <View style={s.fill}>
              <Text style={s.h}>{t('Confirm order')}</Text>
              <Text style={s.small}>
                {count} {count === 1 ? 'item' : 'items'}
              </Text>
            </View>
          </View>
          <View style={s.row}>
            <MapPin size={16} color={green} />
            <Text style={[s.text, s.fill]}>{destination}</Text>
          </View>
          {cart.map((l, i) => {
            const product = menu.items.find((r: any) => r.id === l.entry.outletMenuItemId);
            const uri = photo(product);
            return (
              <View
                style={[
                  s.row,
                  { borderBottomColor: line, borderBottomWidth: 1, paddingVertical: 13 },
                ]}
                key={i}
              >
                {!!uri && (
                  <Image
                    resizeMode="contain"
                    style={{
                      width: 50,
                      height: 50,
                      borderRadius: 12,
                      backgroundColor:
                        sectionOf(product) === 'drinks' ? drinkBackground : undefined,
                    }}
                    source={{ uri }}
                  />
                )}
                <View style={s.fill}>
                  <Text style={s.text}>
                    {l.entry.quantity} × {l.name}
                  </Text>
                  {!!(l.options || l.entry.notes) && (
                    <Text style={s.small}>
                      {l.options} {l.entry.notes}
                    </Text>
                  )}
                </View>
                <Text style={s.text}>
                  {money(l.entry.quantity * l.entry.unitPriceMinor, currency)}
                </Text>
              </View>
            );
          })}
          <View>
            {[
              ['Items', 'itemsSubtotal'],
              ['VAT included', 'ofWhichVat'],
              ['Service charge', 'serviceCharge'],
              ['Total due', 'total'],
            ].map(([t, k]) => {
              const total = k === 'total';
              return (
                <View
                  style={[
                    s.row,
                    { paddingVertical: 9, borderBottomWidth: total ? 0 : 1, borderColor: line },
                  ]}
                  key={k}
                >
                  <Text style={[total ? s.h : s.text, s.fill]}>{t}</Text>
                  <Text style={total ? s.h : s.text}>{money(attempt.totals[k!], currency)}</Text>
                </View>
              );
            })}
          </View>
          <Text style={s.text}>
            {attempt.feeNote ? attempt.feeNote + ' · ' : ''}
            {methods[attempt.body.payment.method]} · Taken by {client.user.name}
          </Text>
          {!busy && !unresolved && online && <OwnerRequest attempt={attempt} done={reset} />}
          <View style={s.row}>
            {unresolved && (
              <Text style={{ color: red }}>
                Confirmation is outstanding. Check the original order before taking another payment.
              </Text>
            )}
            <Button
              flex
              light
              disabled={busy || unresolved}
              title="Edit order"
              onPress={() => quote(null)}
            />
            <Button
              flex
              title={
                unresolved ? 'Check original request' : online ? 'Place order' : 'Save unpaid order'
              }
              onPress={place}
              disabled={
                unresolved
                  ? !online
                  : paused ||
                    !label ||
                    (!online &&
                      (!!attempt.body.waiverReason || !localMethod(attempt.body.payment.method)))
              }
            />
          </View>
          {unresolved && (
            <Button
              light
              disabled={!online || busy}
              title="Resolve manually"
              onPress={() =>
                Alert.alert(
                  'Have you checked the order register?',
                  'Only clear this request after confirming its outcome with the cashier. Clearing it will discard the local basket and will not cancel an existing order or payment.',
                  [
                    { text: 'Keep checking', style: 'cancel' },
                    {
                      text: 'I verified the outcome',
                      style: 'destructive',
                      onPress: () => {
                        client.finishOrder(o);
                        uncertain(false);
                        reset();
                      },
                    },
                  ],
                )
              }
            />
          )}
        </View>
      </Page>
    );
  async function resumeClaim(pending: { id: string; cart: Line[]; units?: string }) {
    if (cartNow.current.length) return;
    try {
      await client.api(outletPath + '/basket/' + pending.id, {});
    } catch (e) {
      if (e instanceof Failure && e.status === 403) {
        client.save(o, 'claim-pending');
        refresh();
      }
      throw e;
    }
    if (cartNow.current.length) return;
    client.restoreClaim(o, pending.cart, pending.units);
    setUnits(pending.units ?? '1');
    update(pending.cart);
    select('pickup');
    pay('');
    who('');
    display(false);
    configure(true);
  }
  const holdActions = (
    <View style={s.row}>
      <Button
        small
        light
        title="Hold order"
        disabled={!cart.length || !!attempt || busy || unresolved || held().length >= 20}
        onPress={() => {
          client.save(o, 'held', [...held(), { at: Date.now(), cart, dest, method, units }]);
          client.save(o, 'draft');
          update([]);
          select('pickup');
          pay('');
          who('');
        }}
      />
      <Button
        small
        light
        title={t('Held orders') + ' · ' + held().length}
        onPress={() => display(true)}
      />
    </View>
  );
  function favourite(r: any) {
    const active = savedIds.includes(r.id);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={t(active ? 'Remove favourite' : 'Add favourite') + ' ' + r.name}
        onPress={() => star(r.id)}
        style={{ alignItems: 'center', justifyContent: 'center', width: 44, height: 44 }}
      >
        <View style={{ backgroundColor: surface, borderRadius: 18, padding: 7 }}>
          <Star
            color={active ? '#885714' : green}
            fill={active ? '#f4c253' : 'transparent'}
            size={18}
          />
        </View>
      </Pressable>
    );
  }
  return (
    <>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <View style={s.fill}>
          <Rows
            dense={dense}
            columns={columns}
            data={items}
            header={
              <>
                {status}
                <Outbox />
                {!count &&
                  Array.from(cardList.values()).map((r) => (
                    <Button
                      light
                      key={r.id}
                      disabled={!online}
                      title={[
                        'Resume payment',
                        r.number,
                        r.destination,
                        money(r.totalMinor, r.currency),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      onPress={() => setReceipt(r)}
                    />
                  ))}
                {dense ? (
                  <View style={[s.row, { gap: 5 }]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('Edit order details')}
                      onPress={() => configure(true)}
                      style={[
                        s.fill,
                        { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 6 },
                      ]}
                    >
                      <Pencil size={15} color={green} />
                      <View style={s.fill}>
                        <Text numberOfLines={1} style={[s.text, { fontFamily: 'Bold' }]}>
                          {destination}
                        </Text>
                        <Text numberOfLines={1} style={s.small}>
                          {t(
                            paused
                              ? 'Orders paused'
                              : (methods[selected ?? ''] ?? 'No payment available'),
                          )}
                        </Text>
                      </View>
                    </Pressable>
                    <Button
                      small
                      light
                      title={compact ? 'Grid' : 'Compact'}
                      onPress={() => {
                        client.save(o, 'compact', !compact);
                        setCompact(!compact);
                      }}
                    />
                  </View>
                ) : (
                  <>
                    <View style={s.row}>
                      <Text style={[s.title, s.fill]}>{t('New order')}</Text>
                      <Pressable
                        accessibilityLabel={t(compact ? 'Grid view' : 'Compact view')}
                        accessibilityRole="button"
                        style={[
                          s.row,
                          {
                            minHeight: 44,
                            paddingHorizontal: 12,
                            borderRadius: 14,
                            backgroundColor: surface,
                          },
                        ]}
                        onPress={() => {
                          client.save(o, 'compact', !compact);
                          setCompact(!compact);
                        }}
                      >
                        {compact ? (
                          <LayoutGrid size={18} color={green} />
                        ) : (
                          <List size={18} color={green} />
                        )}
                        <Text style={s.small}>{t(compact ? 'Grid' : 'Compact')}</Text>
                      </Pressable>
                    </View>
                    <View
                      style={[
                        s.row,
                        {
                          borderRadius: 19,
                          overflow: 'hidden',
                          backgroundColor: '#10232f',
                          padding: 15,
                          minHeight: 80,
                          gap: 12,
                        },
                      ]}
                    >
                      <View
                        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
                        pointerEvents="none"
                      >
                        <Svg width="100%" height="100%">
                          <Defs>
                            <LinearGradient id="forest">
                              <Stop offset="0" stopColor="#10232f" />
                              <Stop offset="1" stopColor="#1e493e" />
                            </LinearGradient>
                          </Defs>
                          <Rect width="100%" height="100%" fill="url(#forest)" />
                        </Svg>
                      </View>
                      <Svg
                        width={225}
                        height={110}
                        style={{ position: 'absolute', right: -20 }}
                        viewBox="0 0 280 110"
                      >
                        {Array.from({ length: 30 }, (_, i) => (
                          <Path
                            key={i}
                            d="M0 128C118 122 67 -29 205 6Q262 23 297 -38"
                            fill="none"
                            stroke="#ffe0a2"
                            strokeWidth={0.75}
                            opacity={0.24}
                            transform={'translate(' + (i - 5) * 5 + ' ' + (i - 5) * 3 + ')'}
                          />
                        ))}
                      </Svg>
                      <View style={{ padding: 11, borderRadius: 14, backgroundColor: '#ffffff22' }}>
                        <MapPin size={20} color={gold} />
                      </View>
                      <View style={s.fill}>
                        <Text
                          style={[s.text, { color: 'white', fontFamily: 'Bold', fontSize: 15 }]}
                        >
                          {destination}
                        </Text>
                        <Text style={[s.small, { color: 'white' }]}>
                          {t(
                            paused
                              ? 'Orders paused'
                              : (methods[selected ?? ''] ?? 'No payment available'),
                          )}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Edit order details"
                        style={[
                          s.row,
                          {
                            gap: 5,
                            backgroundColor: surface,
                            paddingHorizontal: 13,
                            minHeight: 40,
                            borderRadius: 25,
                          },
                        ]}
                        onPress={() => configure(true)}
                      >
                        <Pencil size={14} color={ink} />
                        <Text style={s.text}>Edit</Text>
                      </Pressable>
                    </View>
                  </>
                )}
                {!dense && holdActions}
                {holding && (
                  <Sheet title="Held orders" close={() => display(false)}>
                    <Text style={s.small}>
                      Saved for eight hours on this device for your account and outlet. Hold the
                      current order before resuming another. Recheck prices and the destination.
                    </Text>
                    {online && (
                      <>
                        <Text style={s.h}>Shared at this outlet</Text>
                        <Text style={s.small}>
                          Items only. Confirm the guest, destination and payment again.
                        </Text>
                        {shares.status}
                        {shares.data?.map((offer: any) => (
                          <View key={offer.id} style={s.card}>
                            <Text style={s.cap}>
                              {new Date(offer.at).toLocaleTimeString(formats())} ·{' '}
                              {offer.id.slice(0, 6)}
                            </Text>
                            {offer.lines.map((l: any, i: number) => (
                              <Text key={i} style={s.text}>
                                {l.quantity} ×{' '}
                                {menu.items.find((r: any) => r.id === l.outletMenuItemId)?.name ??
                                  'Unavailable'}
                              </Text>
                            ))}
                            <Button
                              title="Claim basket"
                              disabled={!!cart.length || !!attempt || busy || unresolved}
                              onPress={async () => {
                                const latest = await client.api(
                                  orders + '/outlets/' + o.id + '?posMenus=1',
                                );
                                const next = restoreTransfer(latest.items, offer.lines);
                                if (!next || cartNow.current.length)
                                  throw Error('Check prices, availability and selections');
                                if (client.read(o, 'claim-pending'))
                                  throw Error('Recover interrupted claim');
                                const pending = {
                                  id: offer.id,
                                  cart: next,
                                  units: String(offer.serviceUnits ?? 1),
                                };
                                client.save(o, 'claim-pending', pending);
                                await resumeClaim(pending);
                              }}
                            />
                          </View>
                        ))}
                        {!!client.read(o, 'claim-pending') && (
                          <Button
                            light
                            title="Recover interrupted claim"
                            disabled={!!cart.length || !!attempt || busy || unresolved}
                            onPress={() => resumeClaim(client.read(o, 'claim-pending'))}
                          />
                        )}
                      </>
                    )}
                    {held().map((h) => (
                      <View key={h.at} style={s.card}>
                        <Text style={s.h}>
                          {dests.find((i) => i.id === h.dest)?.name ?? h.dest} ·{' '}
                          {new Date(h.at).toLocaleTimeString(formats())}
                        </Text>
                        {h.cart.map((line, i) => (
                          <Text key={i} style={s.text}>
                            {line.entry.quantity} × {line.name}
                          </Text>
                        ))}
                        <View style={s.row}>
                          {online && (
                            <Button
                              small
                              light
                              title="Share with outlet"
                              disabled={h.cart.some((l) => !!l.entry.notes)}
                              onPress={async () => {
                                const key = 'offering:' + h.at;
                                const id = client.read(o, key) ?? randomUUID();
                                client.save(o, key, id);
                                const shared = await client.api(outletPath + '/basket', {
                                  id,
                                  ...(h.units && Number(h.units) > 0
                                    ? { serviceUnits: Number(h.units) }
                                    : {}),
                                  lines: h.cart.map(({ entry: { notes: _, ...v } }) => v),
                                });
                                client.save(
                                  o,
                                  'held',
                                  held().filter((r) => r.at !== h.at),
                                );
                                client.save(o, key);
                                display(false);
                                if (shared.qr) showHandoff(shared.qr);
                                else Alert.alert('Shared at this outlet', id.slice(0, 6));
                              }}
                            />
                          )}
                          <Button
                            small
                            title="Resume"
                            disabled={
                              !!cart.length ||
                              !!attempt ||
                              busy ||
                              unresolved ||
                              !!client.read(o, 'offering:' + h.at)
                            }
                            onPress={() => {
                              const list = held();
                              if (!list.some((row) => row.at === h.at))
                                throw Error('This order has expired.');
                              client.save(o, 'draft', {
                                cart: h.cart,
                                units: h.units,
                                dest: h.dest,
                                method: h.method,
                              });
                              client.save(
                                o,
                                'held',
                                list.filter((row) => row.at !== h.at),
                              );
                              update(h.cart);
                              setUnits(h.units ?? '1');
                              select(h.dest);
                              pay(h.method);
                              display(false);
                            }}
                          />
                          <Button
                            small
                            light
                            danger
                            title="Discard"
                            onPress={() =>
                              Alert.alert('Discard this held order?', 'This cannot be undone.', [
                                { text: 'Cancel' },
                                {
                                  text: 'Discard',
                                  style: 'destructive',
                                  onPress: () => {
                                    client.save(
                                      o,
                                      'held',
                                      held().filter((row) => row.at !== h.at),
                                    );
                                    display(false);
                                  },
                                },
                              ])
                            }
                          />
                        </View>
                      </View>
                    ))}
                  </Sheet>
                )}
                {details && (
                  <Sheet title="Order details" close={() => configure(false)}>
                    <Button
                      light
                      title={'Outlet · ' + name(o)}
                      onPress={() => {
                        configure(false);
                        selectOutlet();
                      }}
                    />
                    <Choice label="Serve at" items={dests} value={dest} set={select} />
                    {online && menu.tables.length > 0 && (
                      <View style={s.card}>
                        <Text style={s.cap}>Tables · open checks</Text>
                        {checks.status}
                        {(checks.data || floor.data) && (
                          <View style={s.row}>
                            {dests
                              .filter((d) => d.id.startsWith('table/'))
                              .map((d) => {
                                const active = checks.data?.some(
                                  (r: any) => 'table/' + r.tableId === d.id,
                                );
                                const n = floor.data?.tables?.[d.id.slice(6)] ?? 0;
                                const selected = dest === d.id;
                                const state = active
                                  ? t('Open check')
                                  : n
                                    ? t('Active orders')
                                    : floor.data
                                      ? t('No active orders')
                                      : '—';
                                return (
                                  <Pressable
                                    key={d.id}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected }}
                                    accessibilityLabel={d.name + ' · ' + state + ' · ' + n}
                                    onPress={() => select(d.id)}
                                    style={({ pressed }) => ({
                                      flexGrow: 1,
                                      flexBasis: width > 700 ? '22%' : '43%',
                                      minWidth: 108,
                                      minHeight: 76,
                                      gap: 5,
                                      padding: 12,
                                      borderRadius: 14,
                                      borderWidth: selected ? 2 : 1,
                                      borderColor: selected ? green : line,
                                      backgroundColor: selected
                                        ? tint('#d2ebdc')
                                        : active || n
                                          ? tint('#f9eacb')
                                          : surface,
                                      opacity: pressed ? 0.7 : 1,
                                    })}
                                  >
                                    <View style={s.row}>
                                      <Text style={[s.text, s.fill]}>{d.name}</Text>
                                      {selected && <CheckCircle2 color={green} size={18} />}
                                    </View>
                                    <Text style={s.small}>
                                      {state}
                                      {floor.data ? ' · ' + n : ''}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                          </View>
                        )}
                      </View>
                    )}
                    {method && !selected && (
                      <Text style={{ color: red }}>
                        Payment option unavailable. Select another method to continue.
                      </Text>
                    )}
                    <Choice
                      label="Payment"
                      value={selected ?? ''}
                      set={pay}
                      items={available.map((id) => ({ id, name: t(methods[id]!) }))}
                    />
                    {selected === 'room_charge' && (
                      <Field label="Registered guest name" value={guest} onChangeText={who} />
                    )}
                    <Button title="Done" onPress={() => configure(false)} />
                  </Sheet>
                )}
                <View
                  onTouchStart={(e) => {
                    touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
                  }}
                  onTouchEnd={(e) => {
                    const dx = e.nativeEvent.pageX - touch.current.x,
                      dy = e.nativeEvent.pageY - touch.current.y;
                    if (active && Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 2) {
                      const next = tabs[tabs.indexOf(active) + (dx < 0 ? 1 : -1)];
                      if (next) changeMenu(next);
                    }
                  }}
                  style={s.row}
                >
                  {tabs.map((id) => (
                    <View key={id} style={s.fill}>
                      <Button
                        small
                        light={active !== id}
                        title={menuLabels[id]}
                        onPress={() => changeMenu(id)}
                      />
                    </View>
                  ))}
                </View>
                {active === 'services' && (
                  <View style={s.card}>
                    <Text style={s.cap}>Complimentary requests</Text>
                    <View style={[s.row, { flexWrap: 'wrap' }]}>
                      {[
                        ['housekeeping', 'Housekeeping'],
                        ['bill', 'Request bill'],
                        ['waiter', 'Call staff'],
                        ['housekeeping', 'Maintenance'],
                        ['housekeeping', 'Laundry inquiry'],
                      ].map(([serviceType, name]) => (
                        <Button
                          small
                          light
                          key={name}
                          disabled={paused || !online}
                          title={name!}
                          onPress={() => edit({ name, serviceType, id: null, priceMinor: 0 })}
                        />
                      ))}
                    </View>
                  </View>
                )}
                <View style={dense ? [s.row, { gap: 5 }] : s.col}>
                  <View style={[s.input, s.row, dense && { flex: 1 }]}>
                    <Search color={muted} size={19} />
                    <TextInput
                      style={[s.text, s.fill, { minHeight: 45, fontSize: 16 }]}
                      ref={searchField}
                      blurOnSubmit={false}
                      autoCorrect={false}
                      returnKeyType="search"
                      onSubmitEditing={() => {
                        const product = lookup(q);
                        if (!paused && product) {
                          sale(product);
                          search('');
                        }
                      }}
                      accessibilityLabel={t('Search the menu')}
                      placeholder={t('Search the menu')}
                      placeholderTextColor={muted}
                      value={q}
                      onChangeText={(v) => {
                        search(v);
                      }}
                    />
                  </View>
                  <View style={s.row}>
                    <Button
                      small
                      light
                      title="Scan SKU"
                      disabled={paused}
                      onPress={async () => {
                        if (!camera?.granted && !(await requestCamera()).granted)
                          return Alert.alert('Camera permission required');
                        captured.current = false;
                        announce('');
                        lastCode.current = { value: '', at: 0 };
                        scanning(true);
                      }}
                    />
                    <Button
                      small
                      light={!low}
                      title={'Low stock · ' + displayed.filter((r: any) => isLow(r)).length}
                      onPress={() => lowOnly(!low)}
                    />
                  </View>
                </View>
                {low && (
                  <View style={s.row}>
                    {[2, 5, 10].map((v) => (
                      <Button
                        small
                        key={v}
                        title={'≤ ' + v}
                        light={threshold !== v}
                        onPress={() => {
                          client.save(o, 'stock-alert', v);
                          stockAt(v);
                        }}
                      />
                    ))}
                  </View>
                )}
                {scan && (
                  <Sheet title="Scan SKU" close={() => scanning(false)}>
                    <View style={s.row}>
                      <Button
                        small
                        light={!continuous}
                        title={continuous ? 'Continuous scanning on' : 'Scan one at a time'}
                        onPress={() => cycle(!continuous)}
                      />
                      <Button small title="Done" onPress={() => scanning(false)} />
                    </View>
                    <Text style={s.small}>
                      {lastScan} · {count} in basket
                    </Text>
                    {continuous && (
                      <Button
                        small
                        light
                        title="Allow same SKU again"
                        onPress={() => {
                          lastCode.current = { value: '', at: 0 };
                          announce('Ready');
                        }}
                      />
                    )}
                    <CameraView
                      style={{ height: 320 }}
                      barcodeScannerSettings={{
                        barcodeTypes: [
                          'ean13',
                          'ean8',
                          'upc_a',
                          'upc_e',
                          'code128',
                          'code39',
                          'qr',
                        ],
                      }}
                      onBarcodeScanned={({ data: raw, type }) => {
                        const data = type === 'upc_e' ? expandUpce(raw) : raw;
                        if (captured.current) return;
                        const code = data.trim().toLowerCase();
                        if (/^hotelqr-basket:[a-f0-9-]{36}$/.test(code)) {
                          captured.current = true;
                          scanning(false);
                          if (!online || cart.length || unresolved || attempt || busy)
                            return Alert.alert('Connect and hold your current order first');
                          const id = code.slice(15);
                          void client
                            .api(outletPath + '/basket')
                            .then(async (list: any[]) => {
                              const offer = list.find((r) => r.id === id);
                              if (!offer) throw Error('Basket unavailable at this outlet');
                              const latest = await client.api(
                                orders + '/outlets/' + o.id + '?posMenus=1',
                              );
                              const next = restoreTransfer(latest.items, offer.lines);
                              if (
                                !next ||
                                cartNow.current.length ||
                                client.read(o, 'claim-pending')
                              )
                                throw Error('Check prices, availability and pending claims');
                              Alert.alert(
                                'Claim basket',
                                next.map((l) => l.entry.quantity + ' × ' + l.name).join('\n'),
                                [
                                  { text: 'Cancel' },
                                  {
                                    text: 'Claim basket',
                                    onPress: () => {
                                      if (cartNow.current.length) return;
                                      const pending = {
                                        id,
                                        cart: next,
                                        units: String(offer.serviceUnits ?? 1),
                                      };
                                      client.save(o, 'claim-pending', pending);
                                      void resumeClaim(pending).catch((e) =>
                                        Alert.alert(message(e)),
                                      );
                                    },
                                  },
                                ],
                              );
                            })
                            .catch((e: unknown) => Alert.alert(message(e)));
                          return;
                        }
                        if (
                          !code ||
                          lastCode.current.value === code ||
                          Date.now() - lastCode.current.at < 900
                        )
                          return;
                        lastCode.current = { value: code, at: Date.now() };
                        const found = lookup(data);
                        const hit: any = found?.item;
                        if (
                          continuous &&
                          found &&
                          !found.alternative &&
                          !paused &&
                          hit &&
                          !hit.serviceType &&
                          !hit.modifierGroups?.length &&
                          !hit.allergenTags?.length
                        ) {
                          try {
                            buildLine(hit, {}, found.units, '');
                          } catch {
                            announce('Review this item in the menu');
                            return;
                          }
                          sale(found);
                          announce('Added · ' + hit.name);
                          return;
                        }
                        captured.current = true;
                        scanning(false);
                        if (!paused && hit && found) {
                          changeMenu(sectionOf(hit));
                          if (hit.modifierGroups?.length && !found.alternative && found.units === 1)
                            edit({ ...hit, scanLinkId: found.scanLinkId });
                          else sale(found);
                        } else
                          Alert.alert(
                            'Check product',
                            'No unique match on the active outlet menu.',
                          );
                      }}
                    />
                  </Sheet>
                )}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {[
                    '*',
                    '@saved',
                    '@recent',
                    ...(favourites.length ? ['@popular'] : []),
                    ...categories,
                  ].map((id) => (
                    <Pressable
                      key={id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: category === id }}
                      style={[
                        s.row,
                        {
                          borderRadius: 24,
                          paddingHorizontal: 14,
                          gap: 6,
                          minHeight: 42,
                          backgroundColor: category === id ? green : surface,
                          borderWidth: 1,
                          borderColor: category === id ? green : line,
                        },
                      ]}
                      onPress={() => {
                        filter(id);
                      }}
                    >
                      {id === '*' && (
                        <LayoutGrid size={15} color={category === id ? 'white' : green} />
                      )}
                      <Text
                        style={[s.text, { color: category === id ? 'white' : ink, fontSize: 13 }]}
                      >
                        {id === '*'
                          ? t('All items')
                          : id === '@popular'
                            ? t('Frequently sold')
                            : id === '@saved'
                              ? t('Favourites')
                              : id === '@recent'
                                ? t('Recent')
                                : id}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>

                {category === '@recent' && !!previousCart.length && !cart.length && (
                  <Button
                    small
                    title="Repeat last basket"
                    disabled={!online || paused || unresolved}
                    onPress={async () => {
                      const latest = await client.api(orders + '/outlets/' + o.id + '?posMenus=1');
                      refresh();
                      const next = repeatBasket(latest.items, previousCart);
                      if (latest.paused || !next || cartNow.current.length)
                        throw Error('Menu or basket changed. Check items individually.');
                      update(next);
                    }}
                  />
                )}
                {category === '@recent' && currentLast && last && (
                  <Button
                    light
                    disabled={!online || paused}
                    icon={<Repeat2 color={green} size={17} />}
                    title={t('Repeat last item') + ' · ' + currentLast.name}
                    onPress={async () => {
                      const latest = await client.api(orders + '/outlets/' + o.id + '?posMenus=1');
                      const fresh = latest.items.find((i: any) => i.id === currentLast.id);
                      refresh();
                      if (!fresh || latest.paused || fresh.available === false)
                        throw Error(t('Item unavailable'));
                      const addition = repeatLine(fresh, last);
                      if (!addition) {
                        edit(fresh);
                        return;
                      }
                      record(addition);
                      update((old) => [...old, addition]);
                    }}
                  />
                )}
                {!items.length && (
                  <Text style={s.text}>
                    {t(
                      category === '@saved' && !savedIds.length
                        ? 'Star a product to save it here'
                        : 'No matching products',
                    )}
                  </Text>
                )}
              </>
            }
            render={(r) =>
              dense && !compact ? (
                <View style={[s.card, { padding: 5, gap: 2, borderRadius: 12 }]}>
                  <View style={[s.row, { gap: 3 }]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={r.name}
                      onPress={() => edit(r)}
                      style={s.fill}
                    >
                      {photo(r) ? (
                        <Image
                          style={{
                            height: photoHeight,
                            width: '100%',
                            backgroundColor: menuBackground,
                            borderRadius: 6,
                          }}
                          resizeMode="contain"
                          resizeMethod="resize"
                          fadeDuration={90}
                          source={{ uri: photo(r) }}
                        />
                      ) : (
                        <ShoppingBag color={green} size={32} />
                      )}
                    </Pressable>
                    {favourite(r)}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={r.name}
                    onPress={() => edit(r)}
                  >
                    <Text
                      numberOfLines={2}
                      style={[
                        s.text,
                        { fontFamily: 'Bold', fontSize: 13, lineHeight: 16, minHeight: 32 },
                      ]}
                    >
                      {r.name}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      t('Add') + ' ' + r.name + ' ' + money(r.priceMinor, currency)
                    }
                    disabled={paused}
                    style={[
                      s.row,
                      {
                        minHeight: 40,
                        paddingHorizontal: 5,
                        borderRadius: 8,
                        backgroundColor: green,
                        gap: 2,
                        opacity: paused ? 0.5 : 1,
                      },
                    ]}
                    onPress={() => quick(r)}
                  >
                    <Text style={[s.fill, { color: 'white', fontSize: 12, fontFamily: 'Bold' }]}>
                      {isLow(r) ? '≤ ' + threshold + ' · ' : ''}
                      {money(r.priceMinor, currency)}
                    </Text>
                    <Plus color="white" size={16} />
                  </Pressable>
                </View>
              ) : compact ? (
                <View style={[s.card, s.row, { padding: 9, gap: 5 }]}>
                  {favourite(r)}
                  <Pressable style={s.fill} accessibilityRole="button" onPress={() => edit(r)}>
                    <Text verbatim style={s.text}>
                      {r.name}
                    </Text>
                    {(isLow(r) || (r.kitchenStation && r.kitchenStation !== 'general')) && (
                      <Text style={[s.small, { paddingHorizontal: 6 }]}>
                        {isLow(r) ? '≤ ' + threshold + ' · ' : ''}
                        {r.kitchenStation}
                      </Text>
                    )}
                    <Text style={s.small}>{money(r.priceMinor, currency)}</Text>
                  </Pressable>
                  <Pressable
                    disabled={paused}
                    accessibilityLabel={t('Add') + ' ' + r.name}
                    accessibilityRole="button"
                    onPress={() => quick(r)}
                    style={{
                      backgroundColor: green,
                      borderRadius: 24,
                      padding: 12,
                      opacity: paused ? 0.4 : 1,
                    }}
                  >
                    <Plus color="white" size={20} />
                  </Pressable>
                </View>
              ) : (
                <View
                  key={r.id}
                  style={[
                    s.card,
                    {
                      flexGrow: 1,
                      padding: 0,
                      gap: 0,
                      overflow: 'hidden',
                    },
                  ]}
                >
                  <Pressable
                    accessible={false}
                    style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
                    onPress={() => edit(r)}
                  >
                    {photo(r) ? (
                      <Image
                        resizeMode={layout === 'pos' || !r.photoFit ? 'contain' : r.photoFit}
                        style={{
                          aspectRatio: 1.55,
                          width: '100%',
                          backgroundColor: menuBackground ?? cream,
                        }}
                        resizeMethod="resize"
                        fadeDuration={90}
                        source={{ uri: photo(r) }}
                      />
                    ) : (
                      <View
                        style={{
                          backgroundColor: tint('#e4ebdf'),
                          width: '100%',
                          aspectRatio: 1.55,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <ShoppingBag color={green} />
                      </View>
                    )}
                  </Pressable>
                  <View style={{ flexDirection: 'row', flexGrow: 1, paddingEnd: 3 }}>
                    <Pressable
                      accessibilityRole="button"
                      style={[s.fill, { paddingStart: 11, paddingTop: 9 }]}
                      onPress={() => edit(r)}
                    >
                      <Text
                        style={[s.text, { fontFamily: 'Bold', fontSize: 15, letterSpacing: -0.35 }]}
                      >
                        {r.name}
                      </Text>
                      {(isLow(r) || (r.kitchenStation && r.kitchenStation !== 'general')) && (
                        <Text style={s.small}>
                          {isLow(r) ? '≤ ' + threshold + ' · ' : ''}
                          {r.kitchenStation}
                        </Text>
                      )}
                    </Pressable>
                    {favourite(r)}
                  </View>
                  <View
                    style={[s.row, { paddingLeft: 11, paddingRight: 6, paddingBottom: 5, gap: 2 }]}
                  >
                    <Text
                      style={[s.text, s.fill, { color: green, fontFamily: 'Bold', fontSize: 13 }]}
                    >
                      {money(r.priceMinor, currency)}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('Add') + ' ' + r.name}
                      disabled={paused}
                      style={{ padding: 6, opacity: paused ? 0.4 : 1 }}
                      onPress={() => quick(r)}
                    >
                      <View style={{ backgroundColor: green, borderRadius: 22, padding: 7 }}>
                        <Plus color="white" size={18} />
                      </View>
                    </Pressable>
                  </View>
                </View>
              )
            }
          />
        </View>
        {wide && (
          <View style={[s.card, { width: side, marginVertical: till ? 6 : 12, marginEnd: 12 }]}>
            <Text style={s.cap}>Current ticket · {count}</Text>
            <Text style={s.h}>{destination}</Text>
            <Button small light title="Order details" onPress={() => configure(true)} />
            {dense && (
              <Text style={s.small}>
                {Math.round(width)} × {Math.round(height)} · {columns} {t('columns')} ·{' '}
                {t('Ticket')} {side}
              </Text>
            )}
            {dense && holdActions}
            <ScrollView style={s.fill}>
              {!count && <Text style={s.small}>Select products to start your order.</Text>}
              {cart.map((l, i) => (
                <View
                  key={i}
                  style={{ paddingVertical: 12, borderBottomWidth: 1, borderColor: line, gap: 6 }}
                >
                  <Text style={s.text}>
                    {l.entry.quantity} × {l.name}
                  </Text>
                  <Text style={s.small}>
                    {money(l.entry.unitPriceMinor * l.entry.quantity, currency)}
                  </Text>
                  {!!l.options && <Text style={s.small}>{l.options}</Text>}
                  {!!l.entry.notes && (
                    <Text verbatim style={s.small}>
                      {l.entry.notes}
                    </Text>
                  )}
                  {!busy && !unresolved && (
                    <Counter
                      n={l.entry.quantity}
                      min={1}
                      set={(quantity) =>
                        update(
                          cart.map((item, k) =>
                            k === i ? { ...item, entry: { ...item.entry, quantity } } : item,
                          ),
                        )
                      }
                    />
                  )}
                  <Button
                    light
                    small
                    title="Remove"
                    disabled={busy || unresolved}
                    onPress={() => update(cart.filter((_, index) => index !== i))}
                  />
                </View>
              ))}
            </ScrollView>
            {height >= 680 && count > 0 && !busy && !unresolved && (
              <Choice
                label="Payment"
                value={selected ?? ''}
                set={pay}
                items={available.map((id) => ({ id, name: t(methods[id]!) }))}
              />
            )}
            <Text style={s.small}>{breakdown}</Text>
            <Text style={s.cap}>Total due</Text>
            <Text style={s.title}>{amount}</Text>
            <Button
              title="Review order"
              disabled={!count || unresolved || busy}
              onPress={() => review(true)}
            />
          </View>
        )}
      </View>
      {!!handoff && (
        <Sheet title="Shared basket" close={() => showHandoff('')}>
          <Image
            style={{ width: 220, height: 220, alignSelf: 'center' }}
            source={{ uri: handoff }}
          />
          <Text style={s.text}>
            Scan with Scan SKU on another device at this outlet. Claim once within eight hours.
          </Text>
        </Sheet>
      )}
      {item?.serviceType && Number(item.priceMinor) === 0 ? (
        <Request
          key={item.id ?? item.name}
          item={item}
          dest={dest}
          choices={dests.slice(1)}
          close={() => edit(null)}
        />
      ) : (
        item && (
          <Editor
            item={item}
            currency={currency}
            close={() => edit(null)}
            add={(l) => {
              if (paused) return;
              record(l);
              update([...cart, l]);
              edit(null);
            }}
          />
        )
      )}
      {confirm && (
        <Sheet
          title={name(o) + ' · ' + label}
          close={() => {
            if (!busy) {
              review(false);
              quote(null);
            }
          }}
        >
          {cart.map((l, i) => (
            <View key={i} style={s.card}>
              <Text style={s.text}>
                {l.entry.quantity} × {l.name} ·{' '}
                {money(l.entry.quantity * l.entry.unitPriceMinor, currency)}
              </Text>
              {!!(l.options || l.entry.notes) && (
                <Text style={s.small}>
                  {l.options} {l.entry.notes}
                </Text>
              )}
              <Counter
                n={l.entry.quantity}
                set={(n) => {
                  if (n)
                    update(
                      cart.map((r, j) =>
                        i === j ? { ...r, entry: { ...r.entry, quantity: n } } : r,
                      ),
                    );
                  else {
                    update(cart.filter((_, j) => j !== i));
                    if (cart.length === 1) review(false);
                  }
                }}
              />
            </View>
          ))}
          <Choice
            label="Payment"
            value={selected ?? ''}
            set={pay}
            items={available.map((id) => ({ id, name: t(methods[id]!) }))}
          />
          {selected === 'room_charge' && (
            <Field label="Registered guest name" value={guest} onChangeText={who} />
          )}
          <Charge
            value={charge}
            count={units}
            setCount={setUnits}
            reason={exemption}
            waive={waive}
            currency={currency}
          />
          {charge.unavailable && <Text style={s.text}>Review unavailable items</Text>}
          <Text style={s.small}>{breakdown}</Text>
          <Text style={s.h}>
            {t('Total due')} · {amount}
          </Text>
          {!!NativeModules.HotelPrinter?.customerDisplay && (
            <Button
              light
              small
              title={presenting ? 'Hide customer display' : 'Show customer display'}
              onPress={() => present(!presenting)}
            />
          )}
          <Button
            title={selected ? 'Review total' : 'No payment available'}
            disabled={
              !charge.valid ||
              !estimate ||
              !selected ||
              !label ||
              menu.paused ||
              !o.isAcceptingOrders
            }
            onPress={verify}
          />
        </Sheet>
      )}
    </>
  );
}

import { splitCheckout } from './printing';

function Request({
  item,
  dest,
  choices,
  close,
}: {
  item: any;
  dest: string;
  choices: { id: string; name: string }[];
  close: () => void;
}) {
  const { client, o, online, refresh } = useWork();
  const [target, setTarget] = useState(dest === 'pickup' ? '' : dest),
    [details, setDetails] = useState(''),
    [quantity, count] = useState('1'),
    [when, setTime] = useState(''),
    [busy, setBusy] = useState(false);
  const [requestId] = useState(() => randomUUID());
  const sending = React.useRef(false);
  return (
    <Sheet
      title={item.name}
      close={() => {
        if (!busy) close();
      }}
    >
      <Text style={s.text}>This request goes to the service team. No charge will be added.</Text>
      <Choice label="Room or table" items={choices} value={target} set={setTarget} />
      {item.serviceType === 'towels' && (
        <Field
          label="Towels (1–10)"
          keyboardType="number-pad"
          value={quantity}
          onChangeText={count}
        />
      )}
      <Field
        label="Request details"
        value={details}
        onChangeText={setDetails}
        maxLength={950}
        multiline
      />
      <Field
        label={
          item.serviceType === 'spa' ? 'Preferred time · device time' : 'Preferred time · optional'
        }
        placeholder="YYYY-MM-DD HH:mm"
        value={when}
        onChangeText={setTime}
      />
      <Button
        title={online ? 'Send request' : 'Queue request offline'}
        disabled={busy || !target}
        onPress={async () => {
          if (sending.current) return;
          const prefix =
            item.name === 'Maintenance'
              ? '[Maintenance] '
              : item.name === 'Laundry inquiry'
                ? '[Laundry] '
                : '';
          if (prefix && !details.trim()) throw Error('Enter request details');
          const body = requestBody(
            ['maintenance', 'laundry'].includes(item.serviceType)
              ? 'housekeeping'
              : item.serviceType,
            target,
            prefix + details,
            quantity,
            when,
          );
          if (!online) {
            client.save(o, 'service-draft:' + requestId, {
              label: item.name,
              body: { requestId, itemId: item.id, ...body },
            });
            client.onChange();
            close();
            Alert.alert(
              'Queued offline',
              'Keep this account signed in. Check Sync centre before leaving the shift.',
            );
            return;
          }
          sending.current = true;
          setBusy(true);
          try {
            await client.api(orders + '/outlets/' + o.id + '/service-requests', {
              requestId,
              itemId: item.id,
              ...body,
            });
            refresh();
            close();
            Alert.alert('Request sent');
          } finally {
            sending.current = false;
            setBusy(false);
          }
        }}
      />
    </Sheet>
  );
}
