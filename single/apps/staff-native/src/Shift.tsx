import { LastSale, Changes } from './Changes';
import { formats } from './i18n';
import { Pressable, Text } from './locale';
import { tint } from './theme';
import { MyWork } from './MyWork';
import { Tools } from './PrintCentre';
import React from 'react';
import { NativeModules, View } from 'react-native';
import { ArrowUpRight, Bell, CloudCheck, CloudOff, Printer, CreditCard } from 'lucide-react-native';
import { Button, green, ink, muted, red, s, useFeed, useWork, name } from './ui';
import { useLanguage } from './locale';
import { navigation } from './policy';
import { paymentTotals } from './mobile';
import { money } from './ui';

export function Shift() {
  const { access, client, o, go, unread, showAlerts, online, refresh } = useWork();
  const { t, locale } = useLanguage();
  const cashier = access.has('cashier');
  const orders = access.pages.some((p) => p.to === '/assisted-orders');
  const kds = access.pages.some((p) => p.to === '/kds');
  const personal = useFeed('/staff/mobile/activity/' + o.id, 60000);
  const devices = useFeed(orders ? '/staff/outlets/' + o.id + '/equipment' : '', 60000);
  const bills = useFeed(cashier ? '/staff/outlets/' + o.id + '/manual-payments' : '', 15000);
  const pending = [
    ...(access.pages.some((p) => p.to === '/runner')
      ? client.records(o, 'delivery:').map((v) => v.value)
      : []),
    ...(orders ? client.jobs(o) : []),
    ...(kds ? client.records(o, 'kds:').map((v) => v.value) : []),
  ];
  const failures = pending.filter((j) => j.problem).length;
  const last = client.read(o, 'last-confirmed');
  const primary = navigation(access, client.profile?.start).initial;
  const next =
    access.pages.find((p) => p.to === primary && p.to !== '/') ??
    access.pages.find((p) => p.to === '/manager') ??
    access.pages.find((p) => p.to !== '/');
  const retry = async () => {
    await client.sync(o);
    refresh();
  };
  const print = client.read(o, 'print-status');
  return (
    <>
      <View style={[s.card, { backgroundColor: '#123d34', borderWidth: 0, gap: 14, padding: 19 }]}>
        <View style={s.row}>
          <Text style={[s.cap, s.fill, { color: '#f4daa0' }]}>{t('My shift')}</Text>
          <Text style={[s.small, { color: tint('#e4efe8') }]}>
            {new Date().toLocaleDateString(locale === 'pcm' ? 'en-NG' : locale, {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
            })}
          </Text>
        </View>
        <View>
          <Text style={[s.title, { color: 'white' }]}>
            {t('Hello')}, {client.user.name.split(' ')[0]}
          </Text>
          <Text style={[s.text, { color: '#d9e7da' }]}>
            {name(o)} · {t(o.isAcceptingOrders ? 'Accepting orders' : 'Orders paused')}
          </Text>
        </View>
        {personal.data?.shift && Date.parse(personal.data.shift.endsAt) > Date.now() && (
          <Text style={[s.text, { color: '#f4daa0' }]}>
            Shift remaining ·{' '}
            {Math.ceil((Date.parse(personal.data.shift.endsAt) - Date.now()) / 60000)} min
          </Text>
        )}
        {next && (
          <Pressable
            accessibilityRole="button"
            style={[s.row, { backgroundColor: tint('#e9d39f'), padding: 13, borderRadius: 14 }]}
            onPress={() => go(next.to)}
          >
            <Text style={[s.text, s.fill, { fontFamily: 'Bold' }]}>{t(next.label)}</Text>
            <ArrowUpRight color={ink} size={19} />
          </Pressable>
        )}
      </View>
      <View style={s.row}>
        {navigation(access)
          .stations.filter((p) => p.to !== '/' && p.to !== next?.to)
          .slice(0, 3)
          .map((p) => (
            <Button key={p.to} small light title={t(p.short)} onPress={() => go(p.to)} />
          ))}
      </View>
      {personal.data && (
        <View style={s.card}>
          <Text style={s.h}>{t('My activity today')}</Text>
          <Text style={s.small}>
            {name(o)} · {personal.data.zone}
          </Text>
          <View style={s.row}>
            {[
              ['Orders placed', personal.data.placed],
              ['Delivered', personal.data.deliveries],
              ['Cash collections', personal.data.collections],
            ].map(
              ([label, count]) =>
                count != null && (
                  <View key={label} style={s.fill}>
                    <Text style={s.title}>{count}</Text>
                    <Text style={s.small}>{t(label)}</Text>
                  </View>
                ),
            )}
          </View>
        </View>
      )}
      <View style={[s.row, { alignItems: 'stretch' }]}>
        <Pressable
          accessibilityRole="button"
          onPress={showAlerts}
          style={[s.card, s.fill, { backgroundColor: tint('#e9e4fa') }]}
        >
          <Bell color="#57497b" size={20} />
          <Text style={s.title}>{unread}</Text>
          <Text style={s.small}>{t('Unread alerts')}</Text>
        </Pressable>
        <View
          style={[
            s.card,
            s.fill,
            { backgroundColor: failures || !online ? tint('#fae3d6') : tint('#deefe7') },
          ]}
        >
          {online ? <CloudCheck color={green} size={21} /> : <CloudOff color={red} size={21} />}
          <Text style={s.title}>{pending.length}</Text>
          <Text style={s.small}>{t('Waiting to sync')}</Text>
        </View>
      </View>
      {bills.data && (
        <Pressable
          accessibilityRole="button"
          onPress={() => go('/assisted-orders/cashier')}
          style={s.card}
        >
          <Text style={s.h}>
            {t('Payments to verify')} · {bills.data.orders.length}
            {bills.data.limited ? '+' : ''}
          </Text>
          {paymentTotals(bills.data.orders).map(([code, amount]) => (
            <Text key={code} style={s.title}>
              {money(amount, code)}
            </Text>
          ))}
        </Pressable>
      )}
      {orders && <LastSale key={'last' + o.id} />}
      {access.has('manager', 'property_admin') && <Changes key={'exceptions' + o.id} />}
      <MyWork key={o.id} />
      <Tools />
      {cashier && bills.status}
      {(orders || kds || access.has('runner')) && (
        <View style={s.card}>
          <View style={s.row}>
            <Text style={[s.cap, s.fill]}>{t('Sync & equipment')}</Text>
            <Button small light disabled={!online} title={t('Sync now')} onPress={retry} />
          </View>
          <Text style={s.small}>
            {t('Last confirmed here')} ·{' '}
            {last ? new Date(last).toLocaleString(formats()) : t('No confirmations yet')}
          </Text>
          {!!client.read(o, 'print-results')?.length && (
            <Text style={s.small}>
              Pending print reports · {client.read(o, 'print-results').length}. Sync sends status
              only.
            </Text>
          )}
          {!!pending.length && (
            <Text style={s.small}>
              Orders · {orders ? client.jobs(o).length : 0} Kitchen ·{' '}
              {kds ? client.records(o, 'kds:').length : 0} Delivery ·{' '}
              {access.pages.some((p) => p.to === '/runner')
                ? client.records(o, 'delivery:').length
                : 0}
            </Text>
          )}
          {!!failures && (
            <Text accessibilityRole="alert" style={[s.text, { color: red }]}>
              {failures} · {t('Needs review')}
            </Text>
          )}
          {!!pending.length && (
            <Button
              light
              small
              title="Review queue"
              onPress={() =>
                go(
                  client.records(o, 'delivery:').length
                    ? '/runner'
                    : kds && client.records(o, 'kds:').length
                      ? '/kds'
                      : '/assisted-orders',
                )
              }
            />
          )}
          {orders && (
            <View style={s.row}>
              <Printer size={18} color={green} />
              <Text style={[s.text, s.fill]}>{t('Counter printer')}</Text>
              <Text style={s.small}>
                {t(
                  !devices.data
                    ? 'Unknown'
                    : devices.data.counter
                      ? 'Configured'
                      : 'Not configured',
                )}
              </Text>
            </View>
          )}
          {cashier && (
            <View style={s.row}>
              <CreditCard size={18} color={green} />
              <Text style={[s.text, s.fill]}>{t('POS terminal')}</Text>
              <Text style={s.small}>
                {t(
                  !devices.data
                    ? 'Unknown'
                    : devices.data.terminal
                      ? 'Configured'
                      : 'Not configured',
                )}
              </Text>
            </View>
          )}
          {print && (
            <Text style={[s.small, { color: print.failed ? red : muted }]}>
              {t(print.failed ? 'Print failed' : 'Print requested')} ·{' '}
              {new Date(print.at).toLocaleString(formats())}
            </Text>
          )}
          {NativeModules.HotelPrinter && (
            <Button
              light
              title="Printer settings"
              onPress={() =>
                NativeModules.HotelPrinter.settingsFor(client.printerKey(o, 'receipt'))
              }
            />
          )}
        </View>
      )}
    </>
  );
}
