import { reloadAppAsync } from 'expo';
import { maintenanceAllowed } from './pilot22';
import { printerHealth, stats } from './readiness';
import { Alert } from './localized-alert';
import {
  NativeModules,
  DeviceEventEmitter,
  PermissionsAndroid,
  Platform,
  AppState,
  Linking,
} from 'react-native';
import * as Store from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import type { Client } from './client';

export const appVersion = '3.4.1';
const launched = Date.now();
export function startupReady() {
  Store.setItem('startup.ms', String(Math.min(86400000, Math.max(1, Date.now() - launched))));
}
let downloading = false;
const messages = {
  current: 'Up to date',
  unassigned: 'No update assigned',
  ready: 'Update available',
  pending: 'Sync orders and resolve pending payments or actions first',
  printing: 'Finish printing and sync print results first',
  open_shift: 'Close your cashier shift first',
  scheduled: 'Scheduled',
  paused: 'Updates paused by the hotel',
};
type Check = {
  shiftOpen?: boolean;
  status: keyof typeof messages;
  target: string | null;
  probe?: string;
  restart?: string;
  url?: string;
  sha256?: string;
  window?: string;
  notes?: string;
  minutes: number;
};
export function useUpdates(
  client: Client,
  online: boolean,
  outlet?: import('./policy').Outlet,
  idle?: () => number,
) {
  const idleNow = useRef(idle);
  idleNow.current = idle;
  const [detail, set] = useState('Check for updates');
  const defer = useRef(() => {});
  const request = useRef(() => {});
  useEffect(() => {
    if (!online) {
      set('Connect and unlock to check for updates');
      return;
    }
    let active = true,
      busy = false;
    let timer: ReturnType<typeof setTimeout>;
    let countdown: ReturnType<typeof setTimeout> | undefined;
    let later = 0;
    defer.current = () => {
      later = Date.now() + 1800000;
      clearTimeout(countdown);
      countdown = undefined;
      set('Maintenance deferred');
    };
    const valid = () => active && !client.closed && AppState.currentState === 'active';
    async function check(manual = false, expected?: string) {
      if (!valid() || busy) return;
      busy = true;
      clearTimeout(timer);
      if (manual) set('Checking…');
      let minutes = 5;
      try {
        const holdsNow = client.updateHolds();
        const device = outlet && (await NativeModules.HotelPrinter?.diagnostics?.());
        if (Store.getItem('stage.state') === 'downloading' && !downloading)
          Store.setItem('stage.state', 'failed');
        const installed = Store.getItem('stage.target') === appVersion;
        if (installed && device && Store.getItem('stage.checked') !== appVersion) {
          // A signed-in session, operational local database and bridge are all required.
          Store.setItem('stage.checked', appVersion);
          if (outlet)
            client.save(outlet, 'last-upgrade', {
              at: Date.now(),
              version: appVersion,
              holds: holdsNow,
            });
          Alert.alert(
            'Update installed',
            holdsNow.pending || holdsNow.printing
              ? 'Open Sync centre to review pending work before using the till.'
              : 'Check the outlet and print a test ticket before starting service.',
          );
        }
        const incident = outlet && client.read(outlet, 'incident');
        const health =
          device && outlet
            ? {
                incident: incident?.type,
                incidentAt: incident?.at,
                lastExit: device.exit,
                exitAt: device.at,
                batteryPct:
                  device.batteryPct >= 0 && device.batteryPct <= 100
                    ? device.batteryPct
                    : undefined,
                powerSave: device.powerSave,
                blockedChannels: device.blocked,
                station: client.profile?.lockStation ? client.profile.station : 'all',
                startupMs: Number(Store.getItem('startup.ms')) || undefined,
                unresolved:
                  client.jobs(outlet).filter((j) => j.problem).length +
                  client.records(outlet, 'review-print:').length,
                acknowledgedAt: client.read(outlet, 'test-ack') || undefined,
                lastPushAt: Number(Store.getItem('device.lastPush')) || undefined,
                lastOpenedAt: client.read(outlet, 'alert-opened') || undefined,
                printReview: client.records(outlet, 'review-print:').length,
                signalMs: client.signalMs,
                probe: client.read(outlet, 'probe') ?? undefined,
                freeMB: Math.floor(device.freeMB),
                notifications:
                  device.notifications !== false &&
                  (Number(Platform.Version) < 33 ||
                    (await PermissionsAndroid.check(
                      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
                    ))),
                printMs: client.history(outlet)[0]?.elapsedMs,
                p95Ms: stats(client.history(outlet)).p95Ms,
                routes: ['receipt', 'kitchen', 'bar'].flatMap((route) => {
                  const check = client.printerHealth.get(client.printerKey(outlet, route));
                  return check && Date.now() - check.checkedAt < 300000 ? [check] : [];
                }),
                waiting:
                  client.jobs(outlet).length +
                  client.records(outlet, 'spool:').length +
                  client.records(outlet, 'receipt-queue:').length +
                  client.records(outlet, 'review-print:').length,
                installation: installed ? 'installed' : Store.getItem('stage.state') || 'idle',
              }
            : undefined;

        const result: Check = await client.api('/staff/mobile/update', {
          ...holdsNow,
          ...(health ? { health } : {}),
        });
        if (!valid()) return;
        if (health)
          NativeModules.HotelPrinter?.stationReport?.(
            !!holdsNow.pending,
            !!holdsNow.printing,
            result.shiftOpen ?? result.status === 'open_shift',
            health.notifications,
            health.routes.length,
          );
        if (
          result.restart &&
          outlet &&
          result.status !== 'ready' &&
          !client.paused &&
          client.read(outlet, 'lastReload') !== result.restart
        ) {
          const id = result.restart;
          client.save(outlet, 'lastReload', id);
          Alert.alert(
            'Maintenance',
            'QR Admin requested a Staff reload. Finish sales before continuing.',
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Reload Staff',
                onPress: async () => {
                  try {
                    const current = client.updateHolds();
                    if (
                      !valid() ||
                      client.paused ||
                      current.printing ||
                      current.pending ||
                      downloading
                    )
                      throw Error();
                    const check: Check = await client.api('/staff/mobile/update', {
                      ...current,
                      health,
                    });
                    if (
                      check.restart !== id ||
                      !valid() ||
                      client.paused ||
                      client.updateHolds().pending ||
                      client.updateHolds().printing ||
                      downloading
                    )
                      throw Error();
                    await reloadAppAsync();
                  } catch {
                    Alert.alert('Maintenance', 'Check pending work and your connection.');
                  }
                },
              },
            ],
          );
          return;
        }
        if (result.status !== 'ready' && countdown) {
          clearTimeout(countdown);
          countdown = undefined;
        }
        if (result.probe && health && outlet && valid() && !holdsNow.printing) {
          const routes = health.routes;
          for (const row of routes) {
            const key = client.printerKey(outlet, row.route);
            const state = printerHealth(
              row.route,
              await NativeModules.HotelPrinter.printerStatus(key),
              await NativeModules.HotelPrinter.checkBackup(key),
            );
            Object.assign(row, state);
          }
          if (!valid()) return;
          const answer = {
            id: result.probe,
            result: !routes.length
              ? 'no route'
              : routes.some((r) => r.primary === 'check' || r.backup === 'check')
                ? 'check'
                : routes.every(
                      (r) => r.primary === 'online' && ['none', 'online'].includes(r.backup),
                    )
                  ? 'ready'
                  : 'unknown',
          };
          client.save(outlet, 'probe', answer);
          if (
            !client.paused &&
            routes.length &&
            client.read(outlet, 'sample-offer') !== answer.id
          ) {
            client.save(outlet, 'sample-offer', answer.id);
            Alert.alert(
              'QR Admin printer check',
              'Test a primary thermal route on this device. This uses paper.',
              [
                ...routes.slice(0, 3).map((row) => ({
                  text: 'Test ' + row.route,
                  onPress: async () => {
                    if (!valid() || client.paused || client.updateHolds().printing) return;
                    const route = client.printerKey(outlet, row.route);
                    try {
                      const width = await NativeModules.HotelPrinter.rollWidth(route);
                      if (!width) throw Error('No route');
                      if (!valid() || client.paused) return;
                      const c = client.profile?.routes.find(
                        (v) => v.outletId === outlet.id && v.route === row.route,
                      )?.calibration;
                      await NativeModules.HotelPrinter.calibrate(
                        route,
                        false,
                        c?.dots ?? (width === 58 ? 384 : width === 76 ? 512 : 576),
                        c?.density ?? 160,
                        c?.cut ?? false,
                      );
                    } catch {
                      Alert.alert('Check printer in Print centre.');
                    }
                  },
                })),
              ],
              { cancelable: true },
            );
          }
          await client.api('/staff/mobile/update', {
            ...client.updateHolds(),
            health: { ...health, probe: answer },
          });
        }
        if (!Object.prototype.hasOwnProperty.call(messages, result.status))
          throw Error('Invalid response');
        minutes = Math.min(120, Math.max(1, Number(result.minutes) || 30));
        const label = [
          messages[result.status],
          result.status === 'ready' ? result.target : result.window,
        ]
          .filter(Boolean)
          .join(' · ');
        if (!countdown) set(label);
        if (result.status !== 'ready' || !result.target || !result.url) {
          if (manual) Alert.alert('Staff app ' + appVersion, label);
          return;
        }
        const target = result.target;
        const url = new URL(result.url);
        if (url.protocol !== 'https:' || url.username || url.password)
          throw Error('Invalid update URL');
        const holds = client.updateHolds();
        if (holds.pending || holds.printing) {
          set(holds.printing ? messages.printing : messages.pending);
          return;
        }
        // Never follow a stale prompt after an assignment or release link changed.
        const offer = target + ' ' + result.url + ' ' + (result.sha256 ?? '');
        const managed = !!(device?.managed && result.sha256 && idleNow.current);
        const safe = () =>
          valid() &&
          maintenanceAllowed(
            idleNow.current?.() ?? 0,
            client.updateHolds(),
            device?.freeMB,
            device?.batteryPct,
          );
        if (managed && !manual && !expected) {
          minutes = 1;
          if (Date.now() < later || !safe() || countdown) return;
          let seconds = 60;
          const touched = idleNow.current!();
          const step = () => {
            if (!safe() || (idleNow.current?.() ?? 0) < touched) {
              countdown = undefined;
              if (valid()) set('Maintenance deferred');
              return;
            }
            if (!seconds) {
              countdown = undefined;
              later = Date.now() + 1800000;
              void check(false, offer);
              return;
            }
            set('Managed update · ' + seconds-- + 's');
            countdown = setTimeout(step, 1000);
          };
          step();
          return;
        }
        if (expected === offer) {
          if (result.sha256) {
            if (
              !NativeModules.HotelPrinter?.stageRelease ||
              Platform.OS !== 'android' ||
              Number(Platform.Version) < 29
            )
              throw Error('Requires Android 10');
            const space = await NativeModules.HotelPrinter.diagnostics?.();
            if (space && space.freeMB < 256) {
              set('Low storage · Free space before updating');
              return;
            }
            if (!valid() || downloading) return;
            const listener = DeviceEventEmitter.addListener('staffDownload', (n) => {
              if (valid()) set('Downloading · ' + n + '%');
            });
            try {
              Store.setItem('stage.target', target);
              downloading = true;
              Store.setItem('stage.state', 'downloading');
              const rescue = client.profile?.rescue;
              if (managed && !manual && rescue?.target === target && rescue) {
                await NativeModules.HotelPrinter.stageRelease(
                  'https://staff.ternopildew.ltd.ng/downloads/HotelQR-Staff-Pilot' +
                    rescue.pilot +
                    '-' +
                    rescue.version +
                    '.apk',
                  rescue.sha,
                  rescue.version,
                );
                await NativeModules.HotelPrinter.stageRescue(target, rescue.version, rescue.sha);
              }
              await NativeModules.HotelPrinter.stageRelease(result.url, result.sha256, target);
              Store.setItem('stage.state', 'verified');
              if (managed && !manual && safe()) {
                const fresh: Check = await client.api('/staff/mobile/update', {
                  ...client.updateHolds(),
                  health,
                });
                const finalDevice = await NativeModules.HotelPrinter.diagnostics();
                if (
                  fresh.status === 'ready' &&
                  fresh.target === target &&
                  fresh.sha256 === result.sha256 &&
                  fresh.url === result.url &&
                  finalDevice?.managed &&
                  Date.now() >= later &&
                  maintenanceAllowed(
                    idleNow.current?.() ?? 0,
                    client.updateHolds(),
                    finalDevice.freeMB,
                    finalDevice.batteryPct,
                  ) &&
                  safe()
                ) {
                  const bridge = NativeModules.HotelPrinter;
                  const id = await bridge.handoff(target, result.sha256);
                  const state = await bridge.diagnostics();
                  const approve =
                    valid() &&
                    Date.now() >= later &&
                    state.managed &&
                    maintenanceAllowed(
                      idleNow.current?.() ?? 0,
                      client.updateHolds(),
                      state.freeMB,
                      state.batteryPct,
                    );
                  const accepted = await bridge.confirmInstall(id, approve);
                  if (valid())
                    set(
                      approve && accepted ? 'Installing verified update' : 'Maintenance deferred',
                    );
                  return;
                }
              }
              if (valid()) {
                set('Verified · ' + target);
                Alert.alert(
                  'Update verified',
                  'Finish outstanding work and open HotelQR-Staff-' +
                    target +
                    '.apk in Downloads to install.',
                );
              }
            } catch {
              Store.setItem('stage.state', 'failed');
              if (valid()) {
                set('Download or verification failed · Retry');
                Alert.alert(
                  'Update interrupted',
                  'Keep this version installed. Retry to recheck the hotel approval, available storage and package signature.',
                  [
                    { text: 'Later' },
                    {
                      text: 'Retry',
                      onPress: () => {
                        if (valid()) request.current();
                      },
                    },
                  ],
                );
              }
            } finally {
              downloading = false;
              listener.remove();
            }
          } else await Linking.openURL(result.url);
          return;
        }
        const key = 'release.notice.' + client.user.id;
        if (!manual && Store.getItem(key) === target) return;
        Store.setItem(key, target);
        Alert.alert(
          'HotelQR Staff ' + target,
          [
            result.notes,
            'Finish your work and check printed copies before updating. Open ' +
              url.hostname +
              ' to install the approved version.',
          ]
            .filter(Boolean)
            .join('\n\n'),
          [
            { text: 'Later', style: 'cancel' },
            { text: 'Open update', onPress: () => void check(true, offer) },
          ],
        );
      } catch {
        if (valid()) {
          set('Update check unavailable · Retry');
          if (manual)
            Alert.alert(
              'Update unavailable',
              'Check your connection or contact the hotel administrator.',
            );
        }
      } finally {
        busy = false;
        if (active) timer = setTimeout(() => void check(), minutes * 60000);
      }
    }
    request.current = () => void check(true);
    void check();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      active = false;
      request.current = () => {};
      clearTimeout(timer);
      clearTimeout(countdown);
      listener.remove();
    };
  }, [client, online, outlet?.id]);
  return { detail, defer: () => defer.current(), check: () => request.current() };
}
