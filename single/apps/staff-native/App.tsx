import { bindPrintSession } from './src/print-api';
import { CashierDuty } from './src/CashierDuty';
import { StationReceiver } from './src/Workspaces31';
import { Register } from './src/Register31';
import { Workspaces } from './src/Workspaces31';
import { Changes, useChanges } from './src/Changes';
import { ticketTarget } from './src/pilot30';
import { alertTarget } from './src/pilot27';
import { useDepartmentPrinter } from './src/Teams';
import { Centre } from './src/PrintCentre';
import { Guide } from './src/Guide';
import { Text, Pressable, Alert } from './src/locale';
import { Appearance } from 'react-native';
import { tint, surface, night, subscribeAppearance, updateAppearance } from './src/theme';
import { Control, Readiness } from './src/Control';
import { History } from './src/MyWork';
import { NativeModules, DeviceEventEmitter, useWindowDimensions } from 'react-native';
import { feedback } from './src/feedback';
import { Page } from './src/Pages';
import { Shift } from './src/Shift';
import { StaffHeader, Profile, InboxSheet } from './src/StaffHeader';
import { DestinationScanner } from './src/DestinationScanner';
import * as push from './src/push';
import { LanguageProvider, useLanguage } from './src/locale';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { View, KeyboardAvoidingView, AppState, StatusBar, BackHandler, Modal } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { useConnection } from './src/connection';
import * as Lock from 'expo-local-authentication';
import * as Store from 'expo-secure-store';
import {
  House,
  LayoutGrid,
  ChefHat,
  UtensilsCrossed,
  Wallet,
  ClipboardList,
  ArrowUpRight,
  Armchair,
  Check,
  ChevronRight,
  Settings2,
  ShieldCheck,
  Truck,
  ChartNoAxesCombined,
  LockKeyhole,
} from 'lucide-react-native';
import { Overview, Recovery } from './src/Overview';
import { OfflineStation } from './src/OfflineStation';
import { SignIn } from './src/SignIn';
import { Client, message, orders } from './src/client';
import { DeskHome } from './src/DeskHome';
import { scope, navigation } from './src/policy';
import {
  Button,
  Field,
  Sheet,
  Workspace,
  s,
  cream,
  green,
  ink,
  gold,
  useWork,
  useFeed,
  name,
} from './src/ui';
import { Order, Outbox } from './src/Order';
import { Cashier, Checks, Handover, Folios } from './src/Payments';
import { startupReady } from './src/updates';
import { Service, usePreparation } from './src/Service';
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
  const [pins, setPins] = useState<string[]>(() => client.read(o, 'pins') ?? []);
  const pinned = pins.flatMap((to) => access.pages.filter((p) => p.to === to));
  const [expanded, expand] = useState(false);
  const [widgets, configure] = useState(false);
  const [order, arrange] = useState<string[]>(
    () => client.read(o, 'widgets') ?? ['Shift', 'Queues', 'Overview'],
  );
  const toggleWidget = (key: string) => {
    const next = order.includes(key) ? order.filter((v) => v !== key) : [...order, key];
    client.save(o, 'widgets', next);
    arrange(next);
  };
  const kitchen = useFeed(
    access.pages.some((p) => p.to === '/kds') ? '/staff/outlet/' + o.id + '/kds' : '',
    15000,
  );
  const delivery = useFeed(
    access.pages.some((p) => p.to === '/runner') ? '/staff/outlet/' + o.id + '/ready-queue' : '',
    15000,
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
      {!directory && !pinned.length && (
        <View style={s.row}>
          {shortcuts.slice(0, 3).map((p) => (
            <Button small light key={p.to} title={p.label} onPress={() => go(p.to)} />
          ))}
        </View>
      )}
      {!!pinned.length && (
        <View style={s.row}>
          {pinned.map((p) => (
            <Button small title={'★ ' + t(p.label)} key={p.to} onPress={() => go(p.to)} />
          ))}
        </View>
      )}
      {directory && <Field label="Find a workspace" value={query} onChangeText={search} />}
      <Workspaces key={o.id} search={directory ? query : ''} />
      {!directory && (
        <>
          <Button
            light
            small
            title={widgets ? 'Save layout' : 'Customise dashboard'}
            onPress={() => configure(!widgets)}
          />
          {widgets && (
            <View style={s.row}>
              {['Shift', 'Queues', 'Overview'].map((k) => (
                <Button
                  small
                  key={k}
                  light={!order.includes(k)}
                  title={k}
                  onPress={() => toggleWidget(k)}
                />
              ))}
            </View>
          )}
          {order.includes('Shift') && (
            <>
              <Shift />
              <Button
                small
                light
                title={expanded ? 'Hide readiness' : 'Shift readiness'}
                onPress={() => expand(!expanded)}
              />
              {expanded && <Readiness />}
            </>
          )}
          {order.includes('Queues') && (
            <View style={[s.row, { alignItems: 'stretch' }]}>
              {[
                { feed: kitchen, path: '/kds', label: 'Kitchen tickets', bg: tint('#e0eee2') },
                { feed: delivery, path: '/runner', label: 'Delivery queue', bg: tint('#faedd1') },
              ].map(
                ({ feed, path, label, bg }) =>
                  access.pages.some((p) => p.to === path) &&
                  feed.data && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t(label) + ' ' + feed.data.length}
                      key={path}
                      style={[s.card, s.fill, { backgroundColor: bg }]}
                      onPress={() => go(path)}
                    >
                      <View style={s.row}>
                        <Text style={[s.small, s.fill]}>{t(label)}</Text>
                        <ArrowUpRight size={16} color={ink} />
                      </View>
                      <Text style={s.title}>{feed.data.length}</Text>
                      <Text style={s.small}>
                        {t('Needs attention')} ·{' '}
                        {
                          feed.data.filter(
                            (ticket: any) =>
                              Date.now() - Date.parse(ticket.readyAt || ticket.placedAt) >
                              client.operations.delayMinutes * 60000,
                          ).length
                        }
                      </Text>
                      {!!client.preparation && path === '/kds' && (
                        <Text style={s.small}>{client.preparation}</Text>
                      )}
                    </Pressable>
                  ),
              )}
            </View>
          )}
          {access.pages.some((p) => p.to === '/assisted-orders') && <Outbox />}
          <Recovery />
          {order.includes('Overview') && <Overview />}
        </>
      )}
      <Text style={s.small}>Hold a workspace to pin or unpin it.</Text>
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
                  onLongPress={() => {
                    const next = pins.includes(p.to)
                      ? pins.filter((x) => x !== p.to)
                      : [p.to, ...pins].slice(0, 5);
                    client.save(o, 'pins', next);
                    setPins(next);
                  }}
                  onPress={() => go(p.to)}
                  accessibilityRole="button"
                >
                  <View style={{ padding: 11, backgroundColor: tint('#eaf1eb'), borderRadius: 13 }}>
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
    case '/all-orders':
      return access.pages.some((p) => p.to === path) ? <Register /> : null;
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
  useEffect(() => bindPrintSession(c), [c]);
  const { t, locale } = useLanguage();
  const [target, focus] = useState<{ path: string; outlet: string; value: string; key: number }>();
  const [remaining, expires] = useState(0);
  const pref = 'station.' + c.user.id;
  const [saved, save] = useState(() => Store.getItem(pref)),
    [basket, setBasket] = useState<{ count: number; amount: string; open?: () => void }>({
      count: 0,
      amount: '',
    });
  useEffect(() => {
    if (!c.profile?.kiosk) return;
    NativeModules.HotelPrinter?.requestPin?.();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !c.closed && c.profile?.kiosk)
        NativeModules.HotelPrinter?.restoreManagedStation?.();
    });
    return () => sub.remove();
  }, [c, c.profile?.kiosk]);
  const count = basket.count;
  const [deskProperty] = useState(() => c.receptionHotel);
  const [id, select] = useState(c.outlets[0]?.id ?? ''),
    [path, navigate] = useState(() =>
      deskProperty
        ? '/reception'
        : navigation(scope(c.user, c.outlets[0]!), c.profile?.start || saved).initial,
    ),
    [modal, open] = useState(''),
    [full, fullscreen] = useState(
      () => !!c.profile?.start || Store.getItem('focus.' + c.user.id) === 'yes',
    ),
    [tick, inc] = useState(0),
    [, rerender] = useState(0);
  const dirty = useRef(false),
    mark = useCallback((v: boolean) => {
      dirty.current = v;
    }, []);
  const connection = useConnection();
  const online = connection.status === 'online';
  const o = c.outlets.find((r) => r.id === id) ?? c.outlets[0];
  const access = scope(
    c.user,
    o ?? { id: '', propertyId: '', nameI18n: { en: '' }, isAcceptingOrders: false },
  );
  const lockKey = 'lock.' + c.user.id;
  const [lock, setLock] = useState(() => Store.getItem(lockKey) === 'yes'),
    [locked, block] = useState(false);
  useEffect(() => {
    c.paused = locked;
  }, [locked, c]);
  const [code, type] = useState(''),
    resolver = useRef<((v: string) => void) | undefined>(undefined);
  const [notice, notify] = useState('');
  const last = useRef(Date.now());
  const chosen = o || { id: '', nameI18n: { en: '' }, isAcceptingOrders: false, propertyId: '' };
  const changes = useChanges(c, chosen, !!o && online && !locked, tick);
  const [changeFocus, setChangeFocus] = useState<{ outlet: string; id: string }>();
  const touched = useRef(Date.now());
  const [serviceRef, focusService] = useState<{ outlet: string; id: string }>();
  const serviceAccess = access.has(
    'cashier',
    'runner',
    'waiter',
    'front_desk',
    'property_admin',
    'manager',
  );
  useDepartmentPrinter(c, chosen, online && !!o && !locked && serviceAccess, !lock);
  c.preparation = usePreparation(
    c,
    chosen,
    online && !!o && !locked,
    access.pages.some((p) => p.to === '/kds'),
    !lock,
  );
  const alerts = useAlerts(c, chosen, online && !!o && !locked, tick, () =>
    path === '/' && !modal && !basket.count && !dirty.current && !locked
      ? (Date.now() - touched.current) / 1000
      : 0,
  );
  const [fold, setFold] = useState(true);
  useEffect(() => {
    if (locked || !o) return;
    let valid = true;
    const handle = async () => {
      const data = await push.takeOpen();
      if (!valid || !data?.event || c.closed || Date.now() - data.time > 8 * 3600000) return;
      const target = c.outlets.find((row) => row.id === data.outletId);
      if (data.outletId && !target) return;
      if (target) {
        c.save(target, 'alert-opened', Date.now());
        c.event(target, 'alerts', 'Notification opened');
      }
      if (target && /^probe-[a-f0-9-]{36}$/.test(data.event)) {
        try {
          await c.acknowledgeProbe(target, data.event.slice(6));
          notify('Firebase test acknowledged');
        } catch {
          notify('Unable to acknowledge the test');
        }
        return;
      }
      const changeId = ticketTarget(data.event);
      if (target && changeId) {
        c.invalidateOrderCopies(target, changeId);
        const visit = () => {
          setChangeFocus({ outlet: target.id, id: changeId });
          open('change');
        };
        if (target.id === o.id) visit();
        else
          Alert.alert(t('Notifications'), name(target), [
            { text: t('Cancel') },
            {
              text: t('Change outlet'),
              onPress: () =>
                leave(() => {
                  focus(undefined);
                  select(target.id);
                  navigate('/');
                  visit();
                }),
            },
          ]);
        return;
      }
      const ref = alertTarget(data.event);
      if (target && ref)
        void c
          .api('/staff/outlets/' + target.id + '/departments/opened', { request: ref })
          .catch(() => {});
      focusService(target && ref ? { outlet: target.id, id: ref } : undefined);
      if (target && target.id !== o.id) {
        Alert.alert(t('Notifications'), name(target), [
          { text: t('Cancel') },
          {
            text: t('Change outlet'),
            onPress: () =>
              leave(() => {
                select(target.id);
                focus(undefined);
                navigate('/');
                open(ref ? 'services' : 'alerts');
              }),
          },
        ]);
      } else if (target && (ref || data.event.startsWith('dept-')) && serviceAccess)
        open((current) => current || 'services');
      else open((current) => current || 'alerts');
    };
    const check = () => void handle().catch(() => {});
    const listener = push.onOpen(check);
    const resumed = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    check();
    return () => {
      valid = false;
      listener.remove();
      resumed.remove();
    };
  }, [c, locked, o?.id]);
  const refresh = () => {
    inc((v) => v + 1);
    if (!online) connection.retry();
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
      if (left <= 0) c.lockSession();
      else expires(left <= 60 ? left : 0);
    }, 1000);
    const listener = AppState.addEventListener('change', (next) => {
      if (next === 'background' && lock) {
        c.paused = true;
        block(true);
      }
      if (next === 'active') {
        if (Date.now() >= c.deadline) c.lockSession();
        else void c.clock().catch(() => {});
      }
    });
    return () => {
      listener.remove();
      clearInterval(timer);
    };
  }, [c, lock]);
  useEffect(() => {
    if (!o) return;
    const native = NativeModules.HotelPrinter;
    const pending = () => !c.closed && c.hasReplay();
    native?.queueWake?.(pending());
    const job = DeviceEventEmitter.addListener('staffQueueWake', async () => {
      try {
        if (
          c.closed ||
          locked ||
          Date.now() >= c.deadline ||
          (lock && AppState.currentState !== 'active')
        )
          return;
        await c.clock();
        await c.access();
        const current = c.outlets.find((x) => x.id === o.id);
        if (current)
          await c.syncOutlets(
            current,
            () => !c.closed && (!lock || AppState.currentState === 'active'),
          );
      } catch {
        /* preserve the original jobs until the next authorized sync */
      } finally {
        native?.queueFinished?.(pending());
      }
    });
    if (!online || locked) return () => job.remove();
    let active = true;
    let previous = '';
    let authorized = false,
      running = false;
    const sync = () => {
      if (running || !active) return;
      running = true;
      if (!c.closed && Date.now() < c.deadline && (AppState.currentState === 'active' || !lock))
        void (async () => {
          if (authorized) await c.refreshGrants();
          if (!authorized) {
            await c.access();
            if (!active || !c.outlets.some((v) => v.id === o.id && v.propertyId === o.propertyId))
              return;
            authorized = true;
          }
          await c.syncOutlets(o, () => active && (AppState.currentState === 'active' || !lock));
        })()
          .then(() => {
            const failure =
              [
                ...c.jobs(o),
                ...c.records(o, 'delivery:').map((v) => v.value),
                ...c.records(o, 'kds:').map((v) => v.value),
              ].find((x) => x.problem)?.problem ?? '';
            if (failure && failure !== previous) {
              feedback(c.user.id, true);
              notify(failure);
            }
            previous = failure;
          })
          .catch((e) => {
            if (!previous) feedback(c.user.id, true);
            notify(message(e));
            previous = message(e);
          })
          .finally(() => {
            running = false;
          });
      else running = false;
    };
    sync();
    const timer = setInterval(sync, 20000);
    const wake = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    if (
      online &&
      !locked &&
      (access.pages.some((p) => p.to === '/assisted-orders') ||
        access.has('kitchen', 'bar', 'manager', 'accountant', 'property_admin'))
    )
      void c.syncTemplates(o).catch(() => {});
    const stop = c.realtime(o, () => inc((v) => v + 1));
    if (access.pages.some((p) => p.to === '/assisted-orders'))
      void c.api(orders + '/outlets/' + o.id + '?posMenus=1').catch(() => {});
    return () => {
      clearInterval(timer);
      active = false;
      wake.remove();
      stop();
      job.remove();
    };
  }, [c, o?.id, online, locked, lock]);
  useEffect(() => {
    if (!c.closed && !deskProperty) NativeModules.HotelPrinter?.queueWake?.(c.hasReplay());
  }, [c, tick, online]);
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
        focus(undefined);
        navigate(p);
        open('');
      });
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (deskProperty || path === '/') return false;
      go('/');
      return true;
    });
    return () => sub.remove();
  });
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  const awake = !!o && (!!c.read(o, 'awake') || (path === '/kds' && !!c.profile?.kiosk));
  useEffect(() => {
    NativeModules.HotelPrinter?.workstation?.(!locked, awake);
    return () => NativeModules.HotelPrinter?.workstation?.(false, false);
  }, [locked, awake]);
  useEffect(() => {
    if (locked || modal || !o) return;
    const sub = DeviceEventEmitter.addListener('staffShortcut', (key: number) => {
      touched.current = Date.now();
      const routes: Record<number, string> = {
        3: '/assisted-orders',
        4: '/assisted-orders/table-checks',
        6: '/assisted-orders/cashier',
      };
      const to = routes[key];
      if (to && access.pages.some((p) => p.to === to)) go(to);
      if (key === 12) {
        if (lock) block(true);
        else leave(() => c.close());
        return;
      }
      if (key === 1) open('guide');
      if (key === 11) fullscreen((v) => !v);
      if (key === 10) go('/more');
      if (key === 8 && path === '/assisted-orders') basket.open?.();
      if ((key === 7 || key === 9) && access.pages.some((p) => p.to === '/assisted-orders'))
        open(key === 7 ? 'history' : 'arrivals');
    });
    return () => sub.remove();
  });
  const securityDialogs = (
    <>
      {' '}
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
            <Button
              light
              title="Switch operator"
              onPress={() =>
                Alert.alert(
                  'Sign out and switch operator?',
                  'Pending work stays with the original account on this device. The next operator must sign in.',
                  [{ text: 'Cancel' }, { text: 'Sign out', onPress: () => c.close() }],
                )
              }
            />
          </View>
        </Modal>
      )}
    </>
  );
  if (deskProperty) {
    if (
      !c.user.roles.some(
        (r) => r.propertyId === deskProperty && r.role === 'front_desk' && !r.outletId,
      ) ||
      c.profile?.lockStation
    )
      return <Button title="Access changed · Sign out" onPress={() => c.close()} />;
    return (
      <>
        {!locked && (
          <DeskHome
            client={c}
            property={deskProperty}
            online={online}
            tick={tick}
            refresh={refresh}
            notice={notice}
            dismiss={() => notify('')}
            lock={lock}
            toggleLock={toggleLock}
            remaining={remaining}
          />
        )}
        {securityDialogs}
      </>
    );
  }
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
  const tillMode =
    current === '/assisted-orders' &&
    screenWidth >= 840 &&
    screenWidth > screenHeight &&
    fontScale <= 1.15;
  const nav = navigation(access, saved);
  const intent = target?.outlet === o.id && target.path === current ? target : undefined;
  const scanAllowed = access.pages.some((p) => p.to === '/assisted-orders');
  const modes = [
    ['/assisted-orders/cashier', 'POS'],
    ['/assisted-orders', 'Waiter'],
    ['/kds', 'Kitchen'],
    ['/runner', 'Runner'],
  ].filter(([p]) => access.pages.some((row) => row.to === p));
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
        unread: alerts.unread + alerts.escalated + changes,
        showAlerts: () => open('alerts'),
        notice,
        dismiss: () => notify(''),
        title:
          current === '/' || current === '/assisted-orders'
            ? ''
            : t(allowed?.label || extra[current] || 'All tools'),
        go,
        dirty: mark,
        refresh,
        setBasket,
        selectOutlet: () => open('outlets'),
        initialValue: intent?.value,
      }}
    >
      <StationReceiver key={o.id + '|' + access.tasks.join(',')}>
        <View
          style={[s.fill, { direction: locale === 'ar' ? 'rtl' : 'ltr' }]}
          onTouchStart={() => {
            touched.current = Date.now();
            if (!locked && online && Date.now() - last.current > 20000) {
              last.current = Date.now();
              void c.clock(true).catch(() => {});
            }
          }}
        >
          <StatusBar hidden={full && !locked} />
          {full ? (
            <View style={[s.row, { paddingHorizontal: 10 }]}>
              <Text style={[s.cap, s.fill]}>
                {name(o)} · {online ? 'Online' : 'Offline'}
              </Text>
              <Button small light title="Sync centre" onPress={() => open('sync')} />
              <Button
                small
                light
                title={'Alerts · ' + (alerts.unread + alerts.escalated + changes)}
                onPress={() => open('alerts')}
              />
              <Button
                small
                light
                title="Exit full screen"
                onPress={() => {
                  Store.setItem('focus.' + c.user.id, 'no');
                  fullscreen(false);
                }}
              />
            </View>
          ) : (
            <StaffHeader open={open} unread={alerts.unread + alerts.escalated + changes} />
          )}
          {!locked && alerts.updates.detail.startsWith('Managed update') && (
            <View style={[s.row, { paddingHorizontal: 10, backgroundColor: gold }]}>
              <Text accessibilityLiveRegion="polite" style={[s.text, s.fill]}>
                {alerts.updates.detail}
              </Text>
              <Button small title="Postpone 30 minutes" onPress={alerts.updates.defer} />
            </View>
          )}
          {!locked && !online && (
            <View style={[s.row, { paddingHorizontal: 10, backgroundColor: gold }]}>
              <Text style={[s.small, s.fill]} accessibilityLiveRegion="polite">
                {t(connection.label)}
              </Text>
              <Button small light title="Retry connection" onPress={connection.retry} />
            </View>
          )}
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
          <View style={s.fill} key={o.id + current + (intent?.key ?? '')}>
            {['/assisted-orders', '/kds', '/runner'].includes(current) ? (
              <Screen path={current} />
            ) : (
              <Page>
                {current === '/more' && (
                  <View style={s.row}>
                    {modes.map(([p, label]) => (
                      <Button
                        key={p}
                        small
                        light
                        title={label + ' mode'}
                        onPress={() => {
                          if (!c.profile?.start) {
                            Store.setItem(pref, p!);
                            save(p!);
                          }
                          Store.setItem('focus.' + c.user.id, 'yes');
                          go(p!);
                          fullscreen(true);
                        }}
                      />
                    ))}
                    <Button small title="Full screen" onPress={() => fullscreen(true)} />
                    {Object.entries(extra).map(([v, t]) => (
                      <Button small key={v} title={t} light onPress={() => go(v)} />
                    ))}
                  </View>
                )}
                <Screen path={current} />
              </Page>
            )}
          </View>
          {current === '/assisted-orders' &&
            !splitCheckout(
              screenWidth,
              c.profile?.operations?.layout ?? c.read(o, 'order-layout') ?? 'auto',
            ) &&
            basket.open && (
              <View style={{ paddingHorizontal: 14, paddingVertical: 5 }}>
                <Button title={t('Review order') + ' · ' + basket.amount} onPress={basket.open} />
              </View>
            )}
          {!full && tillMode && (
            <View style={[s.row, { justifyContent: 'center' }]}>
              <Button
                small
                light
                title={fold ? 'Show navigation' : 'Hide navigation'}
                onPress={() => setFold(!fold)}
              />
              {fold && <Button small light title="Switch" onPress={() => open('device')} />}
            </View>
          )}
          {!full && !(tillMode && fold) && (
            <View
              style={{
                backgroundColor: surface,
                borderTopWidth: 1,
                borderColor: tint('#e6e3d8'),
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
                        color={active ? ink : surface}
                        strokeWidth={active ? 2 : 1.75}
                      />
                      <Text
                        adjustsFontSizeToFit
                        numberOfLines={1}
                        style={{
                          fontSize: 11,
                          fontFamily: active ? 'Bold' : 'Semi',
                          color: active ? ink : surface,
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
          )}
        </View>
        {modal === 'printers' && !locked && <Centre initial="" close={() => open('')} />}
        {modal === 'guide' && !locked && <Guide close={() => open('')} />}
        {modal === 'sync' && !locked && <Control close={() => open('')} />}
        {scanAllowed && ['history', 'arrivals'].includes(modal) && !locked && (
          <Sheet title={modal === 'history' ? 'My orders' : 'Incoming'} close={() => open('')}>
            <History incoming={modal === 'arrivals'} />
          </Sheet>
        )}
        {modal === 'change' && !locked && changeFocus?.outlet === o.id && (
          <Sheet title="Order activity" close={() => open('')}>
            <Changes key={changeFocus.id} order={changeFocus.id} initial />
          </Sheet>
        )}
        {modal === 'alerts' && !locked && (
          <InboxSheet
            switchTo={(id) => {
              if (id !== o.id && c.outlets.some((x) => x.id === id))
                leave(() => {
                  focus(undefined);
                  select(id);
                  navigate('/');
                  notify('');
                });
            }}
            alerts={alerts}
            close={() => open('')}
            visit={(page, number) => {
              if (!access.pages.some((p) => p.to === page)) return;
              leave(() => {
                focus({ path: page, outlet: o.id, value: number, key: Date.now() });
                navigate(page);
                open('');
              });
            }}
          />
        )}
        {modal === 'scan' && scanAllowed && !locked && (
          <DestinationScanner
            key={o.id}
            close={() => open('')}
            apply={({ outlet, destination }) => {
              if (
                !c.outlets.some((x) => x.id === outlet.id) ||
                !scope(c.user, outlet).pages.some((p) => p.to === '/assisted-orders') ||
                c.read(outlet, 'placing')
              )
                throw Error('Destination unavailable');
              const page = '/assisted-orders';
              c.save(outlet, 'receipt');
              focus({ path: page, outlet: outlet.id, value: destination, key: Date.now() });
              select(outlet.id);
              navigate(page);
              notify('');
              open('');
            }}
          />
        )}
        {modal === 'profile' && !locked && (
          <Profile
            open={open}
            alerts={alerts}
            initial={nav.initial}
            stations={nav.stations.map((p) => ({ id: p.to, name: t(p.label) }))}
            save={(v) => {
              Store.setItem(pref, v);
              save(v);
            }}
            lock={lock}
            toggleLock={toggleLock}
            signOut={(switchStaff = false) => leave(() => c.close(false, switchStaff))}
          />
        )}
        {modal === 'outlets' && (
          <Sheet title="Select outlet" close={() => open('')}>
            {c.outlets.map((r) => (
              <Button
                key={r.id}
                title={name(r)}
                light={o.id !== r.id}
                onPress={() =>
                  leave(() => {
                    focus(undefined);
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
        {modal === 'services' && serviceAccess && !locked && (
          <Sheet
            list
            title="Service Centre"
            close={() => {
              focusService(undefined);
              open('');
            }}
          >
            <Service
              kitchen={false}
              requestsOnly
              requestId={serviceRef?.outlet === o.id ? serviceRef.id : undefined}
              clearRequest={() => focusService(undefined)}
            />
          </Sheet>
        )}
        {modal === 'device' && (
          <Sheet title="Workspaces" close={() => open('')}>
            {serviceAccess && <Button title="Service Centre" onPress={() => open('services')} />}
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
                        borderColor: active ? green : tint('#e7e4d8'),
                        backgroundColor: active ? tint('#ebeee3') : surface,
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
                              ? tint('#f4ecda')
                              : tint('#eaf0e7'),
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
            <Button light title="My profile" onPress={() => open('profile')} />
          </Sheet>
        )}
        {securityDialogs}
      </StationReceiver>
    </Workspace.Provider>
  );
}
class ScreenGuard extends React.Component<
  React.PropsWithChildren<{ client?: Client }>,
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.client?.lockSession();
    Store.setItem('last.failure', 'render');
  }
  override render() {
    return this.state.failed ? (
      <View style={[s.card, { margin: 30 }]}>
        <Text style={s.h}>Screen unavailable</Text>
        <Text style={s.text}>
          Sign in to restore your work. Review pending payments before retrying.
        </Text>
        <Button title="Return to sign in" onPress={() => this.setState({ failed: false })} />
      </View>
    ) : (
      this.props.children
    );
  }
}
export default function App() {
  const [, redraw] = useState(0);
  useEffect(() => {
    NativeModules.HotelPrinter?.restoreManagedStation?.();
    const unsubscribe = subscribeAppearance(() => redraw((n) => n + 1));
    const scheme = Appearance.addChangeListener(() => updateAppearance());
    return () => {
      unsubscribe();
      scheme.remove();
    };
  }, []);
  const [loaded, error] = useFonts({
    Bold: PlusJakartaSans_800ExtraBold,
    Semi: PlusJakartaSans_600SemiBold,
  });
  const [client, set] = useState<Client>();
  useEffect(() => {
    if (!loaded && !error) return;
    try {
      Client.checkStorage();
      startupReady();
    } catch {
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const device = await NativeModules.HotelPrinter?.diagnostics?.();
        if (device?.managed && device.freeMB > 0) NativeModules.HotelPrinter.reportStartup();
      } catch {
        /* Station will retry */
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [loaded, error]);
  return (
    <ScreenGuard client={client}>
      <LanguageProvider>
        <SafeAreaProvider>
          <StatusBar barStyle={client && !night ? 'dark-content' : 'light-content'} />
          <SafeAreaView style={{ flex: 1, backgroundColor: client ? cream : '#0d312f' }}>
            {(loaded || error) &&
              (client ? (
                <KeyboardAvoidingView behavior="padding" style={s.fill}>
                  <CashierDuty c={client}>
                    {client.localOnly ? <OfflineStation c={client} /> : <Portal client={client} />}
                  </CashierDuty>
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
    </ScreenGuard>
  );
}

import { splitCheckout } from './src/printing';
