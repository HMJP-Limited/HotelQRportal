import { formats } from './i18n';
import { appLanguage, translate } from './i18n';
import { Text, Pressable, TextInput, Alert } from './locale';
import { tint, surface } from './theme';
import { useLanguage } from './locale';
import React, { createContext, useContext, useState, useRef, useEffect } from 'react';
import {
  View,
  ScrollView,
  Modal,
  KeyboardAvoidingView,
  StyleSheet,
  ActivityIndicator,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { X, Check, ChevronDown, Printer, Share2 } from 'lucide-react-native';
import { type Client, message, orders } from './client';
import type { Outlet, scope } from './policy';
import { night, primary, theme, subscribeAppearance } from './theme';
function palette() {
  const green = night ? '#9ae6c1' : primary,
    ink = night ? '#f0f7f6' : '#233c34',
    muted = night ? '#b8cdca' : '#465e53',
    cream = night
      ? '#0c191e'
      : theme === 'ocean'
        ? tint('#edf4fa')
        : theme === 'plum'
          ? '#f4edf6'
          : '#f4f1e8',
    line = night ? '#41585c' : '#d5d9cd',
    gold = '#e6d39b',
    red = night ? '#ffb2a1' : '#a33628';
  const s = StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      flexWrap: 'wrap',
      alignContent: 'center',
    },
    col: { gap: 12 },
    fill: { flex: 1, minWidth: 0 },
    card: {
      borderRadius: 18,
      backgroundColor: surface,
      padding: 16,
      borderWidth: 1,
      borderColor: line,
      gap: 11,
    },
    text: { fontFamily: 'Semi', fontSize: 14, color: ink, lineHeight: 21 },
    h: { fontFamily: 'Bold', fontSize: 18, color: ink, letterSpacing: -0.55 },
    title: { fontFamily: 'Bold', fontSize: 26, color: ink, letterSpacing: -1 },
    small: { fontFamily: 'Semi', fontSize: 12, color: muted, lineHeight: 18 },
    cap: {
      fontFamily: 'Bold',
      fontSize: 10,
      color: green,
      letterSpacing: 1.55,
      textTransform: 'uppercase',
    },
    input: {
      fontFamily: 'Semi',
      backgroundColor: surface,
      borderColor: '#dcded3',
      borderWidth: 1,
      minHeight: 48,
      paddingHorizontal: 13,
      borderRadius: 12,
      fontSize: 15,
      color: ink,
    },
    btn: {
      minHeight: 46,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: 13,
      flexDirection: 'row',
      paddingHorizontal: 15,
      paddingVertical: 10,
      gap: 7,
    },
  });
  return { green, ink, muted, cream, line, gold, red, s };
}
export let { green, ink, muted, cream, line, gold, red, s } = palette();
subscribeAppearance(() => {
  ({ green, ink, muted, cream, line, gold, red, s } = palette());
});
export const money = (v: any, c = 'NGN') =>
  new Intl.NumberFormat(formats(), { style: 'currency', currency: c }).format(Number(v) / 100);
export const name = (r: any) =>
  r?.nameI18n?.[appLanguage()] ||
  r?.nameI18n?.en ||
  r?.name ||
  r?.label ||
  r?.number ||
  r?.title ||
  r?.type ||
  r?.id;
export const pretty = (v: any) =>
  String(v ?? '')
    .replaceAll('_', ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (v) => v.toUpperCase());
export function Button({
  title,
  busyTitle,
  onPress,
  light,
  danger,
  disabled,
  icon,
  flex,
  small,
}: {
  title: string;
  busyTitle?: string;
  onPress: () => unknown;
  light?: boolean;
  danger?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  flex?: boolean;
  small?: boolean;
}) {
  const { t } = useLanguage();
  title = t(title);
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy && busyTitle ? t(busyTitle) : title}
      accessibilityState={{ busy, disabled: !!disabled || busy }}
      disabled={disabled || busy}
      style={({ pressed }) => [
        s.btn,
        flex && { flexGrow: 1 },
        small && { paddingHorizontal: 11, minHeight: 44, paddingVertical: 7 },
        {
          backgroundColor: light
            ? danger
              ? tint('#faece9')
              : tint('#eaf1eb')
            : danger
              ? '#a33628'
              : primary,
          opacity: disabled ? 0.48 : pressed ? 0.72 : 1,
        },
      ]}
      onPress={async () => {
        if (lock.current) return;
        lock.current = true;
        wait(true);
        try {
          await onPress();
        } catch (e) {
          Alert.alert('Please check', message(e));
        } finally {
          wait(false);
          lock.current = false;
        }
      }}
    >
      {busy ? <ActivityIndicator color={light ? green : 'white'} /> : icon}
      <Text
        style={{
          fontFamily: 'Bold',
          fontSize: small ? 12 : 14,
          color: light ? (danger ? red : green) : 'white',
          flexShrink: 1,
          textAlign: 'center',
        }}
      >
        {busy && busyTitle ? t(busyTitle) : title}
      </Text>
    </Pressable>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const { t } = useLanguage();
  label = t(label);
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.small}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={muted}
        style={s.input}
        {...props}
        placeholder={props.placeholder ? t(props.placeholder) : undefined}
      />
    </View>
  );
}
export function Sheet({
  list = false,
  title,
  close,
  children,
}: {
  list?: boolean;
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const { t, locale } = useLanguage();
  return (
    <Modal visible hardwareAccelerated animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#06251d88' }}
      >
        <SafeAreaView
          edges={['bottom']}
          style={{
            direction: locale === 'ar' ? 'rtl' : 'ltr',
            backgroundColor: surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            maxHeight: '92%',
            height: list ? '92%' : undefined,
            width: '100%',
            maxWidth: 720,
            alignSelf: 'center',
          }}
        >
          <View style={[s.row, { padding: 16 }]}>
            <View style={s.fill}>
              {title === 'Workspaces' && <Text style={s.cap}>HotelQR staff</Text>}
              <Text style={title === 'Workspaces' ? s.title : s.h}>{t(title)}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Close')}
              hitSlop={12}
              onPress={close}
            >
              <X size={25} color={ink} />
            </Pressable>
          </View>
          {list ? (
            children
          ) : (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 14 }}
            >
              {children}
            </ScrollView>
          )}
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export function Choice({
  label,
  items,
  value,
  set,
}: {
  label: string;
  items: readonly any[];
  value: string;
  set: (id: string) => void;
}) {
  const [open, show] = useState(false),
    [q, search] = useState('');
  label = useLanguage().t(label);
  const current = items.find((r) => r.id === value);
  const display = (row: any) => {
    const value = name(row);
    if (!value) return translate('Choose…');
    if (row.nameI18n || row.number || /^[0-9a-f]{8}-/i.test(row.id)) return value;
    return translate(String(value));
  };
  return (
    <View style={{ gap: 5 }}>
      <Text style={s.small}>{label}</Text>
      <Pressable
        onPress={() => {
          search('');
          show(true);
        }}
        accessibilityRole="button"
        style={[s.input, s.row]}
      >
        <Text verbatim style={[s.text, s.fill]}>
          {display(current)}
        </Text>
        <ChevronDown size={17} color={green} />
      </Pressable>
      {open && (
        <Sheet title={label} close={() => show(false)}>
          {items.length > 8 && <Field label="Search" value={q} onChangeText={search} />}
          {items
            .filter((r) => String(display(r)).toLowerCase().includes(q.toLowerCase()))
            .map((r) => (
              <Pressable
                key={r.id}
                onPress={() => {
                  show(false);
                  set(r.id);
                }}
                style={[s.row, s.input]}
              >
                <Text verbatim style={[s.fill, s.text]}>
                  {display(r)}
                </Text>
                {r.id === value && <Check size={18} color={green} />}
              </Pressable>
            ))}
        </Sheet>
      )}
    </View>
  );
}
export function Tabs({
  items,
  value,
  set,
}: {
  items: Record<string, string>;
  value: string;
  set: (id: string) => void;
}) {
  return (
    <View style={s.row}>
      {Object.entries(items).map(([v, t]) => (
        <Button small key={v} title={t} light={v !== value} onPress={() => set(v)} />
      ))}
    </View>
  );
}
type Context = {
  initialValue?: string;
  client: Client;
  o: Outlet;
  access: ReturnType<typeof scope>;
  online: boolean;
  go: (path: string) => void;
  tick: number;
  unread: number;
  showAlerts: () => void;
  notice: string;
  dismiss: () => void;
  title: string;
  refresh: () => void;
  dirty: (v: boolean) => void;
  setBasket: (value: { count: number; amount: string; open?: () => void }) => void;
  selectOutlet: () => void;
};
export const Workspace = createContext<Context>(null!);
export const useWork = () => useContext(Workspace);
export function useFeed(path: string, interval = 0) {
  const { t } = useLanguage();
  const { client, online, tick, o, access } = useWork();
  const identity = JSON.stringify([o.id, access.roles, access.tasks, path]);
  const [state, set] = useState<{ path: string; data?: any; error?: string }>({ path });
  useEffect(() => {
    if (!path || !online) return;
    let valid = true,
      pending = false;
    const update = async () => {
      if (pending) return;
      pending = true;
      try {
        const data = await client.queue(o, path, tick);
        if (valid) set({ path: identity, data });
      } catch (e) {
        if (valid) set({ path: identity, error: message(e) });
      } finally {
        pending = false;
      }
    };
    void update();
    const timer = interval ? setInterval(update, interval) : undefined;
    return () => {
      valid = false;
      clearInterval(timer);
    };
  }, [client, identity, online, tick, interval]);
  const data =
    (online && state.path === identity ? state.data : undefined) ??
    (!online ? client.cached(o, path) : undefined);
  const error = !online
    ? 'Offline · Showing saved data'
    : state.path === identity
      ? state.error
      : null;
  return {
    data,
    status: error ? (
      <Text style={[s.text, { color: red }]}>{error}</Text>
    ) : data == null && path ? (
      <View
        style={s.card}
        accessible
        accessibilityRole="progressbar"
        accessibilityState={{ busy: true }}
        accessibilityLabel={t('Loading')}
      >
        <View style={s.row}>
          {[1, 2, 3].map((k) => (
            <View
              key={k}
              style={{ height: 34, flex: 1, borderRadius: 9, backgroundColor: line, opacity: 0.6 }}
            />
          ))}
        </View>
        <View style={{ height: 15, width: '40%', backgroundColor: line, borderRadius: 8 }} />
        <View style={{ height: 13, width: '70%', backgroundColor: cream, borderRadius: 7 }} />
      </View>
    ) : null,
  };
}
export function Documents({ reference }: { reference: string }) {
  const { t } = useLanguage();
  const { client, o, online } = useWork();
  const url = orders + '/outlets/' + o.id + '/print/' + encodeURIComponent(reference);
  const { data } = useFeed('/staff/outlets/' + o.id + '/equipment');
  const saved = !online && client.cachedPdf(o, url);
  const recent = client.history(o).find((j) => j.ref === reference && j.route !== 'Share');
  if (!online && !saved)
    return <Text style={s.small}>No saved PDF. Reconnect for the latest copy.</Text>;
  return (
    <View style={s.row}>
      {saved && (
        <Text style={s.small}>
          Offline copy · {new Date(saved.at).toLocaleString(formats())} · Recheck payment and
          balance online.
        </Text>
      )}
      <Button
        light
        icon={<Printer color={green} size={16} />}
        title="Print"
        busyTitle="Printing…"
        onPress={() =>
          client.print(o, () => client.document(url, false, 'pdf', !online, undefined, o))
        }
      />
      <Button
        light
        icon={<Share2 color={green} size={16} />}
        title="Share PDF"
        onPress={() => client.document(url, true, 'pdf', !online)}
      />
      {online && data?.counter && <Counter reference={reference} />}
      {recent && (
        <Text accessibilityLiveRegion="polite" style={[s.small, { width: '100%' }]}>
          {t('Last print')} · {recent.state}
          {recent.reason ? ' · ' + recent.reason : ''}
        </Text>
      )}
    </View>
  );
}
import { randomUUID } from 'expo-crypto';
function Counter({ reference }: { reference: string }) {
  const { client, o } = useWork();
  const [id, set] = useState(randomUUID);
  return (
    <Button
      title="Counter printer"
      onPress={async () => {
        await client.print(o, () =>
          client.api('/staff/outlets/' + o.id + '/equipment/receipt', {
            reference,
            requestId: id,
          }),
        );
        set(randomUUID());
        Alert.alert('Print requested');
      }}
    />
  );
}
