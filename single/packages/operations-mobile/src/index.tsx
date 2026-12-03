import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

declare const process: { env: Record<string, string | undefined> };

export type OperationalRole = 'waiter' | 'kitchen' | 'bar';
type RoleAssignment = { role: string; propertyId: string; outletId?: string | null };
type User = { id: string; name: string; email: string; roles: RoleAssignment[] };
type Session = { accessToken: string; refreshToken: string; user: User };
type Outlet = { id: string; nameI18n: Record<string, string>; isAcceptingOrders: boolean };
type QueuedAction = { id: string; path: string; method: string; body?: unknown; createdAt: string };
type TicketItem = {
  id: string;
  quantity: number;
  status: string;
  linePriceMinor?: number;
  menuItemSnapshot: Record<string, unknown>;
  outletMenuItem?: { id: string; kitchenStation: string; availability86s: unknown[] };
};
type Ticket = {
  id: string;
  number: string;
  status: string;
  totalMinor?: number;
  currency?: string;
  paymentMethod?: string;
  claimedByStaff?: string | null;
  table?: { id: string; label: string; section?: string | null } | null;
  room?: { number: string } | null;
  items: TicketItem[];
};
type WaiterBoard = {
  orders: Ticket[];
  tables: Array<{ id: string; label: string; section?: string | null }>;
  requests: Array<{
    id: string;
    type: string;
    details?: string | null;
    status: string;
    assignedStaffId?: string | null;
    guestSession: { table?: { label: string } | null; room?: { number: string } | null };
  }>;
};

const configuredApi = process.env.EXPO_PUBLIC_API_URL ?? 'https://staff.ternopildew.com';
const API_URL = configuredApi.replace(/\/$/, '');
if (!/^https:\/\//.test(API_URL) && process.env.NODE_ENV === 'production') {
  throw new Error('EXPO_PUBLIC_API_URL must use HTTPS in production');
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function raw<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const payload = (await response.json().catch(() => null)) as
    T | { error?: { message?: string } } | null;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      (payload as { error?: { message?: string } } | null)?.error?.message ??
        `Request failed (${response.status})`,
    );
  }
  return payload as T;
}

function title(snapshot: Record<string, unknown>) {
  const name = snapshot.name;
  if (typeof name === 'string') return name;
  const localized = snapshot.nameI18n;
  if (localized && typeof localized === 'object') {
    return Object.values(localized as Record<string, string>)[0] ?? 'Menu item';
  }
  return 'Menu item';
}

export function OperationalApp({ role }: { role: OperationalRole }) {
  const tokenKey = `hotelqr.operations.${role}.session.v1`;
  const queueKey = `hotelqr.operations.${role}.queue.v1`;
  const [session, setSession] = useState<Session | null>(null);
  const sessionRef = useRef<Session | null>(null);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [outletId, setOutletId] = useState('');
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [board, setBoard] = useState<WaiterBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState(0);
  const refreshPromiseRef = useRef<Promise<Session> | null>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const persistSession = useCallback(
    async (next: Session | null) => {
      sessionRef.current = next;
      setSession(next);
      if (next) {
        await SecureStore.setItemAsync(tokenKey, JSON.stringify(next), {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
      } else {
        await SecureStore.deleteItemAsync(tokenKey);
      }
    },
    [tokenKey],
  );

  const refreshSession = useCallback(async () => {
    if (!refreshPromiseRef.current) {
      const current = sessionRef.current;
      if (!current) throw new ApiError(401, 'Sign in required');
      const refresh = raw<Session>('/api/v1/auth/mobile/refresh', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: current.refreshToken, appRole: role }),
      }).then(async (next) => {
        await persistSession(next);
        return next;
      });
      refreshPromiseRef.current = refresh;
      const clearRefresh = () => {
        if (refreshPromiseRef.current === refresh) refreshPromiseRef.current = null;
      };
      void refresh.then(clearRefresh, clearRefresh);
    }
    return refreshPromiseRef.current;
  }, [persistSession, role]);

  const authorized = useCallback(
    async <T,>(path: string, init: RequestInit = {}) => {
      let current = sessionRef.current;
      if (!current) throw new ApiError(401, 'Sign in required');
      try {
        return await raw<T>(path, init, current.accessToken);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        current = await refreshSession();
        return raw<T>(path, init, current.accessToken);
      }
    },
    [refreshSession],
  );

  const lastTouch = useRef(0);
  const mobileClock = useRef(0);
  const syncClock = useCallback(
    async (activity: boolean) => {
      const current = sessionRef.current;
      if (!current) return;
      if (activity && Date.now() - lastTouch.current < 5000) return;
      if (activity) lastTouch.current = Date.now();
      try {
        const clock = await authorized<{ idleUntil?: number; expiresAt?: number }>(
          activity ? '/api/v1/auth/session/activity' : '/api/v1/auth/session/clock',
          activity ? { method: 'POST', body: '{}' } : {},
        );
        if (sessionRef.current?.user.id === current.user.id && clock.idleUntil && clock.expiresAt)
          mobileClock.current = Math.min(clock.idleUntil, clock.expiresAt);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) await persistSession(null);
      }
    },
    [authorized, persistSession],
  );
  useEffect(() => {
    if (!session) {
      mobileClock.current = 0;
      return;
    }
    void syncClock(false);
    const timer = setInterval(() => {
      if (mobileClock.current && Date.now() >= mobileClock.current) void persistSession(null);
    }, 1000);
    return () => clearInterval(timer);
  }, [session, persistSession, syncClock]);

  const readQueue = useCallback(async () => {
    const stored = await SecureStore.getItemAsync(queueKey);
    const queue = stored ? (JSON.parse(stored) as QueuedAction[]) : [];
    setPending(queue.length);
    return queue;
  }, [queueKey]);

  const flushQueue = useCallback(async () => {
    const queue = await readQueue();
    const remaining: QueuedAction[] = [];
    for (const action of queue) {
      try {
        await authorized(action.path, {
          method: action.method,
          body: action.body === undefined ? undefined : JSON.stringify(action.body),
        });
      } catch (error) {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) continue;
        remaining.push(action);
      }
    }
    await SecureStore.setItemAsync(queueKey, JSON.stringify(remaining));
    setPending(remaining.length);
  }, [authorized, queueKey, readQueue]);

  const action = useCallback(
    async (path: string, method = 'POST', body?: unknown) => {
      try {
        await authorized(path, {
          method,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (error) {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) throw error;
        const queue = await readQueue();
        queue.push({
          id: `${Date.now()}-${Math.random()}`,
          path,
          method,
          body,
          createdAt: new Date().toISOString(),
        });
        if (queue.length > 8) queue.splice(0, queue.length - 8);
        await SecureStore.setItemAsync(queueKey, JSON.stringify(queue));
        setPending(queue.length);
        Alert.alert('Saved offline', 'The action will sync when the connection returns.');
      }
    },
    [authorized, queueKey, readQueue],
  );

  const load = useCallback(async () => {
    if (!sessionRef.current) return;
    await flushQueue();
    const nextOutlets = await authorized<Outlet[]>('/api/v1/staff/outlets');
    setOutlets(nextOutlets);
    const selected = nextOutlets.some((item) => item.id === outletId)
      ? outletId
      : (nextOutlets[0]?.id ?? '');
    setOutletId(selected);
    if (!selected) return;
    if (role === 'waiter') {
      setBoard(await authorized<WaiterBoard>(`/api/v1/staff/outlet/${selected}/waiter-board`));
    } else {
      const result = await authorized<Ticket[]>(`/api/v1/staff/outlet/${selected}/kds`);
      setTickets(
        role === 'bar'
          ? result
              .map((ticket) => ({
                ...ticket,
                items: ticket.items.filter((item) => item.outletMenuItem?.kitchenStation === 'bar'),
              }))
              .filter((ticket) => ticket.items.length > 0)
          : result,
      );
    }
  }, [authorized, flushQueue, outletId, role]);

  useEffect(() => {
    void (async () => {
      const stored = await SecureStore.getItemAsync(tokenKey);
      if (stored) {
        try {
          await persistSession(JSON.parse(stored) as Session);
        } catch {
          await persistSession(null);
        }
      }
      await readQueue();
      setLoading(false);
    })();
  }, [persistSession, readQueue, tokenKey]);

  useEffect(() => {
    if (!session) return;
    void load().catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 401) void persistSession(null);
    });
    const timer = setInterval(() => void load().catch(() => undefined), 12_000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void load().catch(() => undefined);
    });
    return () => {
      clearInterval(timer);
      listener.remove();
    };
  }, [load, persistSession, session]);

  if (loading) return <Centered label={`Opening ${role} operations…`} />;
  if (!session) return <Login role={role} onSession={persistSession} />;

  return (
    <SafeAreaView style={styles.safe} onTouchStart={() => void syncClock(true)}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load()
                .catch((error: unknown) =>
                  Alert.alert(
                    'Refresh failed',
                    error instanceof Error ? error.message : 'Try again.',
                  ),
                )
                .finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <View style={styles.topline}>
          <View>
            <Text style={styles.eyebrow}>HOTELQR · {role.toUpperCase()}</Text>
            <Text style={styles.title}>{session.user.name}</Text>
          </View>
          <Pressable
            onPress={() =>
              void raw('/api/v1/auth/logout', {
                method: 'POST',
                body: JSON.stringify({ refreshToken: session.refreshToken }),
              })
                .catch(() => undefined)
                .finally(() => persistSession(null))
            }
          >
            <Text style={styles.link}>Sign out</Text>
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.outletStrip}>
          {outlets.map((outlet) => (
            <Pressable
              key={outlet.id}
              style={[styles.pill, outlet.id === outletId && styles.pillActive]}
              onPress={() => setOutletId(outlet.id)}
            >
              <Text style={outlet.id === outletId ? styles.pillActiveText : styles.pillText}>
                {Object.values(outlet.nameI18n)[0] ?? 'Outlet'}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        {pending > 0 ? (
          <Text style={styles.offline}>
            {pending} offline action{pending === 1 ? '' : 's'} waiting to sync
          </Text>
        ) : null}
        {role === 'waiter' ? (
          <WaiterPanel userId={session.user.id} board={board} action={action} reload={load} />
        ) : (
          <StationPanel role={role} tickets={tickets} action={action} reload={load} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Login({
  role,
  onSession,
}: {
  role: OperationalRole;
  onSession: (session: Session) => Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.login} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>HOTELQR OPERATIONS</Text>
        <Text style={styles.hero}>{role[0]!.toUpperCase() + role.slice(1)} console</Text>
        <Text style={styles.subtle}>
          Your account must be assigned to this app. Sessions are encrypted on this device.
        </Text>
        <Text style={styles.label}>Work email</Text>
        <TextInput
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          style={styles.input}
        />
        <Text style={styles.label}>Password</Text>
        <TextInput
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          style={styles.input}
        />
        <Text style={styles.label}>Authenticator code (when required)</Text>
        <TextInput
          keyboardType="number-pad"
          value={mfaCode}
          onChangeText={setMfaCode}
          style={styles.input}
        />
        <Pressable
          disabled={busy}
          style={styles.primary}
          onPress={() => {
            setBusy(true);
            void raw<Session>('/api/v1/auth/mobile/login', {
              method: 'POST',
              body: JSON.stringify({
                email,
                password,
                appRole: role,
                ...(mfaCode ? { mfaCode } : {}),
              }),
            })
              .then(onSession)
              .catch((error: unknown) =>
                Alert.alert(
                  'Sign in failed',
                  error instanceof Error ? error.message : 'Try again.',
                ),
              )
              .finally(() => setBusy(false));
          }}
        >
          <Text style={styles.primaryText}>{busy ? 'Signing in…' : 'Sign in securely'}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function WaiterPanel({
  userId,
  board,
  action,
  reload,
}: {
  userId: string;
  board: WaiterBoard | null;
  action: (path: string, method?: string, body?: unknown) => Promise<void>;
  reload: () => Promise<void>;
}) {
  const [transfer, setTransfer] = useState<Record<string, string>>({});
  if (!board) return <Centered label="Loading floor…" />;
  return (
    <View>
      <Text style={styles.section}>Guest requests</Text>
      {board.requests.length === 0 ? (
        <Text style={styles.empty}>No open calls.</Text>
      ) : (
        board.requests.map((request) => (
          <View key={request.id} style={styles.card}>
            <Text style={styles.cardTitle}>{request.type.replaceAll('_', ' ')}</Text>
            <Text style={styles.subtle}>
              {request.guestSession.table?.label ??
                `Room ${request.guestSession.room?.number ?? '—'}`}{' '}
              · {request.status}
            </Text>
            {request.details ? <Text>{request.details}</Text> : null}
            <View style={styles.actions}>
              {request.status === 'open' ? (
                <Action
                  label="Claim"
                  onPress={() =>
                    action(`/api/v1/staff/service-requests/${request.id}/claim`).then(reload)
                  }
                />
              ) : null}
              <Action
                label="Complete"
                quiet
                onPress={() =>
                  action(`/api/v1/staff/service-requests/${request.id}/complete`).then(reload)
                }
              />
            </View>
          </View>
        ))
      )}
      <Text style={styles.section}>Active tables</Text>
      {board.orders.length === 0 ? (
        <Text style={styles.empty}>No active orders.</Text>
      ) : (
        board.orders.map((ticket) => (
          <View key={ticket.id} style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.cardTitle}>#{ticket.number}</Text>
              <Text style={styles.badge}>{ticket.status.replaceAll('_', ' ')}</Text>
            </View>
            <Text style={styles.location}>
              {ticket.table?.label ?? `Room ${ticket.room?.number ?? '—'}`}
            </Text>
            {ticket.items.map((item) => (
              <Text key={item.id} style={styles.item}>
                {item.quantity}× {title(item.menuItemSnapshot)} · {item.status}
              </Text>
            ))}
            <Text style={styles.total}>
              {ticket.currency} {((ticket.totalMinor ?? 0) / 100).toFixed(2)} ·{' '}
              {ticket.paymentMethod?.replaceAll('_', ' ')}
            </Text>
            <ScrollView horizontal>
              {board.tables
                .filter((table) => table.id !== ticket.table?.id)
                .map((table) => (
                  <Pressable
                    key={table.id}
                    style={[
                      styles.miniPill,
                      transfer[ticket.id] === table.id && styles.miniPillActive,
                    ]}
                    onPress={() => setTransfer((value) => ({ ...value, [ticket.id]: table.id }))}
                  >
                    <Text>{table.label}</Text>
                  </Pressable>
                ))}
            </ScrollView>
            {transfer[ticket.id] ? (
              <Action
                label="Transfer table"
                onPress={() =>
                  action(`/api/v1/staff/orders/${ticket.id}/table-transfer`, 'POST', {
                    tableId: transfer[ticket.id],
                    reason: 'Guest moved by waiter',
                  }).then(reload)
                }
              />
            ) : null}
            {ticket.status === 'ready' && !ticket.claimedByStaff ? (
              <Action
                label="Claim delivery"
                onPress={() => action(`/api/v1/staff/orders/${ticket.id}/claim`).then(reload)}
              />
            ) : null}
            {ticket.status === 'ready' && ticket.claimedByStaff === userId ? (
              <Action
                label="Leave kitchen"
                onPress={() => action(`/api/v1/staff/orders/${ticket.id}/out`).then(reload)}
              />
            ) : null}
            {ticket.status === 'out_for_delivery' && ticket.claimedByStaff === userId ? (
              <Action
                label="Mark delivered"
                onPress={() => action(`/api/v1/staff/orders/${ticket.id}/delivered`).then(reload)}
              />
            ) : null}
          </View>
        ))
      )}
    </View>
  );
}

function StationPanel({
  role,
  tickets,
  action,
  reload,
}: {
  role: 'kitchen' | 'bar';
  tickets: Ticket[];
  action: (path: string, method?: string, body?: unknown) => Promise<void>;
  reload: () => Promise<void>;
}) {
  return (
    <View>
      <Text style={styles.section}>{role === 'bar' ? 'Bar rail' : 'Kitchen rail'}</Text>
      {tickets.length === 0 ? (
        <Text style={styles.empty}>No active tickets.</Text>
      ) : (
        tickets.map((ticket) => (
          <View key={ticket.id} style={styles.card}>
            <View style={styles.row}>
              <Text style={styles.cardTitle}>#{ticket.number}</Text>
              <Text style={styles.badge}>{ticket.status}</Text>
            </View>
            <Text style={styles.location}>
              {ticket.table?.label ?? `Room ${ticket.room?.number ?? '—'}`}
            </Text>
            {ticket.items.map((item) => (
              <View key={item.id} style={styles.itemRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.item}>
                    {item.quantity}× {title(item.menuItemSnapshot)}
                  </Text>
                  <Text style={styles.subtle}>{item.status}</Text>
                </View>
                {role === 'bar' && item.status === 'pending' ? (
                  <Action
                    label="Start"
                    quiet
                    onPress={() =>
                      action(`/api/v1/staff/orders/${ticket.id}/items/${item.id}/status`, 'PATCH', {
                        status: 'preparing',
                      }).then(reload)
                    }
                  />
                ) : null}
                {item.status !== 'done' ? (
                  <Action
                    label="Done"
                    quiet
                    onPress={() =>
                      action(`/api/v1/staff/orders/${ticket.id}/items/${item.id}/status`, 'PATCH', {
                        status: 'done',
                      }).then(reload)
                    }
                  />
                ) : null}
                {item.outletMenuItem ? (
                  <Action
                    label="86"
                    danger
                    onPress={() =>
                      action(`/api/v1/staff/outlet-menu/${item.outletMenuItem!.id}/86`, 'POST', {
                        reason: `Marked unavailable by ${role}`,
                      }).then(reload)
                    }
                  />
                ) : null}
              </View>
            ))}
            <View style={styles.actions}>
              {role === 'kitchen' && ticket.status === 'placed' ? (
                <Action
                  label="Accept"
                  onPress={() => action(`/api/v1/staff/orders/${ticket.id}/accept`).then(reload)}
                />
              ) : null}
              {role === 'kitchen' && ticket.status === 'accepted' ? (
                <Action
                  label="Start"
                  onPress={() =>
                    action(`/api/v1/staff/orders/${ticket.id}/status`, 'PATCH', {
                      status: 'preparing',
                    }).then(reload)
                  }
                />
              ) : null}
              {role === 'kitchen' && ticket.status === 'preparing' ? (
                <Action
                  label="Ready"
                  onPress={() =>
                    action(`/api/v1/staff/orders/${ticket.id}/status`, 'PATCH', {
                      status: 'ready',
                    }).then(reload)
                  }
                />
              ) : null}
            </View>
          </View>
        ))
      )}
    </View>
  );
}

function Action({
  label,
  onPress,
  quiet,
  danger,
}: {
  label: string;
  onPress: () => void;
  quiet?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      style={[styles.action, quiet && styles.actionQuiet, danger && styles.actionDanger]}
      onPress={onPress}
    >
      <Text style={[styles.actionText, quiet && styles.actionQuietText]}>{label}</Text>
    </Pressable>
  );
}
function Centered({ label }: { label: string }) {
  return (
    <SafeAreaView style={styles.center}>
      <ActivityIndicator color="#14b8a6" />
      <Text style={styles.subtle}>{label}</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f4f7f6' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  page: { padding: 20, paddingBottom: 64 },
  login: { flexGrow: 1, justifyContent: 'center', padding: 28 },
  topline: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: { color: '#0f766e', fontSize: 12, fontWeight: '800', letterSpacing: 1.4 },
  title: { color: '#10231f', fontSize: 28, fontWeight: '800', marginTop: 3 },
  hero: { color: '#10231f', fontSize: 42, lineHeight: 45, fontWeight: '800', marginVertical: 14 },
  subtle: { color: '#60736e', lineHeight: 20 },
  label: { color: '#263a35', fontSize: 13, fontWeight: '700', marginTop: 18, marginBottom: 7 },
  input: {
    backgroundColor: '#fff',
    borderColor: '#ccd7d4',
    borderWidth: 1,
    borderRadius: 14,
    minHeight: 52,
    paddingHorizontal: 15,
    fontSize: 16,
  },
  primary: {
    marginTop: 24,
    backgroundColor: '#10231f',
    minHeight: 54,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  link: { color: '#0f766e', fontWeight: '700' },
  outletStrip: { marginVertical: 20, flexGrow: 0 },
  pill: {
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: '#e4ebe9',
    marginRight: 8,
  },
  pillActive: { backgroundColor: '#10231f' },
  pillText: { color: '#38504a', fontWeight: '700' },
  pillActiveText: { color: '#fff', fontWeight: '700' },
  offline: { backgroundColor: '#fff3cd', color: '#664d03', padding: 10, borderRadius: 10 },
  section: { fontSize: 20, fontWeight: '800', color: '#10231f', marginTop: 20, marginBottom: 10 },
  empty: { color: '#60736e', backgroundColor: '#fff', padding: 18, borderRadius: 16 },
  card: {
    backgroundColor: '#fff',
    borderColor: '#dae2e0',
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: '#10231f', fontSize: 18, fontWeight: '800', textTransform: 'capitalize' },
  badge: {
    color: '#0f766e',
    backgroundColor: '#e7f8f4',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  location: { color: '#344b45', fontWeight: '700', marginTop: 8, marginBottom: 10 },
  item: { color: '#2d413c', lineHeight: 24 },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 7,
    borderBottomColor: '#edf1f0',
    borderBottomWidth: 1,
  },
  total: { fontWeight: '800', color: '#10231f', marginTop: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  action: {
    alignSelf: 'flex-start',
    backgroundColor: '#0f766e',
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 10,
  },
  actionQuiet: { backgroundColor: '#e5efed' },
  actionDanger: { backgroundColor: '#a23b3b' },
  actionText: { color: '#fff', fontWeight: '800' },
  actionQuietText: { color: '#193b34' },
  miniPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#edf1f0',
    borderRadius: 999,
    marginRight: 6,
    marginTop: 10,
  },
  miniPillActive: { backgroundColor: '#9fe0d3' },
});
