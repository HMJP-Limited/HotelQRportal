import { useLanguage } from './locale';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  TextInput,
  View,
  Image,
  Text,
  Pressable,
  Linking,
  useWindowDimensions,
} from 'react-native';
import {
  Pencil,
  Search,
  LayoutGrid,
  MapPin,
  ReceiptText,
  ScanLine,
  ShoppingBag,
  Plus,
  CheckCircle2,
} from 'lucide-react-native';
import Svg, { Path, Rect, LinearGradient, Stop, Defs } from 'react-native-svg';
import { CameraView, useCameraPermissions } from 'expo-camera';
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
import { orders, origin, Failure, message } from './client';
import { buildLine, cash, orderTotals } from './policy';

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
function Editor({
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
          <Text style={s.h}>{g.name}</Text>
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
      <Text style={s.h}>{receipt.number}</Text>
      <Text style={s.title}>{money(receipt.totalMinor, receipt.currency)}</Text>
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
            onPress={async () => {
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
          <Button
            light
            title="Retry original order"
            disabled={!online || job.expired}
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
  const { client, o, online, dirty, setBasket, selectOutlet } = useWork();
  const [details, configure] = useState(false);
  const [saved] = useState(() => client.read(o, 'draft'));
  const [unresolved, uncertain] = useState(() => !!client.read(o, 'placing'));
  const [dest, select] = useState<string>(saved?.dest ?? 'pickup'),
    [method, pay] = useState<string>(saved?.method ?? ''),
    [guest, who] = useState('');
  const [cart, update] = useState<Line[]>(saved?.cart ?? []),
    [item, edit] = useState<any>(),
    [q, search] = useState(''),
    [category, filter] = useState('*'),
    [limit, more] = useState(20);
  const [confirm, review] = useState(false),
    [attempt, quote] = useState<any>(() => client.read(o, 'placing')),
    [receipt, setReceipt] = useState<any>(() => client.read(o, 'receipt')),
    [scan, show] = useState(false),
    [camera, ask] = useCameraPermissions();
  const [busy, wait] = useState(false);
  const { width } = useWindowDimensions();
  const { data: menu, status } = useFeed(orders + '/outlets/' + o.id);
  useEffect(() => {
    client.save(o, 'draft', cart.length ? { cart, dest, method } : null);
    dirty(!!cart.length);
    return () => dirty(false);
  }, [cart, dirty, client, o.id, dest, method]);
  const count = cart.reduce((n, r) => n + r.entry.quantity, 0);
  const subtotal = cart.reduce((n, l) => n + l.entry.quantity * l.entry.unitPriceMinor, 0);
  useEffect(() => {
    setBasket({
      count,
      amount: money(subtotal, menu?.currency),
      open: count && menu && !attempt ? () => review(true) : undefined,
    });
    return () => setBasket({ count: 0, amount: '' });
  }, [count, subtotal, menu?.currency, attempt, setBasket]);
  if (receipt)
    return (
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
    );
  if (!menu)
    return (
      <>
        <Outbox />
        {status}
      </>
    );
  const currency = menu.currency;
  const dests = [
    { id: 'pickup', name: 'Pickup' },
    ...menu.tables.map((r: any) => ({
      id: 'table/' + r.id,
      name: 'Table ' + String(r.label).replace(/^table\s+/i, ''),
    })),
    ...menu.rooms.map((r: any) => ({ id: 'room/' + r.id, name: 'Room ' + r.number })),
  ];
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
  ].filter((m) => online || m === cash);
  const selected = available.includes(method) ? method : method ? undefined : available[0];
  const offline = !online;

  const items = menu.items.filter(
    (r: any) =>
      (category === '*' || r.category?.name === category) &&
      r.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  const categories = [
    ...new Set<string>(menu.items.map((r: any) => r.category?.name).filter(Boolean)),
  ];
  const reset = () => {
    quote(null);
    review(false);
    update([]);
    who('');
  };
  async function verify() {
    const requestId = randomUUID();
    const draft = {
      outletId: o.id,
      destination: kind === 'pickup' ? { kind } : { kind, id },
      items: cart.map((l) => l.entry),
    };
    if (offline && (!menu.pricing || selected !== cash))
      throw Error('Reconnect to verify this order');
    const totals = offline
      ? orderTotals(
          cart.map((l) => ({ linePriceMinor: l.entry.unitPriceMinor * l.entry.quantity })),
          menu.pricing,
        )
      : await client.api(orders + '/review', {
          ...draft,
          payment:
            selected === 'room_charge'
              ? { method: selected, guestName: guest, checkoutId: requestId }
              : { method: selected },
        });
    quote({
      totals,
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
          if (body.payment.method !== cash)
            throw Error('Connection interrupted. Retry this same order to check its status.', {
              cause: e,
            });
        }
      }
      if (body.payment.method !== cash) throw Error('Reconnect to place this order');
      client.enqueue(o, {
        body,
        label,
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
  const photo = (r: any) => (r?.imageUrl?.startsWith('/') ? origin + r.imageUrl : r?.imageUrl);
  function quick(r: any) {
    if (r.modifierGroups?.some((g: any) => g.min > 0) || r.allergenTags?.length) return edit(r);
    try {
      const addition = buildLine(r, {}, 1, '');
      update((old) => {
        const match = old.find(
          (l) =>
            l.entry.outletMenuItemId === r.id &&
            !l.entry.notes &&
            !l.options &&
            l.entry.quantity < 99 &&
            addition.entry.unitPriceMinor === l.entry.unitPriceMinor,
        );
        return match
          ? old.map((l) =>
              l === match ? { ...l, entry: { ...l.entry, quantity: l.entry.quantity + 1 } } : l,
            )
          : [...old, addition];
      });
    } catch {
      edit(r);
    }
  }
  if (attempt)
    return (
      <View style={[s.card, { gap: 11 }]}>
        <View style={s.row}>
          <View style={{ backgroundColor: '#e9eee4', padding: 11, borderRadius: 12 }}>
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
          const uri = photo(menu.items.find((r: any) => r.id === l.entry.outletMenuItemId));
          return (
            <View
              style={[
                s.row,
                { borderBottomColor: line, borderBottomWidth: 1, paddingVertical: 13 },
              ]}
              key={i}
            >
              {!!uri && (
                <Image style={{ width: 50, height: 50, borderRadius: 12 }} source={{ uri }} />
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
          {methods[attempt.body.payment.method]} · Taken by {client.user.name}
        </Text>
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
              unresolved ? 'Check original request' : online ? 'Place order' : 'Queue cash order'
            }
            onPress={place}
            disabled={
              unresolved
                ? !online
                : paused || !label || (!online && attempt.body.payment.method !== cash)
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
    );
  return (
    <>
      {status}
      <Outbox />
      {!count &&
        client
          .records(o, 'pending-card:')
          .map((r) => (
            <Button
              light
              key={r.ref}
              title={'Check card payment · ' + r.value.number}
              onPress={() => setReceipt(r.value)}
            />
          ))}
      <View style={s.row}>
        <Text style={[s.title, s.fill]}>{t('New order')}</Text>
        <Pressable
          accessibilityRole="button"
          disabled={!online}
          style={[
            s.row,
            s.card,
            {
              paddingVertical: 10,
              paddingHorizontal: 14,
              borderRadius: 24,
              gap: 6,
              opacity: online ? 1 : 0.5,
            },
          ]}
          onPress={async () => {
            if (camera?.granted || (await ask()).granted) show(true);
            else Alert.alert('Allow camera access to scan a destination.');
          }}
        >
          <ScanLine size={18} color={green} />
          <Text style={s.text}>Scan QR</Text>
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
          <Text style={[s.text, { color: 'white', fontFamily: 'Bold', fontSize: 15 }]}>
            {destination}
          </Text>
          <Text style={[s.small, { color: 'white' }]}>
            {paused ? 'Ordering paused' : (methods[selected ?? ''] ?? 'No payment available')}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit order details"
          style={[
            s.row,
            {
              gap: 5,
              backgroundColor: '#fffdf8',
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
          {method && !selected && (
            <Text style={{ color: red }}>
              Payment option unavailable. Select another method to continue.
            </Text>
          )}
          <Choice
            label="Payment"
            value={selected ?? ''}
            set={pay}
            items={available.map((id) => ({ id, name: methods[id] }))}
          />
          {selected === 'room_charge' && (
            <Field label="Registered guest name" value={guest} onChangeText={who} />
          )}
          <Button title="Done" onPress={() => configure(false)} />
        </Sheet>
      )}
      <View style={[s.input, s.row]}>
        <Search color={muted} size={19} />
        <TextInput
          style={[s.text, s.fill, { minHeight: 45, fontSize: 16 }]}
          accessibilityLabel="Search the menu"
          placeholder="Search the menu"
          placeholderTextColor={muted}
          value={q}
          onChangeText={(v) => {
            search(v);
            more(20);
          }}
        />
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8 }}
      >
        {['*', ...categories].map((id) => (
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
                backgroundColor: category === id ? green : '#fffdf8',
                borderWidth: 1,
                borderColor: category === id ? green : line,
              },
            ]}
            onPress={() => {
              filter(id);
              more(20);
            }}
          >
            {id === '*' && <LayoutGrid size={15} color={category === id ? 'white' : green} />}
            <Text style={[s.text, { color: category === id ? 'white' : ink, fontSize: 13 }]}>
              {id === '*' ? 'All items' : id}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      <View style={[s.row, { alignItems: 'stretch', gap: 10 }]}>
        {items.slice(0, limit).map((r: any) => (
          <View
            key={r.id}
            style={[
              s.card,
              {
                width: width > 730 ? '32%' : width < 330 ? '48%' : '48.3%',
                padding: 0,
                gap: 0,
                overflow: 'hidden',
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => ({ flexGrow: 1, opacity: pressed ? 0.7 : 1 })}
              onPress={() => edit(r)}
            >
              {photo(r) ? (
                <Image
                  resizeMode={r.photoFit || 'cover'}
                  style={{ aspectRatio: 1.55, width: '100%', backgroundColor: cream }}
                  source={{ uri: photo(r) }}
                />
              ) : (
                <View
                  style={{
                    backgroundColor: '#e4ebdf',
                    width: '100%',
                    aspectRatio: 1.55,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ShoppingBag color={green} />
                </View>
              )}
              <Text
                style={[
                  s.text,
                  {
                    paddingTop: 9,
                    paddingHorizontal: 11,
                    fontFamily: 'Bold',
                    fontSize: 15,
                    letterSpacing: -0.35,
                  },
                ]}
              >
                {r.name}
              </Text>
            </Pressable>
            <View style={[s.row, { paddingLeft: 11, paddingRight: 6, paddingBottom: 5, gap: 2 }]}>
              <Text style={[s.text, s.fill, { color: green, fontFamily: 'Bold', fontSize: 13 }]}>
                {money(r.priceMinor, currency)}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'Add ' + r.name}
                disabled={paused}
                style={{ padding: 5, opacity: paused ? 0.4 : 1 }}
                onPress={() => quick(r)}
              >
                <View style={{ backgroundColor: green, borderRadius: 22, padding: 7 }}>
                  <Plus color="white" size={18} />
                </View>
              </Pressable>
            </View>
          </View>
        ))}
      </View>
      {!items.length && <Text style={s.text}>No matching products</Text>}
      {items.length > limit && <Button light title="Show more" onPress={() => more(limit + 20)} />}
      {item && (
        <Editor
          item={item}
          currency={currency}
          close={() => edit(null)}
          add={(l) => {
            update([...cart, l]);
            edit(null);
          }}
        />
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
            items={available.map((id) => ({ id, name: methods[id] }))}
          />
          {selected === 'room_charge' && (
            <Field label="Registered guest name" value={guest} onChangeText={who} />
          )}
          <Button
            title={selected ? 'Review total' : 'No payment available'}
            disabled={!selected || !label || menu.paused || !o.isAcceptingOrders}
            onPress={verify}
          />
        </Sheet>
      )}
      {scan && (
        <Sheet title="Scan table or room" close={() => show(false)}>
          <CameraView
            style={{ height: 320 }}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={async ({ data }) => {
              show(false);
              try {
                const qrToken = /^https:\/\/[^/]+\/r\/(v1\.[\w-]{20,64}\.[\w-]{43})\/?$/.exec(
                  data,
                )?.[1];
                if (!qrToken) throw Error('Use a hotel QR card');
                const r = await client.api('/staff/mobile/destination', { qrToken });
                if (r.outletId !== o.id || !dests.some((d) => d.id === r.destination))
                  throw Error('Select the assigned outlet first');
                select(r.destination);
              } catch (e) {
                Alert.alert('Scan failed', message(e));
              }
            }}
          />
        </Sheet>
      )}
    </>
  );
}
