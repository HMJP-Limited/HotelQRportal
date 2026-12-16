import { LanguageProvider, languages, useLanguage } from './src/locale';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Pressable,
  Switch,
  AppState,
  StatusBar,
  RefreshControl,
  Alert,
  BackHandler,
  NativeModules,
  Modal,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import * as Network from 'expo-network';
import * as Lock from 'expo-local-authentication';
import * as Store from 'expo-secure-store';
import {
  House,
  LayoutGrid,
  ChefHat,
  UtensilsCrossed,
  Wallet,
  ClipboardList,
  Store as Shop,
  ArrowUpRight,
  Armchair,
  Check,
  ChevronRight,
  Fingerprint,
  Menu,
  Tablet,
  Settings2,
  ShieldCheck,
  Truck,
  Bell,
  LogOut,
  ChartNoAxesCombined,
  Printer,
  LockKeyhole,
} from 'lucide-react-native';
import { Overview, Recovery, History } from './src/Overview';
import { SignIn } from './src/SignIn';
import { Client, message, orders } from './src/client';
import { scope, navigation } from './src/policy';
import {
  Button,
  Field,
  Choice,
  Sheet,
  Workspace,
  s,
  cream,
  green,
  ink,
  muted,
  gold,
  useWork,
  useFeed,
  name,
} from './src/ui';
import { Order, Outbox } from './src/Order';
import { Cashier, Checks, Handover, Folios } from './src/Payments';
import { Service } from './src/Service';
import { Admin, Security } from './src/Admin';
import { useAlerts } from './src/alerts';

const icons: Record<string, typeof House> = {
  '/': House,
  '/assisted-orders': UtensilsCrossed,
  '/assisted-orders/cashier': Wallet,
  '/kds': ChefHat,
  '/runner': Truck,
  '/assisted-orders/table-checks': Armchair,
  '/security': ShieldCheck,
  '/manager': ChartNoAxesCombined,
  '/finance': Wallet,
  '/more': LayoutGrid,
};
function Home({ directory = false }: { directory?: boolean }) {
  const { t } = useLanguage();
  const { o, go, access, client } = useWork();
  const kitchen = useFeed(
    access.has('kitchen', 'bar', 'manager', 'property_admin')
      ? '/staff/outlet/' + o.id + '/kds'
      : '',
    20000,
  );
  const delivery = useFeed(
    access.has('runner', 'waiter', 'manager') ? '/staff/outlet/' + o.id + '/ready-queue' : '',
    20000,
  );
  const [query, search] = useState('');
  const shortcuts = access.pages.filter(
    (p) =>
      p.to !== '/' &&
      (p.label + ' ' + t(p.label) + ' ' + p.description + ' ' + p.group)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      {directory && <Field label="Find a workspace" value={query} onChangeText={search} />}
      {!directory && (
        <>
          <View style={{ backgroundColor: ink, borderRadius: 22, padding: 19, gap: 12 }}>
            <Text style={[s.cap, { color: gold }]}>
              {new Date().toLocaleDateString('en-GB', {
                weekday: 'long',
                day: 'numeric',
                month: 'short',
              })}
            </Text>
            <Text style={[s.title, { color: 'white' }]}>
              {'Hello, ' + client.user.name.split(' ')[0]}
            </Text>
            <Text style={[s.small, { color: '#d9e7da' }]}>
              {name(o)} · {o.isAcceptingOrders ? 'Accepting orders' : 'Ordering paused'}
            </Text>
          </View>
          <View style={[s.row, { alignItems: 'stretch' }]}>
            {[
              { feed: kitchen, path: '/kds', label: 'Kitchen tickets', bg: '#e0eee2' },
              { feed: delivery, path: '/runner', label: 'Delivery queue', bg: '#faedd1' },
            ].map(
              ({ feed, path, label, bg }) =>
                feed.data && (
                  <Pressable
                    key={path}
                    style={[s.card, s.fill, { backgroundColor: bg }]}
                    onPress={() => go(path)}
                  >
                    <View style={s.row}>
                      <Text style={[s.small, s.fill]}>{label}</Text>
                      <ArrowUpRight size={16} color={ink} />
                    </View>
                    <Text style={s.title}>{feed.data.length}</Text>
                  </Pressable>
                ),
            )}
          </View>
          {access.pages.some((p) => p.to === '/assisted-orders') && <Outbox />}
          <Recovery />
          <Overview />
          <History />
        </>
      )}
      {[...new Set(shortcuts.map((p) => p.group))].map((group) => (
        <View style={s.col} key={group}>
          <Text style={s.cap}>{group}</Text>
          {shortcuts
            .filter((p) => p.group === group)
            .map((p) => {
              const Icon = icons[p.to] || ClipboardList;
              return (
                <Pressable
                  key={p.to}
                  style={({ pressed }) => [s.card, s.row, { opacity: pressed ? 0.7 : 1 }]}
                  onPress={() => go(p.to)}
                  accessibilityRole="button"
                >
                  <View style={{ padding: 11, backgroundColor: '#eaf1eb', borderRadius: 13 }}>
                    <Icon color={green} size={20} />
                  </View>
                  <View style={s.fill}>
                    <Text style={[s.text, { fontFamily: 'Bold' }]}>{t(p.label)}</Text>
                    <Text style={s.small}>{p.description}</Text>
                  </View>
                  <ArrowUpRight size={17} color={green} />
                </Pressable>
              );
            })}
        </View>
      ))}
    </>
  );
}
function Screen({ path }: { path: string }) {
  const { access } = useWork();
  switch (path) {
    case '/':
      return <Home />;
    case '/more':
      return <Home directory />;
    case '/assisted-orders':
      return <Order />;
    case '/assisted-orders/cashier':
      return <Cashier />;
    case '/assisted-orders/table-checks':
      return <Checks />;
    case '/handover':
      return <Handover />;
    case '/folios':
      return <Folios />;
    case '/kds':
    case '/runner':
      return <Service kitchen={path === '/kds'} />;
    case '/security':
      return <Security />;
    default:
      return access.pages.some((p) => p.to === path) ? <Admin path={path} /> : null;
  }
}
function Portal({ client: c }: { client: Client }) {
  const { t, locale, change } = useLanguage();
  const [remaining, expires] = useState(0);
  const pref = 'station.' + c.user.id;
  const [saved, save] = useState(() => Store.getItem(pref)),
    [basket, setBasket] = useState<{ count: number; amount: string; open?: () => void }>({
      count: 0,
      amount: '',
    });
  const count = basket.count;
  const [id, select] = useState(c.outlets[0]!.id),
    [path, navigate] = useState(() => navigation(scope(c.user, c.outlets[0]!), saved).initial),
    [modal, open] = useState(''),
    [tick, inc] = useState(0),
    [, rerender] = useState(0);
  const dirty = useRef(false),
    mark = useCallback((v: boolean) => {
      dirty.current = v;
    }, []);
  const network = Network.useNetworkState(),
    online = network.isConnected !== false && network.isInternetReachable !== false;
  const o = c.outlets.find((r) => r.id === id) ?? c.outlets[0];
  const access = scope(
    c.user,
    o ?? { id: '', propertyId: '', nameI18n: { en: '' }, isAcceptingOrders: false },
  );
  const lockKey = 'lock.' + c.user.id;
  const [lock, setLock] = useState(() => Store.getItem(lockKey) === 'yes'),
    [locked, block] = useState(false);
  const [code, type] = useState(''),
    resolver = useRef<((v: string) => void) | undefined>(undefined);
  const [notice, notify] = useState('');
  const last = useRef(Date.now());
  const chosen = o || { id: '', nameI18n: { en: '' }, isAcceptingOrders: false, propertyId: '' };
  const alerts = useAlerts(c, chosen, online && !!o && !locked);
  const refresh = () => {
    inc((v) => v + 1);
    if (online) void c.access().catch((e) => notify(message(e)));
  };
  useEffect(() => {
    c.onChange = () => rerender((n) => n + 1);
    c.onSynced = (outlet, number) => notify(name(outlet) + ' · Order ' + number + ' confirmed');
    c.stepUp = () =>
      new Promise((resolve) => {
        resolver.current?.('');
        resolver.current = resolve;
        type('');
        open('verify');
      });
    const timer = setInterval(() => {
      const left = Math.ceil((c.deadline - Date.now()) / 1000);
      if (left <= 0) c.close();
      else expires(left <= 60 ? left : 0);
    }, 1000);
    const listener = AppState.addEventListener('change', (next) => {
      if (next === 'background' && lock) block(true);
      if (next === 'active') {
        if (Date.now() >= c.deadline) c.close();
        else void c.clock().catch(() => {});
      }
    });
    return () => {
      listener.remove();
      clearInterval(timer);
    };
  }, [c, lock]);
  useEffect(() => {
    if (!online || !o || locked) return;
    const sync = () => {
      if (AppState.currentState === 'active') void c.sync(o).catch((e) => notify(message(e)));
    };
    sync();
    const timer = setInterval(sync, 20000);
    const stop = c.realtime(o, () => inc((v) => v + 1));
    if (access.pages.some((p) => p.to === '/assisted-orders'))
      void c.api(orders + '/outlets/' + o.id).catch(() => {});
    return () => {
      clearInterval(timer);
      stop();
    };
  }, [c, o?.id, online, locked]);
  function leave(fn: () => void) {
    if (!dirty.current) return fn();
    Alert.alert('Leave this order?', 'Your draft will be saved for this outlet on this device.', [
      { text: 'Stay' },
      { text: 'Save and leave', onPress: fn },
    ]);
  }
  const go = (p: string) => {
    if (path === p) {
      open('');
      return;
    }
    if (path !== p)
      leave(() => {
        navigate(p);
        open('');
      });
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (path === '/') return false;
      go('/');
      return true;
    });
    return () => sub.remove();
  });
  if (!o) return <Button title="Access changed · Sign out" onPress={() => c.close()} />;
  const extra: Record<string, string> = {};
  if (access.has('manager', 'property_admin')) extra['/handover'] = 'Service handover';
  if (
    access.roles.some(
      (r) =>
        !r.outletId && ['front_desk', 'group_admin', 'manager', 'property_admin'].includes(r.role),
    )
  )
    extra['/folios'] = 'Reception folios';
  const allowed = access.pages.find((p) => p.to === path);
  const current = allowed || path === '/more' || extra[path] ? path : '/';
  const nav = navigation(access, saved);
  const tabs = [
    ...nav.tabs.map((p) => ({ to: p.to, label: t(p.short) })),
    { to: '/switch', label: t('Switch') },
  ];
  async function toggleLock() {
    if (!(await Lock.authenticateAsync()).success) return;
    Store.setItem(lockKey, lock ? 'no' : 'yes');
    setLock(!lock);
  }
  async function unlock() {
    const r = await Lock.authenticateAsync({ promptMessage: 'Unlock staff workspace' });
    if (r.success) block(false);
  }
  return (
    <Workspace.Provider
      value={{
        o,
        client: c,
        online,
        access,
        tick,
        go,
        dirty: mark,
        refresh,
        setBasket,
        selectOutlet: () => open('outlets'),
      }}
    >
      <View
        style={s.fill}
        onTouchStart={() => {
          if (!locked && online && Date.now() - last.current > 20000) {
            last.current = Date.now();
            void c.clock(true).catch(() => {});
          }
        }}
      >
        <View
          style={[
            s.row,
            {
              backgroundColor: '#fffdf8',
              paddingHorizontal: 17,
              minHeight: 59,
              borderBottomColor: '#e7e4db',
              borderBottomWidth: 1,
            },
          ]}
        >
          <Pressable hitSlop={10} accessibilityLabel="All pages" onPress={() => go('/more')}>
            <Menu size={19} color={muted} />
          </Pressable>
          <Pressable
            accessibilityLabel="Select outlet"
            onPress={() => open('outlets')}
            style={s.fill}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[s.text, { letterSpacing: -0.5, fontFamily: 'Bold' }]}
            >
              Ternopil Dew Hotel &amp; Suite
            </Text>
            {!online && <Text style={s.small}>Offline</Text>}
          </Pressable>
          <Pressable
            accessibilityLabel="Device and alerts"
            onPress={() => open('device')}
            style={{ padding: 7 }}
          >
            <Bell size={18} color={muted} />
          </Pressable>
          <Pressable
            accessibilityLabel="Account"
            onPress={() => open('device')}
            style={{
              width: 32,
              height: 32,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: green,
              borderRadius: 18,
            }}
          >
            <Text style={{ fontFamily: 'Bold', fontSize: 11, color: 'white' }}>
              {c.user.name
                .split(' ')
                .map((x) => x[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </Text>
          </Pressable>
        </View>
        {remaining > 0 && !locked && (
          <View accessibilityRole="alert" style={{ padding: 8, backgroundColor: gold }}>
            <Text style={s.small}>
              Session ends in {remaining}s.{' '}
              {online
                ? 'Tap to stay active. Sign in again at the session limit.'
                : 'Reconnect before the session ends.'}
            </Text>
            {online && <Button small title="Stay signed in" onPress={() => c.clock(true)} />}
          </View>
        )}
        <ScrollView
          key={o.id + current}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} />}
          contentContainerStyle={{
            paddingHorizontal: 14,
            paddingTop: 19,
            width: '100%',
            alignSelf: 'center',
            maxWidth: 860,
            gap: 13,
            paddingBottom: 16,
          }}
        >
          {!!notice && <Button light title={notice + '   ×'} onPress={() => notify('')} />}
          {current !== '/' && current !== '/assisted-orders' && (
            <Text style={s.title}>{t(allowed?.label || extra[current] || 'All tools')}</Text>
          )}
          {current === '/more' && (
            <View style={s.row}>
              {Object.entries(extra).map(([v, t]) => (
                <Button small key={v} title={t} light onPress={() => go(v)} />
              ))}
            </View>
          )}
          <Screen path={current} />
        </ScrollView>
        {current === '/assisted-orders' && basket.open && (
          <View style={{ paddingHorizontal: 14, paddingVertical: 5 }}>
            <Button title={t('Review order') + ' · ' + basket.amount} onPress={basket.open} />
          </View>
        )}
        <View
          style={{
            backgroundColor: '#fffdf8',
            borderTopWidth: 1,
            borderColor: '#e6e3d8',
            paddingHorizontal: 10,
            paddingVertical: 8,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignSelf: 'center',
              maxWidth: 650,
              width: '100%',
              padding: 7,
              gap: 2,
              borderRadius: 24,
              backgroundColor: '#1a3e34',
              elevation: 5,
            }}
          >
            {tabs.map((t) => {
              const Icon = icons[t.to] || LayoutGrid,
                active =
                  t.to === current ||
                  (t.to === '/switch' && !nav.tabs.some((p) => p.to === current));
              return (
                <Pressable
                  key={t.to}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => (t.to === '/switch' ? open('device') : go(t.to))}
                  style={{
                    flex: 1,
                    borderRadius: 17,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 3,
                    minHeight: 54,
                    paddingVertical: 5,
                    backgroundColor: active ? gold : 'transparent',
                  }}
                >
                  <Icon
                    size={20}
                    color={active ? ink : '#fffdf8'}
                    strokeWidth={active ? 2 : 1.75}
                  />
                  <Text
                    adjustsFontSizeToFit
                    numberOfLines={1}
                    style={{
                      fontSize: 11,
                      fontFamily: active ? 'Bold' : 'Semi',
                      color: active ? ink : '#fffdf8',
                    }}
                  >
                    {t.label}
                  </Text>
                  {t.to === '/assisted-orders' && count > 0 && (
                    <Text
                      style={{
                        position: 'absolute',
                        top: 0,
                        right: 4,
                        borderRadius: 10,
                        backgroundColor: '#ad2938',
                        color: 'white',
                        paddingHorizontal: 5,
                        fontFamily: 'Bold',
                        fontSize: 10,
                      }}
                    >
                      {count}
                    </Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
      {modal === 'outlets' && (
        <Sheet title="Select outlet" close={() => open('')}>
          {c.outlets.map((r) => (
            <Button
              key={r.id}
              title={name(r)}
              light={o.id !== r.id}
              onPress={() =>
                leave(() => {
                  select(r.id);
                  navigate('/');
                  open('');
                  notify('');
                })
              }
            />
          ))}
        </Sheet>
      )}
      {modal === 'device' && (
        <Sheet title="Workspaces" close={() => open('')}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            {nav.stations.map((p) => {
              const Icon = icons[p.to] || ClipboardList,
                active = current === p.to;
              return (
                <Pressable
                  key={p.to}
                  onPress={() => go(p.to)}
                  style={[
                    s.card,
                    {
                      width: '48.4%',
                      padding: 13,
                      gap: 9,
                      borderColor: active ? green : '#e7e4d8',
                      backgroundColor: active ? '#ebeee3' : '#fffdf8',
                    },
                  ]}
                >
                  <View style={s.row}>
                    <View
                      style={{
                        borderRadius: 11,
                        padding: 8,
                        backgroundColor: active
                          ? green
                          : p.to.includes('table')
                            ? '#f4ecda'
                            : '#eaf0e7',
                      }}
                    >
                      <Icon color={active ? 'white' : green} size={20} />
                    </View>
                    <View style={s.fill} />
                    {active && <Check size={18} color={green} />}
                  </View>
                  <Text style={[s.text, { fontFamily: 'Bold', fontSize: 13 }]}>{t(p.label)}</Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable
            style={[s.row, { backgroundColor: cream, borderRadius: 12, padding: 14 }]}
            onPress={() => go('/more')}
          >
            <Settings2 size={17} color={ink} />
            <Text style={[s.text, s.fill]}>{t('All pages and account settings')}</Text>
            <ChevronRight size={17} color={ink} />
          </Pressable>
          <View style={s.card}>
            <Pressable style={s.row} onPress={() => open('outlets')}>
              <Shop color={ink} size={18} />
              <Text style={[s.text, s.fill]}>{name(o)}</Text>
              <Text style={s.small}>{t('Change outlet')}</Text>
            </Pressable>
            <Choice
              label="Open after sign-in"
              value={nav.initial}
              set={(v) => {
                Store.setItem(pref, v);
                save(v);
              }}
              items={nav.stations.map((p) => ({ id: p.to, name: t(p.label) }))}
            />
            <Choice label="Language" items={languages} value={locale} set={change} />
            {alerts.supported && (
              <View style={s.row}>
                <Bell size={18} color={ink} />
                <Text style={[s.text, s.fill]}>{t('Order alerts')}</Text>
                <Text style={s.small}>
                  {alerts.on ? (alerts.remote ? 'Push' : 'In app') : 'Off'}
                </Text>
                <Switch
                  accessibilityLabel="Order alerts"
                  trackColor={{ true: green }}
                  value={alerts.on}
                  onValueChange={() => void alerts.toggle().catch((e) => Alert.alert(message(e)))}
                />
              </View>
            )}
            <View style={s.row}>
              <Fingerprint size={18} color={ink} />
              <Text style={[s.text, s.fill]}>{t('Device lock')}</Text>
              <Switch
                accessibilityLabel="Device lock"
                value={lock}
                onValueChange={() => void toggleLock().catch((e) => Alert.alert(message(e)))}
              />
            </View>
            {NativeModules.HotelPrinter && (
              <>
                <Pressable
                  style={[s.row, { minHeight: 39 }]}
                  onPress={() => NativeModules.HotelPrinter.settings()}
                >
                  <Printer color={ink} size={18} />
                  <Text style={s.text}>Printer settings</Text>
                </Pressable>
                <Pressable
                  style={[s.row, { minHeight: 39 }]}
                  onPress={() => NativeModules.HotelPrinter.kiosk()}
                >
                  <Tablet color={ink} size={18} />
                  <Text style={s.text}>Pin or unpin this app</Text>
                </Pressable>
              </>
            )}
          </View>
          <Text style={s.small}>
            {c.user.name} · {access.roles.map((r) => r.role.replaceAll('_', ' ')).join(' · ')}
          </Text>
          <Button
            light
            danger
            title="Sign out"
            icon={<LogOut color="#a33628" size={17} />}
            onPress={() => leave(() => c.close())}
          />
        </Sheet>
      )}
      {modal === 'verify' && (
        <Sheet
          title="Verify your identity"
          close={() => {
            resolver.current?.('');
            open('');
          }}
        >
          <Field label="Verification code" value={code} onChangeText={type} />
          <Button
            title="Verify"
            onPress={() => {
              resolver.current?.(code);
              open('');
            }}
          />
        </Sheet>
      )}
      {locked && (
        <Modal visible onRequestClose={() => {}}>
          <View style={{ flex: 1, justifyContent: 'center', gap: 18, padding: 24 }}>
            <LockKeyhole size={32} color={green} />
            <Button title="Unlock" onPress={unlock} />
            <Button light title="Sign out" onPress={() => c.close()} />
          </View>
        </Modal>
      )}
    </Workspace.Provider>
  );
}
export default function App() {
  const [loaded, error] = useFonts({
    Bold: PlusJakartaSans_800ExtraBold,
    Semi: PlusJakartaSans_600SemiBold,
  });
  const [client, set] = useState<Client>();
  return (
    <LanguageProvider>
      <SafeAreaProvider>
        <StatusBar barStyle={client ? 'dark-content' : 'light-content'} />
        <SafeAreaView style={{ flex: 1, backgroundColor: client ? cream : '#0d312f' }}>
          {(loaded || error) &&
            (client ? (
              <KeyboardAvoidingView behavior="padding" style={s.fill}>
                <Portal client={client} />
              </KeyboardAvoidingView>
            ) : (
              <SignIn
                start={(c) => {
                  c.onClose = () => set(undefined);
                  set(c);
                }}
              />
            ))}
        </SafeAreaView>
      </SafeAreaProvider>
    </LanguageProvider>
  );
}
