import { appVersion } from './updates';
import { remembered, forget, unlockCredential, saveCredential, type Remember } from './remember32';
import { offlineProfiles, prepare, unlock, clearGrant } from './offline32';
import { useConnection } from './connection';
import { Alert, Text, Pressable, TextInput } from './locale';
import { tint, surface } from './theme';
import { Practice } from './Guide';
import { nativeKeys, ceremony } from './passkey';
import { Activation } from './Access';
import * as Crypto from 'expo-crypto';
import * as Store from 'expo-secure-store';
import { Linking } from 'react-native';
import { languages, useLanguage } from './locale';
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Image,
  ScrollView,
  KeyboardAvoidingView,
  Keyboard,
  useWindowDimensions,
  StyleSheet,
} from 'react-native';
import Svg, { G, Path, Rect, Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import {
  Mail,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  ArrowRight,
  ScanLine,
  IdCard,
} from 'lucide-react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File, Paths } from 'expo-file-system';
import seal from '../../../config/hotel/brand-assets/seal-icon.png';
import { Client, Failure, message, send, origin } from './client';
import { s, ink, muted, cream, green, gold, line, Button, Sheet, Choice } from './ui';

function Palm({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <G
      transform={'translate(' + x + ' ' + y + ') scale(' + scale + ' ' + Math.abs(scale) + ')'}
      fill="#0b302d"
    >
      <Path d="M-23 157 Q-27 56 1 -2 Q-19 60 -12 157 Z" />
      {[-92, -63, -35, -6, 25, 55, 82, 112, 140, 170, 199].map((r, i) => (
        <G key={r} rotation={r}>
          <Path d={'M0 0 Q38 -46 ' + (72 + (i % 3) * 9) + ' -7 Q33 -25 0 0'} />
          {Array.from({ length: 13 }, (_, j) => (
            <Path key={j} d={'M' + j * 5 + ' ' + -j * (13 - j) * 0.46 + ' l12 14 -6 -15 Z'} />
          ))}
        </G>
      ))}
    </G>
  );
}
function Courtyard() {
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 390 244"
      preserveAspectRatio="none"
      style={StyleSheet.absoluteFill}
    >
      <Defs>
        <LinearGradient id="sky" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0" stopColor="#0d312f" />
          <Stop offset="0.54" stopColor="#28594c" />
          <Stop offset="0.86" stopColor="#99a679" />
        </LinearGradient>
      </Defs>
      <Rect height={244} width={390} fill="url(#sky)" />
      <Circle cx={263} cy={141} r={38} fill="#efcf83" opacity={0.13} />
      <Circle cx={263} cy={141} r={28} fill="#f3d996" />
      <Path d="M0 163 Q50 120 135 158 T300 149 Q360 130 390 146 V244 H0Z" fill="#507661" />
      <Path d="M0 168 Q62 135 145 171 T305 158 L390 155V244H0Z" fill="#345f51" />
      <G stroke="#173f36" strokeWidth="1.5" fill="none">
        <Path d="M202 127q7 -2 9 3q2 -5 9 -5 M227 114q4 -1 6 2q2 -3 6 -4" />
      </G>
      <G fill="#153e37">
        <Path d="M0 126 H86 L127 101 L169 126 H195 V185H0Z" />
        <Rect x={0} y={128} width={193} height={1} fill="#d0bb7e" />
        {Array.from({ length: 8 }, (_, i) => (
          <G key={i} x={i * 24 + 2} y={137}>
            <Path d="M0 44V12a10 10 0 0 1 20 0v32" fill="#b9ac74" />
            <Path d="M2 44V13a9 9 0 0 1 18 0v31" fill="#4a7158" />
            <Path d="M12 43V26" stroke="#fdd283" strokeWidth={3} />
          </G>
        ))}
      </G>
      <Path d="M0 178H390V244H0Z" fill="#24584e" />
      <Path
        d="M0 180H390M84 190H174 M234 183H288 M249 187H280 M229 190H272 M247 194H284 M242 200H267 M240 205H280 M232 211H287 M96 198H170 M36 210H90"
        stroke="#e1c98b"
        strokeWidth={1}
        opacity={0.6}
      />
      <Palm x={303} y={138} scale={0.31} />
      <Palm x={338} y={128} scale={-0.52} />
      <Palm x={16} y={126} scale={0.7} />
      <Palm x={380} y={118} scale={-0.78} />
      <Path
        d="M0 153Q49 175 90 182L121 235H0Z M390 129Q374 168 317 177L283 238H390Z"
        fill="#0b302d"
      />
    </Svg>
  );
}
export function SignIn({ start }: { start: (c: Client) => void }) {
  const { t, locale, change } = useLanguage();
  const [badge, mode] = useState(false),
    [id, set] = useState(''),
    [secret, password] = useState(''),
    [mfa, code] = useState(''),
    [error, fail] = useState('');
  const [reveal, show] = useState(false),
    [verify, step] = useState(false),
    [enroll, enrol] = useState(''),
    [scan, camera] = useState(false),
    [permission, ask] = useCameraPermissions();
  const [recovery, save] = useState<{ client: Client; codes: string[] }>();
  const [invitation, setInvitation] = useState('');
  const [activate, setup] = useState(false),
    [methods, configure] = useState<any>({});
  const [badgeEnabled, enable] = useState(false);
  const [typing, setTyping] = useState(Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const passwordField = useRef<TextInput>(null);
  const { width, height } = useWindowDimensions();
  const connection = useConnection();
  const [brand, art] = useState<{ name: string; uri?: string }>(() => {
    const file = new File(Paths.document, 'staff-brand.png');
    return {
      name: Store.getItem('staff.hotel') || 'Ternopil Dew Hotel & Suite',
      uri: file.exists ? file.uri : undefined,
    };
  });
  const ready = connection.status === 'online';
  const [saved, markSaved] = useState(remembered);
  const [remember, changeRemember] = useState<Remember>(saved === 'none' ? 'device' : saved);
  const restoring = useRef(false),
    attempted = useRef(false);
  const [restoringNow, progress] = useState(false);
  const pref = useRef(remember);
  pref.current = remember;
  async function finish(c: Client) {
    const mode = pref.current;
    if (mode === 'none') {
      forget(undefined, true);
      start(c);
      return;
    }
    try {
      const result = await c.api('/auth/native/remember', {});
      await saveCredential(mode, result.resumeToken, c.user.id);
      if (mode === 'bio') Store.setItem('lock.' + c.user.id, 'yes');
    } catch (e) {
      forget();
      Alert.alert('Device sign-in was not saved', message(e));
    }
    start(c);
  }
  async function resume() {
    if (restoring.current) return;
    restoring.current = true;
    progress(true);
    fail('');
    try {
      const { secret, id } = await unlockCredential();
      const data = await send('/auth/native/resume', '', { refreshToken: secret });
      if (data.user?.id !== id) throw new Failure(401, 'Sign in again');
      const c = new Client(data);
      await c.clock();
      await c.access();
      if (!c.receptionHotel && !c.outlets.length)
        throw new Failure(403, 'No assigned service outlets');
      start(c);
    } catch (e) {
      if (e instanceof Failure && [401, 403].includes(e.status)) {
        forget();
        markSaved('none');
      }
      fail(message(e));
    } finally {
      progress(false);
      restoring.current = false;
    }
  }
  useEffect(() => {
    if (ready && !attempted.current && !activate && saved !== 'none') {
      attempted.current = true;
      void resume();
    }
  }, [ready, saved, activate]);
  const [profiles, listProfiles] = useState<{ id: string; name: string }[]>([]);
  const [profile, chooseProfile] = useState('');
  const [attempt, reloadProfiles] = useState(0),
    [profileError, setProfileError] = useState(false);
  useEffect(() => {
    let live = true;
    setProfileError(false);
    if (!ready) {
      listProfiles(offlineProfiles());
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    let tries = 0;
    const load = async () => {
      try {
        const rows = await send('/auth/profiles', '');
        if (!live) return;
        if (!Array.isArray(rows)) throw Error('Profiles unavailable');
        for (const grant of offlineProfiles())
          if (!rows.some((p) => p.id === grant.id)) clearGrant(grant.id);
        listProfiles(rows);
        if (profile && !rows.some((p) => p.id === profile)) {
          chooseProfile('');
          password('');
        }
        setProfileError(false);
      } catch {
        if (!live) return;
        setProfileError(true);
        timer = setTimeout(load, Math.min(60000, 3000 * 2 ** tries++));
      }
    };
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ready, attempt, profile]);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const limit = setTimeout(() => controller.abort(), 9000);
    async function refreshBrand() {
      const res = await fetch(origin + '/api/v1/auth/branding', {
        credentials: 'omit',
        signal: controller.signal,
      });
      if (!res.ok) return;
      const b = await res.json();
      if (typeof b.hotelName !== 'string' || !b.hotelName || b.hotelName.length > 120) return;
      const file = new File(Paths.document, 'staff-brand.png');
      const path = [b.iconUrl, b.logoDarkUrl, b.logoUrl].find(
        (v) =>
          typeof v === 'string' &&
          /^\/api\/v1\/brand-assets\/[a-f0-9-]+\/[a-z-]+\/[a-f0-9]{64}\.png$/i.test(v),
      );
      if (controller.signal.aborted) return;
      if (Store.getItem('staff.hotel') !== b.hotelName && file.exists) file.delete();
      Store.setItem('staff.hotel', b.hotelName);
      if (!path) {
        if (file.exists) file.delete();
        art({ name: b.hotelName });
        return;
      }
      const logo = await fetch(origin + path, { credentials: 'omit', signal: controller.signal });
      if (
        !logo.ok ||
        !logo.headers.get('content-type')?.includes('image/png') ||
        Number(logo.headers.get('content-length')) > 1200000
      )
        return;
      const bytes = new Uint8Array(await logo.arrayBuffer());
      if (
        bytes.length > 1200000 ||
        bytes[0] !== 137 ||
        bytes[1] !== 80 ||
        controller.signal.aborted
      )
        return;
      file.create({ overwrite: true });
      file.write(bytes);
      art({ name: b.hotelName, uri: file.uri });
    }
    void refreshBrand()
      .catch(() => {})
      .finally(() => clearTimeout(limit));
    return () => {
      controller.abort();
      clearTimeout(limit);
    };
  }, [ready]);
  useEffect(() => {
    const r = connection.settings;
    if (!r) return;
    enable(r.badgeEnabled === true);
    if (Store.getItem('switch.badge') === 'yes') {
      Store.setItem('switch.badge', 'no');
      if (r.badgeEnabled === true) mode(true);
    }
    configure(r);
  }, [connection.settings]);
  const transferKey = 'native.signin';
  async function browserLogin() {
    const random = () =>
      Array.from(Crypto.getRandomBytes(32), (v) => v.toString(16).padStart(2, '0')).join('');
    const verifier = random(),
      state = random();
    const challenge = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier);
    Store.setItem(transferKey, JSON.stringify({ verifier, state, until: Date.now() + 300000 }));
    await Linking.openURL(
      origin + '/login#native_challenge=' + challenge + '&native_state=' + state,
    );
  }
  useEffect(() => {
    let active = true;
    async function receive(link: string) {
      if (active && link.startsWith(origin + '/activate#') && link.length <= 4096) {
        setInvitation(link);
        setup(true);
        return;
      }
      if (!link.startsWith('hotelqr-native://signin?')) return;
      let session: Client | undefined;
      try {
        const pending = Store.getItem(transferKey);
        if (!pending) return;
        const { verifier, state, until } = JSON.parse(pending);
        const url = new URL(link);
        if (Date.now() > until || url.searchParams.get('state') !== state)
          throw Error('Restart browser sign-in from this device.');
        await Store.deleteItemAsync(transferKey);
        const result = await send('/auth/native/exchange', '', {
          code: url.searchParams.get('code'),
          verifier,
        });
        session = new Client(result);
        await session.clock();
        await session.access();
        if (!session.receptionHotel && !session.outlets.length)
          throw Error('No assigned service outlets.');
        if (active) {
          clearGrant();
          await finish(session);
        } else session.close();
      } catch (e) {
        session?.close();
        if (active) fail(message(e));
      }
    }
    const sub = Linking.addEventListener('url', (event) => void receive(event.url));
    void Linking.getInitialURL().then((url) => {
      if (url && active) void receive(url);
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  const credentials = { email: id.trim(), password: secret };
  const reset = () => {
    code('');
    fail('');
    enrol('');
    step(false);
    show(false);
  };
  async function login() {
    Keyboard.dismiss();
    fail('');
    let client: Client | undefined;
    try {
      if (!ready) {
        if (!profile || verify || connection.status === 'checking') throw Error('Check connection');
        const local = await unlock(profile, secret);
        start(local);
        return;
      }
      const result = await send(
        enroll
          ? '/auth/mfa/confirm'
          : profile
            ? '/auth/profiles/login'
            : badge
              ? '/auth/badge/login'
              : '/auth/login',
        '',
        enroll
          ? { ...credentials, code: mfa.trim() }
          : {
              ...(profile
                ? { id: profile, pin: secret }
                : badge
                  ? { credential: id.trim(), pin: secret }
                  : credentials),
              ...(mfa ? { mfaCode: mfa.trim() } : {}),
            },
      );
      if (result.enrollment) {
        enrol(result.enrollment.secret);
        step(true);
        return;
      }
      client = new Client(result);
      await client.clock();
      await client.access();
      if (!client.receptionHotel && !client.outlets.length)
        throw Error('No assigned service outlets. Ask your hotel administrator.');
      if (!client.receptionHotel && profile && !verify && !mfa && !enroll)
        await prepare(client, profile, secret).catch(() => clearGrant(profile));
      else if (profile) clearGrant(profile);
      else clearGrant();
      if (result.recoveryCodes?.length) save({ client, codes: result.recoveryCodes });
      else await finish(client);
    } catch (e) {
      client?.close();
      if (profile && e instanceof Failure && [401, 403].includes(e.status)) clearGrant(profile);
      if (e instanceof Failure && e.code === 'MFA_REQUIRED') {
        if (verify) fail(message(e));
        step(true);
        return;
      }
      if (!badge && !profile && e instanceof Failure && e.code === 'MFA_ENROLLMENT_REQUIRED') {
        const r = await send('/auth/mfa/enroll', '', credentials);
        enrol(r.secret);
        step(true);
        return;
      }
      fail(message(e));
    }
  }
  const header = Math.max(218, Math.min(330, height * 0.34));
  return (
    <KeyboardAvoidingView behavior="padding" style={s.fill}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, backgroundColor: '#0d312f' }}
      >
        <View
          style={{
            display: typing ? 'none' : 'flex',
            height: header,
            alignSelf: 'center',
            width: '100%',
            maxWidth: 590,
          }}
        >
          <Courtyard />
          <View style={[s.row, { paddingHorizontal: 21, paddingTop: 20, gap: 11 }]}>
            <Image
              source={brand.uri ? { uri: brand.uri } : seal}
              resizeMode="contain"
              onError={() => {
                if (brand.uri) art({ name: brand.name });
              }}
              style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: cream }}
            />
            <View style={s.fill}>
              <Text
                style={{
                  fontSize: width < 360 ? 15 : 18,
                  fontFamily: 'Bold',
                  color: 'white',
                  letterSpacing: -0.6,
                }}
              >
                {(methods.hotelName || brand.name).replace(/ Hotel & Suite$/i, '')}
              </Text>
              <Text style={[s.cap, { color: gold, letterSpacing: 2.4 }]}>
                {/ Hotel & Suite$/i.test(methods.hotelName || brand.name)
                  ? 'Hotel & Suite'
                  : 'Staff portal'}
              </Text>
            </View>
            <Text
              style={{
                fontSize: 10,
                fontFamily: 'Bold',
                letterSpacing: 1.6,
                color: '#f7e5b7',
                borderRadius: 18,
                borderWidth: 1,
                backgroundColor: '#12382f',
                borderColor: '#9ea88a',
                paddingHorizontal: 12,
                paddingVertical: 7,
              }}
            >
              STAFF
            </Text>
          </View>
        </View>
        <View
          style={{
            flex: 1,
            borderTopLeftRadius: 30,
            borderTopRightRadius: 30,
            paddingHorizontal: 23,
            paddingTop: typing ? 14 : 25,
            paddingBottom: 16,
            backgroundColor: cream,
            marginTop: typing ? 0 : -33,
          }}
        >
          <View
            style={{ maxWidth: 470, alignSelf: 'center', width: '100%', gap: typing ? 10 : 15 }}
          >
            <Text style={[s.title, { fontSize: typing ? 21 : 28 }]}>
              {t(
                recovery ? 'Save recovery codes' : verify ? 'Verify your sign-in' : 'Staff sign in',
              )}
            </Text>
            <Text style={s.small}>HotelQR Staff · Pilot 43 · v{appVersion} (50)</Text>
            {saved !== 'none' && !verify && !recovery && (
              <View style={s.row}>
                <Button
                  light
                  small
                  title={
                    restoringNow
                      ? 'Unlocking…'
                      : saved === 'bio'
                        ? 'Sign in with biometrics'
                        : 'Continue saved session'
                  }
                  disabled={!ready || restoringNow}
                  onPress={resume}
                />
                <Button
                  light
                  small
                  title="Sign out"
                  disabled={restoringNow}
                  onPress={() => {
                    forget();
                    markSaved('none');
                    void send('/auth/logout', '', {}).catch(() => {});
                  }}
                />
              </View>
            )}
            {!recovery && connection.status !== 'online' && (
              <View
                style={{ gap: 6, padding: 12, borderRadius: 14, backgroundColor: tint('#e4ebdf') }}
              >
                <Text accessibilityLiveRegion="polite" style={s.text}>
                  {t(connection.label)}
                </Text>
                {connection.status !== 'checking' && (
                  <>
                    <Text style={s.small}>Retrying automatically. You can practise offline.</Text>
                    <Button small light title="Retry connection" onPress={connection.retry} />
                  </>
                )}
              </View>
            )}
            {recovery ? (
              <>
                <Text style={s.text}>
                  Keep these single-use codes in a safe place before continuing.
                </Text>
                <Text selectable style={s.text}>
                  {recovery.codes.join('\n')}
                </Text>
                <Button title="Continue" onPress={() => finish(recovery.client)} />
              </>
            ) : (
              <>
                {verify ? (
                  <>
                    {!!enroll && (
                      <>
                        <Text style={s.text}>Enter this setup key in your authenticator.</Text>
                        <Text selectable style={s.h}>
                          {enroll}
                        </Text>
                      </>
                    )}
                    <Text style={s.small}>Enter your authenticator or recovery code.</Text>
                    <TextInput
                      style={s.input}
                      value={mfa}
                      placeholder="Verification code"
                      onChangeText={code}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="one-time-code"
                    />
                  </>
                ) : (
                  <>
                    {badgeEnabled && (
                      <View
                        style={{
                          padding: 4,
                          borderRadius: 16,
                          backgroundColor: tint('#e8e7dc'),
                          flexDirection: 'row',
                        }}
                      >
                        {[false, true].map((b) => (
                          <Pressable
                            accessibilityRole="tab"
                            accessibilityState={{ selected: b === badge }}
                            key={String(b)}
                            style={[
                              s.row,
                              {
                                flex: 1,
                                borderRadius: 13,
                                minHeight: 42,
                                justifyContent: 'center',
                                backgroundColor: b === badge ? surface : 'transparent',
                                elevation: b === badge ? 1 : 0,
                                gap: 7,
                              },
                            ]}
                            onPress={() => {
                              if (b === badge && !profile) return;
                              chooseProfile('');
                              mode(b);
                              reset();
                              set('');
                              password('');
                            }}
                          >
                            {b ? (
                              <IdCard size={18} color={b === badge ? green : muted} />
                            ) : (
                              <Mail size={17} color={b === badge ? green : muted} />
                            )}
                            <Text
                              style={[
                                s.text,
                                {
                                  color: b === badge ? green : muted,
                                  fontFamily: b === badge ? 'Bold' : 'Semi',
                                  fontSize: 13,
                                },
                              ]}
                            >
                              {t(b ? 'Badge & PIN' : 'Email or phone')}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    )}
                    {ready && (profileError || !!profiles.length) && (
                      <View style={s.row}>
                        {profileError && (
                          <Text style={s.small}>Profiles unavailable · Retrying</Text>
                        )}
                        <Button
                          small
                          light
                          title="Refresh profiles"
                          onPress={() => reloadProfiles((n) => n + 1)}
                        />
                      </View>
                    )}
                    {!!profiles.length && (
                      <Choice
                        label="Saved on this station"
                        items={[{ id: '', name: 'Full sign-in' }, ...profiles]}
                        value={profile}
                        set={(v) => {
                          chooseProfile(v);
                          mode(false);
                          reset();
                          set('');
                          password('');
                        }}
                      />
                    )}
                    {!profile && (
                      <View style={{ gap: 6 }}>
                        <Text style={s.text}>
                          {t(badge ? 'Staff badge' : 'Email or phone number')}
                        </Text>
                        <View style={[s.row, s.input, { flexWrap: 'nowrap' }]}>
                          <TextInput
                            accessibilityLabel={
                              badge ? 'Badge credential' : 'Email or phone number'
                            }
                            style={[s.fill, s.text, { minHeight: 50 }]}
                            value={id}
                            returnKeyType="next"
                            onSubmitEditing={() => passwordField.current?.focus()}
                            submitBehavior="submit"
                            autoComplete={badge ? 'off' : 'email'}
                            onChangeText={set}
                            autoCapitalize="none"
                            autoCorrect={false}
                            placeholderTextColor={muted}
                            placeholder={badge ? 'Scan or type your code' : 'name@hotel.com'}
                            keyboardType={badge ? 'default' : 'default'}
                          />
                          {badge && (
                            <Pressable
                              accessibilityLabel="Scan badge"
                              hitSlop={10}
                              onPress={async () => {
                                if (permission?.granted || (await ask()).granted) camera(true);
                                else fail('Allow camera access to scan a badge.');
                              }}
                            >
                              <ScanLine color={green} />
                            </Pressable>
                          )}
                        </View>
                      </View>
                    )}
                    <View style={{ gap: 6 }}>
                      <Text style={s.text}>{t(badge || profile ? 'PIN' : 'Password')}</Text>
                      <View style={[s.row, s.input, { flexWrap: 'nowrap' }]}>
                        <KeyRound size={17} color={muted} />
                        <TextInput
                          ref={passwordField}
                          returnKeyType="done"
                          onSubmitEditing={() => Keyboard.dismiss()}
                          accessibilityLabel={badge || profile ? 'PIN' : 'Password'}
                          style={[s.fill, s.text, { minHeight: 50 }]}
                          placeholderTextColor={muted}
                          placeholder={badge || profile ? 'Enter PIN' : 'Enter password'}
                          value={secret}
                          autoComplete={badge || profile ? 'off' : 'current-password'}
                          secureTextEntry={!reveal}
                          keyboardType={badge || profile ? 'number-pad' : 'default'}
                          onChangeText={password}
                          autoCapitalize="none"
                          autoCorrect={false}
                        />
                        <Pressable
                          hitSlop={11}
                          accessibilityLabel={reveal ? 'Hide password' : 'Show password'}
                          onPress={() => show(!reveal)}
                        >
                          {reveal ? (
                            <EyeOff size={19} color={green} />
                          ) : (
                            <Eye size={19} color={green} />
                          )}
                        </Pressable>
                      </View>
                    </View>
                  </>
                )}
                {!verify && ready && (
                  <>
                    <Choice
                      label="After sign-in"
                      value={remember}
                      set={(v) => changeRemember(v as Remember)}
                      items={[
                        { id: 'device', name: 'Keep me signed in' },
                        ...(Store.canUseBiometricAuthentication()
                          ? [{ id: 'bio', name: 'Require biometrics to reopen' }]
                          : []),
                        { id: 'none', name: 'Shared device · this session only' },
                      ]}
                    />
                    <Text style={s.small}>
                      {remember === 'bio'
                        ? 'Anyone with enrolled biometrics on this device can unlock this account.'
                        : remember === 'device'
                          ? 'Use only on your personal device. Sign out before handing it over.'
                          : 'Sign in again when the session ends.'}
                    </Text>
                  </>
                )}
                {!!error && (
                  <Text accessibilityRole="alert" style={[s.text, { color: '#a33628' }]}>
                    {error}
                  </Text>
                )}
                <Button
                  title={!ready && profile ? 'Work offline' : verify ? 'Verify' : 'Sign in'}
                  icon={<ArrowRight color="white" size={18} />}
                  disabled={
                    restoringNow ||
                    (!ready &&
                      (!profile ||
                        verify ||
                        connection.status === 'checking' ||
                        !profiles.some((p) => p.id === profile))) ||
                    (profile ? !/^\d{6}$/.test(secret) : !id.trim()) ||
                    !secret ||
                    (verify && !mfa)
                  }
                  onPress={login}
                />
                {!verify && (
                  <>
                    <Button
                      title="Activate account or reset password"
                      light
                      small
                      onPress={() => setup(true)}
                    />
                    {nativeKeys(methods) && (
                      <Button
                        title="Use a passkey on this device"
                        light
                        onPress={async () => {
                          const c = new Client(await ceremony());
                          try {
                            await c.clock();
                            await c.access();
                            if (!c.receptionHotel && !c.outlets.length)
                              throw Error('No outlet assigned');
                            clearGrant();
                            await finish(c);
                          } catch (e) {
                            c.close();
                            throw e;
                          }
                        }}
                      />
                    )}
                    {methods.nativeTransfer && (methods.enabled || methods.passkeyEnabled) && (
                      <Button
                        title={
                          methods.enabled ? 'Company or browser sign-in' : 'Sign in with passkey'
                        }
                        light
                        onPress={browserLogin}
                      />
                    )}
                  </>
                )}
                {verify && <Button title="Back to sign in" light onPress={reset} />}
              </>
            )}
            {!verify && !recovery && (
              <>
                <Choice label="Language" items={languages} value={locale} set={change} />
                <Practice />
              </>
            )}
            <View style={[s.row, { justifyContent: 'center', paddingTop: 4 }]}>
              <View style={[s.fill, { height: 1, backgroundColor: line }]} />
              <ShieldCheck size={15} color={green} />
              <Text style={[s.small, { color: ink }]}>Secure staff access</Text>
              <View style={[s.fill, { height: 1, backgroundColor: line }]} />
            </View>
          </View>
        </View>
      </ScrollView>
      {activate && (
        <Activation
          initial={invitation}
          close={() => {
            setInvitation('');
            setup(false);
          }}
        />
      )}
      {scan && (
        <Sheet title="Scan staff badge" close={() => camera(false)}>
          <CameraView
            style={{ height: 330 }}
            barcodeScannerSettings={{ barcodeTypes: ['qr', 'code128'] }}
            onBarcodeScanned={({ data }) => {
              camera(false);
              if (data.startsWith('hqr_badge_v1_') || /^[0-9]{24}$/.test(data)) set(data);
              else fail('Scan a valid hotel staff badge.');
            }}
          />
        </Sheet>
      )}
    </KeyboardAvoidingView>
  );
}
