import seal from '../../config/hotel/brand-assets/seal-icon.png';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Image,
  Linking,
  Modal,
  NativeModules,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import WebView, { type WebViewMessageEvent } from 'react-native-webview';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as LocalAuth from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import * as Print from 'expo-print';
import Constants from 'expo-constants';
import { useFonts } from 'expo-font';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { command, portalOrigin, signedCard, trusted } from './src/bridge';

const origin = portalOrigin(
  process.env.EXPO_PUBLIC_STAFF_ORIGIN ?? 'https://staff.ternopildew.ltd.ng',
);
const version = Constants.expoConfig?.version ?? '1.0.0';
const source = { uri: origin + '/' };
const lockKey = 'hotelqr.staff.deviceLock';
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

async function pushToken() {
  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) throw new Error('Push credentials have not been provisioned for this build.');
  if (Platform.OS === 'android') {
    for (const [id, name] of [
      ['placed', 'New orders'],
      ['ready', 'Ready for collection'],
    ] as const)
      await Notifications.setNotificationChannelAsync(id, {
        name,
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
        vibrationPattern: id === 'ready' ? [0, 400] : [0, 150, 100, 150],
      });
  }
  if (!(await Notifications.requestPermissionsAsync()).granted)
    throw new Error('Allow notifications in device settings.');
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

function Action({ label, run }: { label: string; run: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={run} style={styles.button}>
      <Text style={styles.buttonLabel}>{label}</Text>
    </Pressable>
  );
}

function Seal() {
  return <Image style={styles.seal} source={seal} />;
}

export default function App() {
  const [loaded, fontError] = useFonts({
    PlusJakartaSans_800ExtraBold,
    PlusJakartaSans_600SemiBold,
  });
  if (!loaded && !fontError)
    return (
      <View style={styles.cover}>
        <Seal />
      </View>
    );
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <Shell />
    </SafeAreaProvider>
  );
}
function Shell() {
  const web = useRef<WebView>(null);
  const [camera, requestCamera] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState(false);
  const [lock, setLock] = useState<boolean | null>(null);
  const [locked, setLocked] = useState(true);
  const authenticating = useRef(false);
  const canGoBack = useRef(false);
  const scanned = useRef(false);
  const current = useRef(origin);
  const [ready, setReady] = useState(false);
  const pendingNotification = useRef(false);
  function send(data: unknown) {
    if (!trusted(current.current, origin)) return;
    const json = JSON.stringify(data);
    web.current?.injectJavaScript(
      'if(location.origin===' +
        JSON.stringify(origin) +
        '){window.dispatchEvent(new CustomEvent("hotelqr:native",{detail:' +
        json +
        '}));} true;',
    );
  }
  useEffect(() => {
    SecureStore.getItemAsync(lockKey)
      .then((value) => {
        setLock(value === 'on');
        setLocked(value === 'on');
      })
      .catch(() => setLock(true));
    if (Notifications.getLastNotificationResponse()) {
      pendingNotification.current = true;
      Notifications.clearLastNotificationResponse();
    }
  }, []);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (locked || !canGoBack.current) return false;
      web.current?.goBack();
      return true;
    });
    return () => back.remove();
  }, [locked]);
  useEffect(() => {
    const state = AppState.addEventListener('change', (next) => {
      if (next === 'background' && lock && !authenticating.current) {
        setScanning(false);
        setLocked(true);
      }
      if (next === 'active' && !locked) send({ type: 'resume' });
    });
    const alerts = Notifications.addNotificationResponseReceivedListener(() => {
      Notifications.clearLastNotificationResponse();
      pendingNotification.current = true;
      if (!locked && ready) {
        send({ type: 'openAlerts' });
        pendingNotification.current = false;
      }
    });
    return () => {
      state.remove();
      alerts.remove();
    };
  }, [lock, locked, ready]);
  useEffect(() => {
    if (!locked && ready) {
      send({ type: 'device', platform: Platform.OS, version, lock });
      if (pendingNotification.current) {
        send({ type: 'openAlerts' });
        pendingNotification.current = false;
      }
      send({ type: 'resume' });
    }
  }, [lock, locked, ready]);
  async function authenticate(toggle = false) {
    if (authenticating.current) return;
    authenticating.current = true;
    try {
      const result = await LocalAuth.authenticateAsync({ promptMessage: 'Unlock HotelQR Staff' });
      if (!result.success) return;
      if (toggle) {
        await SecureStore.setItemAsync(lockKey, lock ? 'off' : 'on');
        setLock(!lock);
      }
      setLocked(false);
    } catch {
      Alert.alert('Device unlock unavailable', 'Set up a device passcode or biometrics first.');
    } finally {
      authenticating.current = false;
    }
  }
  async function receive(event: WebViewMessageEvent) {
    const { url, data } = event.nativeEvent;
    if (!trusted(url, origin)) return;
    const message = command(data);
    if (!message || (locked && message.type !== 'hello')) return;
    try {
      switch (message.type) {
        case 'hello':
          setReady(true);
          if (ready) send({ type: 'device', platform: Platform.OS, version, lock });
          break;
        case 'lock':
          if (lock) setLocked(true);
          break;
        case 'toggleLock':
          await authenticate(true);
          break;
        case 'kiosk':
          if (Platform.OS === 'android') NativeModules.HotelPrinter.kiosk();
          else
            Alert.alert(
              'Guided Access',
              'Enable Guided Access in Settings → Accessibility. Triple-click the side or Home button to start or end the session.',
            );
          break;
        case 'printers':
          if (Platform.OS === 'android') NativeModules.HotelPrinter.settings();
          else
            Alert.alert('AirPrint', 'Choose the preferred printer for this device.', [
              {
                text: 'Choose printer',
                onPress: () =>
                  void Print.selectPrinterAsync()
                    .then((p) => SecureStore.setItemAsync('staff.airprint', p.url))
                    .catch(() => Alert.alert('Printer not selected')),
              },
              {
                text: 'Ask every time',
                onPress: () => void SecureStore.deleteItemAsync('staff.airprint'),
              },
              { text: 'Cancel', style: 'cancel' },
            ]);
          break;
        case 'print':
          if (Platform.OS === 'android' && (await NativeModules.HotelPrinter?.direct(message.pdf)))
            break;
          await Print.printAsync({
            uri: message.pdf,
            ...(Platform.OS === 'ios'
              ? { printerUrl: (await SecureStore.getItemAsync('staff.airprint')) ?? undefined }
              : {}),
          });
          break;
        case 'scan':
          if (!camera?.granted && !(await requestCamera()).granted)
            throw new Error('Allow camera access or choose the destination manually.');
          scanned.current = false;
          setScanning(true);
          break;
        case 'alerts':
          send({ type: 'push', token: await pushToken() });
          break;
      }
    } catch (e) {
      Alert.alert('HotelQR Staff', e instanceof Error ? e.message : 'Please try again.');
    }
  }
  function external(url: string) {
    if (!/^https:\/\//.test(url)) return;
    try {
      const destination = new URL(url);
      Alert.alert('Open in browser?', destination.hostname, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Open',
          onPress: () => void Linking.openURL(url).catch(() => Alert.alert('Unable to open link')),
        },
      ]);
    } catch {
      return;
    }
  }
  return (
    <SafeAreaView style={styles.screen}>
      {lock !== null && (
        <WebView
          ref={web}
          source={source}
          applicationNameForUserAgent={'HotelQRStaff/' + version}
          originWhitelist={['*']}
          allowFileAccess={false}
          mixedContentMode="never"
          thirdPartyCookiesEnabled={false}
          onShouldStartLoadWithRequest={(request) => {
            if (trusted(request.url, origin)) return true;
            if (request.isTopFrame !== false) external(request.url);
            return false;
          }}
          onOpenWindow={(e) => external(e.nativeEvent.targetUrl)}
          onLoadStart={() => setReady(false)}
          onNavigationStateChange={(nav) => {
            canGoBack.current = nav.canGoBack;
            current.current = nav.url;
          }}
          onMessage={receive}
          onError={() => setError(true)}
          onHttpError={(e) => {
            if (e.nativeEvent.url === current.current && e.nativeEvent.statusCode >= 500)
              setError(true);
          }}
          onRenderProcessGone={() => setError(true)}
          onContentProcessDidTerminate={() => setError(true)}
          startInLoadingState
          renderLoading={() => (
            <View style={styles.cover}>
              <Seal />
              <Text style={styles.title}>HotelQR Staff</Text>
              <ActivityIndicator color="#246554" />
            </View>
          )}
          style={{ flex: 1, opacity: locked ? 0 : 1 }}
        />
      )}
      {error && (
        <View style={styles.cover}>
          <Text style={styles.title}>Connection unavailable</Text>
          <Text style={styles.caption}>Check your network and try again.</Text>
          <Action
            label="Reconnect"
            run={() => {
              setError(false);
              web.current?.reload();
            }}
          />
        </View>
      )}
      {locked && (
        <View style={styles.cover}>
          <Seal />
          <Text style={styles.title}>Workspace locked</Text>
          {lock !== null && <Action label="Unlock workspace" run={() => void authenticate()} />}
        </View>
      )}
      <Modal visible={scanning && !locked} onRequestClose={() => setScanning(false)}>
        <SafeAreaView style={styles.cover}>
          <Text style={styles.title}>Scan a table or room</Text>
          {scanning && (
            <CameraView
              style={styles.camera}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => {
                if (scanned.current) return;
                scanned.current = true;
                setScanning(false);
                const token = signedCard(data);
                if (token) send({ type: 'card', token });
                else Alert.alert('Unrecognized code', 'Scan a HotelQR destination card.');
              }}
            />
          )}
          <Action label="Cancel" run={() => setScanning(false)} />
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f6f7f3' },
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 22,
    backgroundColor: '#f6f7f3',
    padding: 24,
  },
  seal: { width: 82, height: 82, borderRadius: 41 },
  caption: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 15, color: '#40564f' },
  title: {
    fontSize: 28,
    letterSpacing: -1,
    fontFamily: 'PlusJakartaSans_800ExtraBold',
    color: '#173a33',
    textAlign: 'center',
  },
  button: {
    backgroundColor: '#205747',
    borderRadius: 14,
    paddingHorizontal: 24,
    paddingVertical: 16,
  },
  buttonLabel: { color: 'white', fontSize: 16, fontFamily: 'PlusJakartaSans_600SemiBold' },
  camera: { width: '100%', maxWidth: 480, aspectRatio: 1, maxHeight: '68%' },
});
