import { Field } from './ui';
import { Changes } from './Changes';
import { randomUUID } from 'expo-crypto';
import { remembered, saveCredential, unlockCredential } from './remember32';
import { usePrinterChecks } from './PrintCentre';
import { OutletInbox } from './OutletInbox';
import { formats } from './i18n';
import { Alert, Pressable, Text } from './locale';
import { Supervisor } from './Supervisor';
import { tint, surface, updateAppearance } from './theme';
import { outstanding } from './Control';
import { appVersion } from './updates';
import * as SecureStore from 'expo-secure-store';
import { Linking, useWindowDimensions } from 'react-native';
import { Vibrate } from 'lucide-react-native';
import { feedback } from './feedback';
import React, { useState } from 'react';
import { NativeModules, StyleSheet, Switch, View } from 'react-native';
import {
  ArrowUpRight,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Fingerprint,
  Inbox,
  LogOut,
  Menu,
  PackageCheck,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Store,
  Tablet,
  Utensils,
  Wallet,
} from 'lucide-react-native';
import { STAFF_ACCESS_GROUPS } from '../../../packages/contracts/src/staff-permissions';
import { useLanguage, languages } from './locale';
import { message } from './client';
import { type Alerts } from './alerts';
import { titles, type Entry } from './inbox';
import {
  useWork,
  useFeed,
  Button,
  Choice,
  Sheet,
  green,
  ink,
  muted,
  line,
  gold,
  name,
  s,
} from './ui';

const css = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    minHeight: 65,
    backgroundColor: surface,
    borderBottomWidth: 1,
    borderColor: line,
  },
  tap: { width: 44, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  avatar: {
    borderRadius: 24,
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: green,
    borderWidth: 2,
    borderColor: '#d8e6d9',
  },
  badge: {
    position: 'absolute',
    top: 1,
    right: 1,
    paddingHorizontal: 4,
    minWidth: 20,
    height: 20,
    borderRadius: 12,
    backgroundColor: '#b7342f',
    borderColor: surface,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#28775c' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  group: {
    backgroundColor: surface,
    borderWidth: 1,
    borderColor: line,
    borderRadius: 18,
    padding: 12,
    gap: 6,
  },
  chip: { backgroundColor: tint('#eaf1eb'), padding: 10, borderRadius: 13 },
  hero: { backgroundColor: '#123d34', borderRadius: 21, padding: 18, gap: 15 },
});
const opacity = ({ pressed }: { pressed: boolean }) => ({ opacity: pressed ? 0.62 : 1 });
function Avatar({ large = false }) {
  const { client } = useWork();
  const initials = client.user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => Array.from(p)[0])
    .join('')
    .toUpperCase();
  return (
    <View
      style={[
        css.avatar,
        large && {
          height: 56,
          width: 56,
          borderRadius: 28,
          backgroundColor: gold,
          borderColor: '#f6e5bb',
        },
      ]}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{ fontFamily: 'Bold', fontSize: large ? 19 : 12, color: large ? ink : 'white' }}
      >
        {initials}
      </Text>
    </View>
  );
}
type Open = (modal: string) => void;
export function StaffHeader({ open, unread }: { open: Open; unread: number }) {
  const { client, o, go, online, access } = useWork();
  const { t } = useLanguage();
  const { count, paper } = outstanding(useWork());
  const scan = access.pages.some((p) => p.to === '/assisted-orders');
  const incoming = useFeed(
    scan ? '/staff/mobile/inbox/incoming/' + o.propertyId + '?outletId=' + o.id : '',
    15000,
  );
  const arrivals = incoming.data?.filter((v: any) => v.outletId === o.id && !v.seen).length ?? 0;
  const printers = usePrinterChecks();
  const printCount =
    paper.length +
    ['spool:', 'receipt-queue:', 'review-print:', 'split-output:'].reduce(
      (n, k) => n + client.records(o, k).length,
      0,
    );
  const printerStatus = printers.warning
    ? 'Check printer'
    : printers.data.size === printers.routes.length
      ? 'Printer checked'
      : 'Checking printer';
  const narrow = useWindowDimensions().width < (arrivals ? 440 : 390);
  return (
    <View style={[css.head, narrow && { flexWrap: 'wrap', justifyContent: 'space-between' }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('All pages')}
        style={(state) => [css.tap, opacity(state)]}
        onPress={() => go('/more')}
      >
        <Menu size={22} color={ink} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Select outlet') + ', ' + name(o)}
        style={(state) => [
          narrow ? { width: '80%' } : s.fill,
          { justifyContent: 'center', minHeight: 50 },
          opacity(state),
        ]}
        onPress={() => open('outlets')}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Text
            style={[
              s.text,
              { flexShrink: 1, fontSize: 16, fontFamily: 'Bold', letterSpacing: -0.45 },
            ]}
            numberOfLines={1}
          >
            {name(o)}
          </Text>
          <ChevronDown size={15} color={green} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View
            style={[css.dot, (!online || !o.isAcceptingOrders) && { backgroundColor: '#ad6419' }]}
          />
          <Text numberOfLines={1} style={[s.small, { flexShrink: 1, fontSize: 11 }]}>
            {t(
              !online
                ? 'Offline'
                : o.isAcceptingOrders
                  ? (client.signalMs ?? 0) > 1500
                    ? 'Slow connection'
                    : 'Online'
                  : 'Orders paused',
            )}
          </Text>
        </View>
      </Pressable>
      <Pressable
        style={css.tap}
        accessibilityRole="button"
        accessibilityLabel={t('Sync centre') + ' · ' + count}
        onPress={() => open('sync')}
      >
        <Inbox size={20} color={ink} />
        {count > 0 && (
          <Text
            style={[
              s.cap,
              {
                position: 'absolute',
                right: 0,
                top: 0,
                color: '#fff',
                backgroundColor: '#ae402e',
                paddingHorizontal: 4,
                borderRadius: 8,
              },
            ]}
          >
            {count > 99 ? '99+' : count}
          </Text>
        )}
      </Pressable>
      {arrivals > 0 && scan && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Incoming') + ' · ' + arrivals}
          style={css.tap}
          onPress={() => open('arrivals')}
        >
          <View style={[css.chip, { backgroundColor: green, padding: 7 }]}>
            <Text style={[s.cap, { color: 'white' }]}>{arrivals > 99 ? '99+' : arrivals}</Text>
          </View>
        </Pressable>
      )}
      {printers.routes.length > 0 && (
        <Pressable
          style={css.tap}
          accessibilityRole="button"
          accessibilityLabel={t('Print centre') + ' · ' + t(printerStatus) + ' · ' + printCount}
          onPress={() => open('printers')}
        >
          <Printer size={20} color={printers.warning ? '#b45b28' : ink} />
          {!!printCount && (
            <Text
              style={[
                s.cap,
                {
                  position: 'absolute',
                  right: 0,
                  top: 0,
                  borderRadius: 6,
                  backgroundColor: green,
                  color: 'white',
                  paddingHorizontal: 3,
                },
              ]}
            >
              {Math.min(99, printCount)}
            </Text>
          )}
          {!printCount && printers.data.size > 0 && !printers.warning && (
            <View style={[css.dot, { position: 'absolute', right: 4, top: 3 }]} />
          )}
          {!printCount && printers.warning && (
            <View
              style={[
                css.dot,
                { position: 'absolute', top: 3, right: 4, backgroundColor: '#ba482c' },
              ]}
            />
          )}
        </Pressable>
      )}
      {scan && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Scan QR')}
          style={(state) => [css.tap, opacity(state)]}
          onPress={() => open('scan')}
        >
          <View style={[css.chip, { padding: 8 }]}>
            <QrCode size={21} color={green} />
          </View>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Notifications') + ', ' + unread + ' ' + t('unread')}
        style={(state) => [css.tap, opacity(state)]}
        onPress={() => open('alerts')}
      >
        <Bell size={22} color={ink} />
        {unread > 0 && (
          <View style={css.badge}>
            <Text
              style={{ fontFamily: 'Bold', fontSize: 10, color: 'white' }}
              maxFontSizeMultiplier={1.2}
            >
              {unread > 99 ? '99+' : unread}
            </Text>
          </View>
        )}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('My profile')}
        style={(state) => [css.tap, opacity(state)]}
        onPress={() => open('profile')}
      >
        <Avatar />
      </Pressable>
    </View>
  );
}

function Setting({
  title,
  value,
  toggle,
  icon: Icon,
  disabled = false,
}: {
  title: string;
  value: boolean;
  toggle: () => Promise<void>;
  icon: typeof Bell;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <View style={css.row}>
      <Icon size={20} color={green} />
      <Text style={[s.text, s.fill]}>{t(title)}</Text>
      <Switch
        accessibilityLabel={t(title)}
        disabled={disabled}
        trackColor={{ true: green }}
        value={value}
        onValueChange={() => void toggle().catch((e) => Alert.alert(message(e)))}
      />
    </View>
  );
}
import * as notifications from './push';
import { tones, playTone, toneFor, toneGroups, soundVolume } from './tones';
function Sound({ alerts: a }: { alerts: Alerts }) {
  const { client, o } = useWork();
  const [event, select] = useState('placed');
  const [info, showHealth] = useState<{
    notifications: boolean;
    channels: number;
    blocked: number;
    silent: number;
    unrestricted: boolean;
    batteryPct: number;
    powerSave: boolean;
    channelDetail: string;
  }>();
  const stamp = (n: number) => (n ? new Date(n).toLocaleString(formats()) : '—');
  const [pattern, vibrate] = useState(
    () => SecureStore.getItem('vibration.' + client.user.id + '.placed') || 'short',
  );
  const groupOf = (name: string) =>
    toneGroups.find((v) => tones.indexOf(name) >= v.from && tones.indexOf(name) < v.to)?.group ??
    'Classic';
  const [group, changeGroup] = useState(() => groupOf(toneFor(client.user.id)));
  const bar = React.useRef(1);
  function saveVolume(value: number) {
    const percent = Math.max(5, Math.min(100, value));
    adjust(percent);
    SecureStore.setItem('sound.volume.' + client.user.id, String(percent));
  }
  const [volume, adjust] = useState(() => soundVolume(client.user.id));
  const options = toneGroups.find((v) => v.group === group)!;
  const [tone, setTone] = useState(() => toneFor(client.user.id));
  const [repeat, delay] = useState(
    () => SecureStore.getItem('repeatMinutes.' + client.user.id) ?? '2',
  );
  const { t } = useLanguage();
  return (
    <View>
      {NativeModules.HotelPrinter?.diagnostics && (
        <View style={s.card}>
          <Button
            title="Notification health"
            small
            light
            onPress={async () => showHealth(await NativeModules.HotelPrinter.diagnostics())}
          />
          {info && (
            <>
              <Text style={s.text}>
                {info.notifications ? 'Notifications allowed' : 'Notifications disabled'} ·{' '}
                {info.unrestricted ? 'Battery unrestricted' : 'Check battery restrictions'}
              </Text>
              <Text style={s.small}>
                Channels · {info.channels} · Blocked · {info.blocked} · Silent · {info.silent}
              </Text>
              {!!info.channelDetail && <Text style={s.small}>{info.channelDetail}</Text>}
              <Text style={s.small}>
                Last in-app push · {stamp(Number(SecureStore.getItem('device.lastPush')))}
              </Text>
              <Text style={s.small}>
                Last opened here · {stamp(client.read(o, 'alert-opened'))}
              </Text>
              <Text style={s.small}>Test accepted · {stamp(client.read(o, 'test-sent'))}</Text>
              <Text style={s.small}>Test acknowledged · {stamp(client.read(o, 'test-ack'))}</Text>
              <Text style={s.cap}>
                {t('Battery')} · {info.batteryPct < 0 ? '—' : info.batteryPct + '%'}{' '}
                {info.powerSave ? t('Power saving') : ''}
              </Text>
              {(client.read(o, 'test-sent') ?? 0) > (client.read(o, 'test-ack') ?? 0) && (
                <Text accessibilityLiveRegion="polite" style={s.text}>
                  Waiting for a test tap
                </Text>
              )}
              {(client.read(o, 'activity.alerts') ?? [])
                .slice(0, 8)
                .map((e: { at: number; status: string }, i: number) => (
                  <Text key={i} style={s.small}>
                    {stamp(e.at)} · {t(e.status)}
                  </Text>
                ))}
              <Button
                light
                small
                title="Report alert issue"
                onPress={() =>
                  Alert.alert('Report alert issue', 'Notify the outlet supervisor?', [
                    { text: 'Cancel' },
                    {
                      text: 'Send',
                      onPress: async () => {
                        try {
                          await client.api('/staff/mobile/station/' + o.id, {
                            type: 'incident',
                            status: 'open',
                            note: 'Check staff notification delivery and device settings',
                            id: randomUUID(),
                            previous: null,
                          });
                          client.event(o, 'alerts', 'Reported');
                          Alert.alert('Reported');
                        } catch {
                          Alert.alert('Unable to send');
                        }
                      },
                    },
                  ])
                }
              />
            </>
          )}
        </View>
      )}
      <Setting
        title="Order alerts"
        icon={a.on ? BellRing : BellOff}
        value={a.on}
        toggle={a.toggle}
        disabled={a.changing}
      />
      <Text style={s.small}>
        {t(
          a.on
            ? a.remote
              ? 'Push enabled'
              : 'Sound while the app is open'
            : 'Sound off · Inbox still updates',
        )}
      </Text>
      {NativeModules.HotelPrinter?.playTone && (
        <>
          <Choice
            label="Alert type"
            items={[
              { id: 'placed', name: 'New orders' },
              { id: 'ready', name: 'Ready for delivery' },
              { id: 'payment', name: 'Payment review' },
            ]}
            value={event}
            set={(v) => {
              select(v);
              setTone(toneFor(client.user.id, v));
              changeGroup(groupOf(toneFor(client.user.id, v)));
              vibrate(SecureStore.getItem('vibration.' + client.user.id + '.' + v) || 'short');
            }}
          />
          <Choice
            label="Tone vibration"
            value={pattern}
            items={['silent', 'short', 'double', 'long'].map((id) => ({ id, name: id }))}
            set={(v) => {
              SecureStore.setItem('vibration.' + client.user.id + '.' + event, v);
              vibrate(v);
              feedback(client.user.id, false, event);
            }}
          />
          <Choice
            label="Sound group"
            value={group}
            set={changeGroup}
            items={toneGroups.map(({ group: id }) => ({ id, name: id }))}
          />
          <Text style={s.small}>{tone || t('System default')}</Text>
          <Choice
            label="In-app tone"
            value={groupOf(tone) === group && tone ? tone : !tone ? 'system' : ''}
            items={[
              { id: 'system', name: 'System default' },
              ...tones.slice(options.from, options.to).map((id) => ({ id, name: id })),
            ]}
            set={(v) => {
              const choice = v === 'system' ? '' : v;
              SecureStore.setItem(
                'tone.' + client.user.id + (event === 'placed' ? '' : '.' + event),
                choice,
              );
              setTone(choice);
              playTone(choice, client.user.id);
            }}
          />
          {tone ? (
            <>
              <Text style={s.cap}>In-app volume · {volume}%</Text>
              <View
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel="In-app volume"
                accessibilityValue={{ min: 5, max: 100, now: volume }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={(e) =>
                  saveVolume(volume + (e.nativeEvent.actionName === 'increment' ? 5 : -5))
                }
                onStartShouldSetResponder={() => true}
                onMoveShouldSetResponder={() => true}
                onResponderGrant={(e) =>
                  saveVolume(Math.round((e.nativeEvent.locationX / bar.current) * 20) * 5)
                }
                onResponderMove={(e) =>
                  saveVolume(Math.round((e.nativeEvent.locationX / bar.current) * 20) * 5)
                }
                onLayout={(e) => {
                  bar.current = e.nativeEvent.layout.width;
                }}
                style={{ height: 44, justifyContent: 'center' }}
              >
                <View
                  pointerEvents="none"
                  style={{ height: 8, borderRadius: 6, backgroundColor: muted }}
                >
                  <View
                    style={{
                      width: (volume + '%') as any,
                      height: 8,
                      backgroundColor: green,
                      borderRadius: 6,
                    }}
                  >
                    <View
                      style={{
                        alignSelf: 'flex-end',
                        marginTop: -6,
                        width: 20,
                        height: 20,
                        borderRadius: 12,
                        backgroundColor: green,
                      }}
                    />
                  </View>
                </View>
              </View>
              <Button
                small
                light
                title="Preview tone"
                onPress={() => playTone(tone, client.user.id)}
              />
            </>
          ) : null}
          <Text style={s.small}>
            Android controls volume for background notifications. Save a tone, then select it under
            Sound for this alert.
          </Text>
          {NativeModules.HotelPrinter?.alertSettings && (
            <>
              {!!tone && tones.includes(tone) && (
                <Button
                  light
                  small
                  title="Save tone to Android"
                  onPress={async () => {
                    const saved = await NativeModules.HotelPrinter.installTone(
                      tones.indexOf(tone) + 1,
                    );
                    Alert.alert('Saved tone', saved);
                  }}
                />
              )}
              <Button
                small
                light
                title="Local sound test"
                onPress={async () => {
                  if (!(await notifications.permission(true)))
                    throw Error('Enable Android notifications first.');
                  notifications.local(event, o.id, 'Sound check', 'Test alert · ' + event);
                }}
              />
              <Button
                small
                light
                title="Send Firebase test"
                onPress={async () => {
                  if (!(await notifications.permission(true)))
                    throw Error('Enable Android notifications first.');
                  await client.api('/staff/mobile/station/' + o.id, { type: 'test' });
                  client.save(o, 'test-sent', Date.now());
                  client.event(o, 'alerts', 'Accepted by Firebase');
                  Alert.alert(
                    'Accepted by Firebase',
                    'Tap the test notification to acknowledge delivery.',
                  );
                }}
              />
              <Button
                small
                light
                title="Background sound settings"
                onPress={() => NativeModules.HotelPrinter.alertSettings(event)}
              />
              <Button
                small
                light
                title="Supervisor alert settings"
                onPress={() => NativeModules.HotelPrinter.alertSettings('supervisor')}
              />
            </>
          )}
          <Choice
            label="Repeat interval when enabled"
            value={repeat}
            items={['1', '2', '5', '10'].map((id) => ({ id, name: id + ' min' }))}
            set={(id) => {
              delay(id);
              SecureStore.setItem('repeatMinutes.' + client.user.id, id);
            }}
          />
          <Text style={s.small}>Background notifications use Android sound settings.</Text>
        </>
      )}
    </View>
  );
}
function Row({
  title,
  icon: Icon,
  press,
  detail,
}: {
  title: string;
  icon: typeof Menu;
  press: () => void;
  detail?: string;
}) {
  const { t } = useLanguage();
  return (
    <Pressable
      style={(state) => [css.row, opacity(state)]}
      accessibilityRole="button"
      onPress={press}
    >
      <Icon size={20} color={green} />
      <View style={s.fill}>
        <Text style={s.text}>{t(title)}</Text>
        {!!detail && <Text style={s.small}>{detail}</Text>}
      </View>
      <ChevronRight size={17} color={muted} />
    </Pressable>
  );
}
export function Profile({
  open,
  alerts,
  initial,
  stations,
  save,
  lock,
  toggleLock,
  signOut,
}: {
  open: Open;
  alerts: Alerts;
  initial: string;
  stations: { id: string; name: string }[];
  save: (id: string) => void;
  lock: boolean;
  toggleLock: () => Promise<void>;
  signOut: (switchStaff?: boolean) => void;
}) {
  const { client, access, o, go } = useWork();
  const { t, locale, change, scale, resize } = useLanguage();
  const hotel = useFeed('/staff/hotel-information/' + o.propertyId).data;
  const [mode, remember] = useState(remembered);
  const key = 'feedback.' + client.user.id;
  const policy = useFeed(access.has('cashier') ? '/staff/mobile/printing/' + o.id : '', 30000);
  const [appearance, setAppearance] = useState(SecureStore.getItem('staff.theme') ?? 'heritage');
  const [awake, setAwake] = useState(!!client.read(o, 'awake'));
  const [background, allowBackground] = useState(!!client.read(o, 'background-prep'));
  const [automatic, setAutomatic] = useState(!!client.read(o, 'auto-print'));
  const [repeat, setRepeat] = useState(client.read(o, 'repeat') === true);
  const [health, setHealth] = useState<Record<string, string>>({});
  const [vibrate, toggle] = useState(() => SecureStore.getItem(key) !== 'off');
  const roles = [
    ...new Set(
      access.roles.map(
        (r) =>
          STAFF_ACCESS_GROUPS.find((g) => g.role === r.role)?.name ?? r.role.replaceAll('_', ' '),
      ),
    ),
  ];
  return (
    <Sheet title="My profile" close={() => open('')}>
      <View style={css.hero}>
        <View style={css.row}>
          <Avatar large />
          <View style={s.fill}>
            <Text verbatim style={[s.h, { color: 'white' }]}>
              {client.user.name}
            </Text>
            <Text selectable style={[s.small, { color: '#d0e4d7' }]}>
              {client.user.email}
            </Text>
          </View>
        </View>
        <View style={[s.row, { borderTopWidth: 1, borderColor: '#3c6057', paddingTop: 13 }]}>
          {roles.map((role) => (
            <Text key={role} style={[s.small, { color: gold, fontFamily: 'Bold' }]}>
              {t(role)}
            </Text>
          ))}
          <Text verbatim style={[s.small, { color: '#f5fbf7' }]}>
            {name(o)}
          </Text>
        </View>
      </View>
      <View style={css.group}>
        <Row title="Change outlet" icon={Store} detail={name(o)} press={() => open('outlets')} />
        <Row title="My account security" icon={ShieldCheck} press={() => go('/security')} />
        {hotel && (
          <View style={s.card}>
            <Text verbatim style={s.h}>
              {hotel.displayName}
            </Text>
            <Text verbatim style={s.small}>
              {[hotel.tagline, hotel.address, hotel.phone, hotel.email, hotel.websiteUrl]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
        )}
        <Row
          title="App updates"
          icon={PackageCheck}
          detail={'v' + appVersion + ' · ' + alerts.updates.detail}
          press={alerts.updates.check}
        />
        <Choice
          label="Appearance"
          items={[
            { id: 'heritage', name: 'Heritage' },
            { id: 'ocean', name: 'Ocean' },
            { id: 'plum', name: 'Plum' },
            { id: 'night', name: 'Night' },
            { id: 'auto', name: 'System theme' },
          ]}
          value={appearance}
          set={(v) => {
            SecureStore.setItem('staff.theme', v);
            setAppearance(v);
            updateAppearance();
          }}
        />
        <Setting
          title="Keep screen awake"
          icon={Vibrate}
          value={awake}
          toggle={async () => {
            client.save(o, 'awake', !awake);
            setAwake(!awake);
            client.onChange();
          }}
        />
        <Supervisor alerts={alerts} settings />
        <Text style={s.h}>Device support</Text>
        <Text style={s.small}>
          Server response · {client.signalMs ?? '—'} ms · Report an issue to QR Admin at the next
          device check-in.
        </Text>
        <View style={s.row}>
          {['paper', 'payment', 'network', 'device', 'resolved'].map((type) => (
            <Button
              small
              light
              key={type}
              title={type === 'resolved' ? 'Mark resolved' : type.toUpperCase()}
              onPress={() => {
                client.save(o, 'incident', { type, at: Date.now() });
                Alert.alert('Saved for next check-in', type);
              }}
            />
          ))}
        </View>
        {client.profile?.kiosk &&
          client.profile.outletId === o.id &&
          client.profile.routes.some((r) => r.prep && r.silent) && (
            <>
              <Setting
                title="Background preparation"
                value={background}
                icon={Printer}
                toggle={async () => {
                  client.save(o, 'background-prep', !background);
                  allowBackground(!background);
                }}
              />
              <Text style={s.small}>
                Only while signed in on this dedicated till with device lock off. Android may
                suspend the app. Use a print gateway for unattended service.
              </Text>
            </>
          )}
        <Setting title="Device lock" value={lock} toggle={toggleLock} icon={Fingerprint} />
        {mode !== 'none' && SecureStore.canUseBiometricAuthentication() && (
          <Setting
            title="Biometric sign-in"
            value={mode === 'bio'}
            icon={Fingerprint}
            toggle={async () => {
              const current = await unlockCredential();
              if (current.id !== client.user.id) throw Error('Sign in again');
              const next = mode === 'bio' ? 'device' : 'bio';
              await saveCredential(next, current.secret, current.id);
              remember(next);
              if (next === 'bio' && !lock) await toggleLock();
            }}
          />
        )}
        <Text style={s.small}>
          {mode === 'none' ? 'This session only' : 'Keep me signed in'} · {appVersion}
        </Text>
      </View>
      <Text style={s.cap}>{t('Preferences')}</Text>
      <View style={[css.group, { gap: 14 }]}>
        {client.profile?.name && <Text style={s.h}>{client.profile.name} · QR Admin</Text>}
        {client.profile?.start ? (
          <Text style={s.small}>
            {stations.find((v) => v.id === client.profile?.start)?.name || 'Automatic'}
          </Text>
        ) : (
          <Choice label="Open after sign-in" value={initial} set={save} items={stations} />
        )}
        <Choice label="Language" items={languages} value={locale} set={change} />
        <Choice
          label="Text size"
          value={String(scale)}
          items={[
            { id: '1', name: 'System default' },
            { id: '1.1', name: '110%' },
            { id: '1.2', name: '120%' },
          ]}
          set={(v) => resize(Number(v))}
        />
        {alerts.supported && (
          <>
            <Sound alerts={alerts} />
            <Button
              small
              light
              title="Notification diagnostics"
              onPress={async () => {
                const info = await NativeModules.HotelPrinter?.diagnostics?.();
                Alert.alert(
                  'Notification diagnostics',
                  [
                    alerts.remote ? 'Push registered' : 'No push registration',
                    alerts.on ? 'Alert sounds on' : 'Alert sounds off',
                    info?.notifications ? 'Notifications allowed' : 'Check notification permission',
                    'Android channels · ' +
                      (info?.channels ?? 0) +
                      ' · Blocked ' +
                      (info?.blocked ?? 0) +
                      ' · Silent ' +
                      (info?.silent ?? 0),
                    info?.powerSave ? 'Power saving on' : 'Power saving off',
                    alerts.failed ? 'Refresh failed' : 'Inbox available',
                  ].join('\n'),
                  [
                    { text: 'Close' },
                    { text: 'Settings', onPress: () => void Linking.openSettings() },
                  ],
                );
              }}
            />
          </>
        )}
        <Setting
          title="Vibration feedback"
          icon={Vibrate}
          value={vibrate}
          toggle={async () => {
            SecureStore.setItem(key, vibrate ? 'off' : 'on');
            toggle(!vibrate);
            if (!vibrate) feedback(client.user.id);
          }}
        />
        {alerts.supported && (
          <Setting
            title="Repeat unread alerts"
            icon={Bell}
            value={repeat}
            toggle={async () => {
              client.save(o, 'repeat', !repeat);
              setRepeat(!repeat);
            }}
          />
        )}
        <Text style={s.small}>
          {t(
            alerts.on
              ? alerts.remote
                ? 'Push connected'
                : 'Local alerts only'
              : 'Notifications off',
          )}{' '}
          · {t(alerts.failed ? 'Refresh failed' : 'Inbox')} · {alerts.unread}
        </Text>
        <Row title="Notification settings" icon={Bell} press={() => void Linking.openSettings()} />
      </View>
      {!!NativeModules.HotelPrinter && (
        <View style={css.group}>
          <Text style={s.cap}>{t('Printer settings')}</Text>
          {['receipt', 'kitchen', 'bar'].map((role, i) => (
            <Row
              key={role}
              icon={Printer}
              title={['Receipt printer', 'Kitchen printer', 'Bar printer'][i]!}
              detail={health[role]}
              press={() => NativeModules.HotelPrinter.settingsFor(client.printerKey(o, role))}
            />
          ))}
          <Button
            light
            title="Check printers"
            onPress={async () => {
              const result: Record<string, string> = {};
              for (const role of ['receipt', 'kitchen', 'bar'])
                result[role] = await NativeModules.HotelPrinter.printerStatus(
                  client.printerKey(o, role),
                );
              setHealth(result);
            }}
          />
          {access.has('cashier') && (
            <Setting
              title={
                policy.data?.automatic.sales === false
                  ? 'Automatic receipts off in QR Admin'
                  : 'Print after collection'
              }
              disabled={policy.data?.automatic.sales === false}
              icon={Printer}
              value={automatic && policy.data?.automatic.sales !== false}
              toggle={async () => {
                client.save(o, 'auto-print', !automatic);
                setAutomatic(!automatic);
              }}
            />
          )}
          <Row
            icon={Tablet}
            title="Pin or unpin this app"
            press={() => NativeModules.HotelPrinter.kiosk()}
          />
        </View>
      )}
      {!!client.profile && <StationPin />}
      <Button
        light
        title="Switch staff"
        onPress={() => {
          const hold = client.updateHolds();
          if (hold.pending || hold.printing)
            return Alert.alert(
              'Finish pending work',
              'Check the sync centre before switching staff.',
            );
          SecureStore.setItem('switch.badge', 'yes');
          signOut(true);
        }}
      />
      <Button
        danger
        light
        title="Sign out"
        icon={<LogOut color="#a33628" size={17} />}
        onPress={() => signOut()}
      />
    </Sheet>
  );
}

export function InboxSheet({
  switchTo,
  alerts: a,
  close,
  visit,
}: {
  alerts: Alerts;
  close: () => void;
  switchTo: (id: string) => void;
  visit: (path: string, number: string) => void;
}) {
  const { o, online } = useWork();
  const { t } = useLanguage();
  const [only, filter] = useState(false);
  const [limit, more] = useState(15);
  const [category, choose] = useState('');
  const [query, findAlert] = useState('');
  const entries = a.entries.filter(
    (e) =>
      [e.number, t(titles[e.type]), e.resolved ? t('No longer in queue') : '']
        .join(' ')
        .toLowerCase()
        .includes(query.trim().replace(/^#/, '').toLowerCase()) &&
      (!only || !e.read) &&
      (!category || category === e.type),
  );
  function alertRow(e: Entry) {
    const Icon = e.type === 'ready' ? PackageCheck : e.type === 'payment' ? Wallet : Utensils;
    const target = !e.resolved && a.feeds.find((f) => f.type === e.type)?.workspace;
    return (
      <Pressable
        key={e.id}
        accessibilityRole="button"
        accessibilityLabel={[t(titles[e.type]), e.number, t(e.read ? 'Read' : 'unread')].join(', ')}
        onPress={() => {
          a.mark(e.id);
          if (target) visit(target, e.number);
        }}
        style={(state) => [
          css.row,
          {
            backgroundColor: e.read ? surface : tint('#ebf3ee'),
            padding: 12,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: e.read ? line : '#c3dacb',
          },
          opacity(state),
        ]}
      >
        <View
          style={[
            css.chip,
            {
              backgroundColor:
                e.type === 'ready'
                  ? '#d8eadd'
                  : e.type === 'payment'
                    ? tint('#e7e5f7')
                    : tint('#f6e7c8'),
            },
          ]}
        >
          <Icon size={20} color={ink} />
        </View>
        <View style={s.fill}>
          <Text style={[s.text, { fontFamily: e.read ? 'Semi' : 'Bold' }]}>
            {t(titles[e.type])}
          </Text>
          <Text style={s.small}>
            {e.number} ·{' '}
            {new Date(e.time).toLocaleTimeString(formats(), { hour: '2-digit', minute: '2-digit' })}
          </Text>
          {e.resolved && <Text style={s.small}>{t('No longer in queue')}</Text>}
        </View>
        {!e.read && <View style={css.dot} />}
        {target && <ArrowUpRight size={16} color={green} />}
      </Pressable>
    );
  }
  return (
    <Sheet title="Notifications" close={close}>
      <Changes key={'updates' + o.id} />
      <OutletInbox key={o.id} switchTo={switchTo} />
      <Text style={s.small}>
        {t(a.remote ? 'Push enabled' : a.on ? 'Foreground only' : 'Notifications off')} ·{' '}
        {t('Supervisor alerts')} {a.escalated}
      </Text>
      <Supervisor key={o.id} alerts={a} />
      <Field
        label="Search notifications"
        value={query}
        onChangeText={(v) => {
          findAlert(v);
          more(15);
        }}
      />
      <View style={css.row}>
        <View style={s.fill}>
          <Text style={s.h}>
            {a.unread} {t('unread')}
          </Text>
          <Text verbatim style={s.small}>
            {name(o)}
          </Text>
        </View>
        {a.supported && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Refresh')}
            style={css.tap}
            disabled={!online || a.busy}
            onPress={a.refresh}
          >
            <RefreshCw color={online && !a.busy ? green : muted} size={19} />
          </Pressable>
        )}
      </View>
      {a.supported && (
        <View style={css.group}>
          <Sound alerts={a} />
        </View>
      )}
      {online && a.localOnly && (
        <Text style={s.small}>{t('Read status saved on this device')}</Text>
      )}
      {!online || a.failed ? (
        <Text accessibilityRole="alert" style={s.small}>
          {t(online ? 'Some alerts could not refresh' : 'Offline · Saved alerts')}
        </Text>
      ) : null}
      {a.supported && (
        <View style={s.row}>
          <Button
            small
            title="All"
            light={only || !!category}
            onPress={() => {
              choose('');
              filter(false);
            }}
          />
          {Array.from(new Set(a.entries.map((e) => e.type))).map((k) => (
            <Button
              small
              key={k}
              title={
                t(titles[k]) +
                ' · ' +
                a.entries.filter((e) => e.type === k && (!only || !e.read)).length
              }
              light={category !== k}
              onPress={() => {
                choose(category === k ? '' : k);
                more(15);
              }}
            />
          ))}
          <Button small title="Unread" light={!only} onPress={() => filter(true)} />
          {!!a.unread && (
            <Button
              small
              title="Mark all read"
              light
              icon={<CheckCheck size={16} color={green} />}
              onPress={() => a.mark()}
            />
          )}
        </View>
      )}
      {!entries.length && (
        <View style={{ alignItems: 'center', paddingVertical: 24, gap: 10 }}>
          <Inbox color={green} size={34} />
          <Text style={[s.text, { textAlign: 'center' }]}>
            {t(
              !a.supported
                ? 'No order alerts for this role'
                : a.busy
                  ? 'Checking for updates'
                  : only
                    ? 'All caught up'
                    : 'No recent alerts',
            )}
          </Text>
        </View>
      )}
      {entries.slice(0, limit).map(alertRow)}
      {entries.length > limit && (
        <Button light title="Show more" onPress={() => more(limit + 15)} />
      )}
    </Sheet>
  );
}

function StationPin() {
  const { client, online } = useWork();
  const [open, toggle] = useState(false),
    [pin, set] = useState(''),
    [password, enter] = useState('');
  const clear = () => {
    toggle(false);
    set('');
    enter('');
  };
  async function change(remove: boolean) {
    try {
      await client.api(
        '/auth/profiles',
        remove ? { action: 'remove', password } : { action: 'save', pin, password },
      );
      (await import('./offline32')).clearGrant();
      Alert.alert(remove ? 'Station PIN removed' : 'Station PIN saved');
    } finally {
      clear();
    }
  }
  return (
    <View style={s.card}>
      <Button
        light
        title={open ? 'Cancel' : 'Manage station PIN'}
        disabled={!online && !open}
        onPress={() => (open ? clear() : toggle(true))}
      />
      {open && (
        <>
          <Text style={s.small}>
            Save your name on this approved station. A connection and any required verification code
            are still needed.
          </Text>
          <Field
            secureTextEntry
            autoComplete="off"
            label="Current password"
            value={password}
            onChangeText={enter}
          />
          <Field
            secureTextEntry
            autoComplete="off"
            keyboardType="number-pad"
            label="New six-digit PIN"
            maxLength={6}
            value={pin}
            onChangeText={set}
          />
          <Button
            title="Save PIN"
            disabled={!online || !password || !/^\d{6}$/.test(pin)}
            onPress={() => change(false)}
          />
          <Button
            danger
            light
            title="Remove saved profile"
            disabled={!online || !password}
            onPress={() => change(true)}
          />
        </>
      )}
    </View>
  );
}
