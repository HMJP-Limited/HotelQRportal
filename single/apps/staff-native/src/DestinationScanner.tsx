import { nativeOrderTimes } from './order-times';
import { Text } from './locale';
import { tint } from './theme';
import { feedback } from './feedback';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, StyleSheet, View } from 'react-native';
import { CameraView, scanFromURLAsync, useCameraPermissions } from 'expo-camera';
import * as Picker from 'expo-image-picker';
import { Camera, Flashlight, Image, MapPin, ScanLine } from 'lucide-react-native';
import { message, orders } from './client';
import { destinations, tokenFromCard } from './inbox';
import { type Outlet, scope } from './policy';
import { useLanguage } from './locale';
import { Button, Sheet, green, name, red, s, useWork } from './ui';

type Match = { outlet: Outlet; destination: string; label: string };
export function DestinationScanner({
  close,
  apply,
}: {
  close: () => void;
  apply: (match: Match) => void;
}) {
  const { client, o, online } = useWork();
  const { t } = useLanguage();
  const [permission, ask, getPermission] = useCameraPermissions();
  const canChoosePhoto = Platform.OS !== 'android' || CameraView.isModernBarcodeScannerAvailable;
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void getPermission().catch(() => {});
    });
    return () => listener.remove();
  }, [getPermission]);
  const [lamp, torch] = useState(false);
  const [found, set] = useState<Match>();
  const [receipt, verify] = useState<any>();
  const [problem, error] = useState('');
  const [busy, wait] = useState(false);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function retry() {
    running.current = false;
    wait(false);
    set(undefined);
    verify(undefined);
    error('');
    torch(false);
  }
  async function check(value?: string) {
    if (running.current || !online) return;
    running.current = true;
    wait(true);
    try {
      if (value === undefined) {
        const picked = await Picker.launchImageLibraryAsync({ mediaTypes: ['images'] });
        if (picked.canceled) {
          retry();
          return;
        }
        if (!mounted.current) return;
        const codes = await scanFromURLAsync(picked.assets[0]!.uri, ['qr', 'code128']);
        if (codes.length !== 1) throw Error(t('Choose a photo with one hotel code'));
        value = codes[0]!.data;
      }
      if (/^(hotelqr:receipt:[a-f0-9-]{36}|HQ[a-f0-9]{16}|[0-9]{20})$/i.test(value)) {
        const record = await client.api(
          '/staff/mobile/printing/' + o.id + '/verify/' + value.replace(/^hotelqr:receipt:/i, ''),
        );
        if (mounted.current) verify(record);
        return;
      }
      const qrToken = tokenFromCard(value);
      if (!qrToken) throw Error(t('Use a hotel QR card'));
      if (!mounted.current) return;
      const result = await client.api('/staff/mobile/destination', { qrToken });
      const outlet = client.outlets.find((row) => row.id === result.outletId);
      if (!outlet || !scope(client.user, outlet).pages.some((p) => p.to === '/assisted-orders'))
        throw Error(t('Outlet unavailable'));
      if (client.read(outlet, 'placing'))
        throw Error(t('Resolve the pending order before scanning'));
      const menu = await client.api(orders + '/outlets/' + outlet.id);
      const item = destinations(menu).find((r) => r.id === result.destination);
      if (!item || menu.paused) throw Error(t('Destination unavailable'));
      if (mounted.current) feedback(client.user.id);
      if (mounted.current) set({ outlet, destination: item.id, label: item.name });
    } catch (e) {
      if (mounted.current) {
        feedback(client.user.id, true);
        error(message(e));
      }
    } finally {
      if (mounted.current) wait(false);
    }
  }
  return (
    <Sheet title="Scan code" close={close}>
      {!online ? (
        <Text style={s.text}>{t('Reconnect to verify a hotel code')}</Text>
      ) : receipt ? (
        <View style={s.card}>
          <Text style={s.h}>Hotel record · {receipt.number}</Text>
          <Text style={s.text}>
            {name(o)} · {receipt.status}
          </Text>
          <Text style={s.title}>
            {receipt.currency} {(receipt.totalMinor / 100).toFixed(2)}
          </Text>
          <Text style={s.small}>{nativeOrderTimes(receipt)}</Text>
          {receipt.payments.map((p: any, i: number) => (
            <Text key={i} style={s.text}>
              {p.status} · {p.currency} {(p.amountMinor / 100).toFixed(2)}{' '}
              {p.refundedAmountMinor ? ' · Refund ' + (p.refundedAmountMinor / 100).toFixed(2) : ''}
            </Text>
          ))}
          <Text style={s.small}>
            Match the number, amount and payment records. A printed code alone does not confirm
            payment.
          </Text>
          <Button title="Scan again" onPress={retry} />
        </View>
      ) : found ? (
        <View style={s.col}>
          <View style={[s.card, { backgroundColor: tint('#edf4ed') }]}>
            <MapPin size={24} color={green} />
            <Text verbatim style={s.cap}>
              {name(found.outlet)}
            </Text>
            <Text style={s.title}>{t(found.label)}</Text>
            {found.outlet.id !== o.id && (
              <Text style={s.small}>
                {t('Switch outlets to use this destination. Your current draft stays here.')}
              </Text>
            )}
            {!!client.read(found.outlet, 'draft') && (
              <Text style={s.text}>
                {t('Keep the draft items and update the destination. Review payment again.')}
              </Text>
            )}
            {!!client.read(found.outlet, 'receipt') && (
              <Text style={s.text}>
                {t('This closes the previous receipt and starts a new order.')}
              </Text>
            )}
          </View>
          <Button title="Use for order" onPress={() => apply(found)} />
          <Button light title="Scan again" onPress={retry} />
        </View>
      ) : busy ? (
        <Text accessibilityRole="progressbar" style={s.text}>
          {t('Checking code…')}
        </Text>
      ) : problem ? (
        <>
          <Text accessibilityRole="alert" style={[s.text, { color: red }]}>
            {problem}
          </Text>
          <Button title="Scan again" onPress={retry} />
        </>
      ) : (
        <>
          <Text style={s.text}>{t('Scan a hotel card, Guest Check or Sales Receipt.')}</Text>
          {permission?.granted ? (
            <View collapsable={false} style={{ width: '100%', height: 285 }}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                enableTorch={lamp}
                barcodeScannerSettings={{ barcodeTypes: ['qr', 'code128'] }}
                onMountError={() => error(t('Camera unavailable'))}
                onBarcodeScanned={(r) => void check(r.data)}
              />
              <View
                pointerEvents="none"
                style={{
                  ...StyleSheet.absoluteFill,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <View
                  style={{
                    width: 210,
                    height: 210,
                    borderWidth: 2,
                    borderRadius: 22,
                    borderColor: 'white',
                  }}
                />
              </View>
            </View>
          ) : (
            <View style={[s.card, { alignItems: 'center' }]}>
              <ScanLine size={52} color={green} />
              <Button
                title={permission?.canAskAgain === false ? 'Open settings' : 'Allow camera'}
                icon={<Camera color="white" size={18} />}
                onPress={async () => {
                  if (permission?.canAskAgain === false) await Linking.openSettings();
                  else await ask();
                }}
              />
            </View>
          )}
          <View style={s.row}>
            {permission?.granted && (
              <Button
                small
                flex
                light={!lamp}
                icon={<Flashlight size={17} color={lamp ? 'white' : green} />}
                title={lamp ? 'Light off' : 'Light on'}
                onPress={() => torch(!lamp)}
              />
            )}
            {canChoosePhoto && (
              <Button
                light
                small
                flex
                icon={<Image size={17} color={green} />}
                title="Choose photo"
                onPress={() => check()}
              />
            )}
          </View>
        </>
      )}
    </Sheet>
  );
}
