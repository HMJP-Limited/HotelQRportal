import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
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
import {
  ApiError,
  createReservationHandoff,
  getEntries,
  getProfile,
  type LoyaltyEntry,
  type LoyaltyProfile,
  revokeSession,
  signIn,
} from './src/api';

const TOKEN_KEY = 'hotelqr.mobile-loyalty-token.v1';

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<LoyaltyProfile | null>(null);
  const [entries, setEntries] = useState<LoyaltyEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [openingOrder, setOpeningOrder] = useState(false);
  const [openingBooking, setOpeningBooking] = useState(false);

  const clearSession = useCallback(async () => {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    setToken(null);
    setProfile(null);
    setEntries([]);
  }, []);

  const load = useCallback(
    async (accessToken: string) => {
      try {
        const [nextProfile, nextEntries] = await Promise.all([
          getProfile(accessToken),
          getEntries(accessToken),
        ]);
        setProfile(nextProfile);
        setEntries(nextEntries);
        setToken(accessToken);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) await clearSession();
        throw error;
      }
    },
    [clearSession],
  );

  useEffect(() => {
    void (async () => {
      const stored = await SecureStore.getItemAsync(TOKEN_KEY);
      if (stored) await load(stored).catch(() => undefined);
      setLoading(false);
    })();
  }, [load]);

  if (loading)
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color="#155e45" />
        <Text style={styles.muted}>Loading your membership…</Text>
      </SafeAreaView>
    );

  if (!token || !profile)
    return (
      <Login
        onSignedIn={async (accessToken, initialProfile) => {
          const initialEntries = await getEntries(accessToken);
          await SecureStore.setItemAsync(TOKEN_KEY, accessToken, {
            keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
          });
          setToken(accessToken);
          setProfile(initialProfile);
          setEntries(initialEntries);
        }}
      />
    );

  const pointsValue = (profile.pointsBalance * profile.pointValueMinor) / 100;
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.page}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load(token)
                .catch((error: unknown) =>
                  Alert.alert(
                    'Unable to refresh',
                    error instanceof Error ? error.message : 'Try again.',
                  ),
                )
                .finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <Text style={styles.eyebrow}>{profile.propertyName}</Text>
        <Text style={styles.title}>Welcome, {profile.name}</Text>
        <Text style={styles.member}>Member {profile.memberCode}</Text>

        <View
          style={styles.balanceCard}
          accessible
          accessibilityLabel={`${profile.pointsBalance} reward points`}
        >
          <Text style={styles.balanceLabel}>AVAILABLE REWARDS</Text>
          <Text style={styles.balance}>{profile.pointsBalance.toLocaleString()} pts</Text>
          <Text style={styles.balanceValue}>
            Worth {profile.currency}{' '}
            {pointsValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          style={styles.primaryButton}
          disabled={openingOrder}
          onPress={async () => {
            setOpeningOrder(true);
            try {
              const latest = await getProfile(token);
              await Linking.openURL(latest.guestUrl);
            } catch {
              Alert.alert('Ordering unavailable', 'Refresh your session and try again.');
            } finally {
              setOpeningOrder(false);
            }
          }}
        >
          <Text style={styles.primaryButtonText}>
            {openingOrder ? 'Opening menu…' : 'Order from the hotel'}
          </Text>
        </Pressable>

        {profile.reservationHandoffAvailable ? (
          <Pressable
            accessibilityRole="button"
            disabled={openingBooking}
            style={styles.secondaryButton}
            onPress={() => {
              setOpeningBooking(true);
              void createReservationHandoff(token)
                .then(({ url }) => Linking.openURL(url))
                .catch((error: unknown) =>
                  Alert.alert(
                    'Booking unavailable',
                    error instanceof Error ? error.message : 'Try again.',
                  ),
                )
                .finally(() => setOpeningBooking(false));
            }}
          >
            <Text style={styles.secondaryButtonText}>
              {openingBooking ? 'Opening reservations…' : 'Book another stay'}
            </Text>
          </Pressable>
        ) : null}

        <Text style={styles.sectionTitle}>Recent activity</Text>
        {entries.length === 0 ? (
          <Text style={styles.empty}>Your earned and redeemed points will appear here.</Text>
        ) : (
          entries.map((entry) => (
            <View key={entry.id} style={styles.entry}>
              <View style={styles.entryText}>
                <Text style={styles.entryTitle}>{entry.reason ?? entry.type}</Text>
                <Text style={styles.muted}>{new Date(entry.createdAt).toLocaleDateString()}</Text>
              </View>
              <Text style={[styles.entryPoints, entry.points < 0 && styles.negative]}>
                {entry.points > 0 ? '+' : ''}
                {entry.points}
              </Text>
            </View>
          ))
        )}

        <Pressable
          accessibilityRole="button"
          style={styles.linkButton}
          onPress={() =>
            void revokeSession(token)
              .catch(() => undefined)
              .finally(clearSession)
          }
        >
          <Text style={styles.linkButtonText}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Login({
  onSignedIn,
}: {
  onSignedIn: (token: string, profile: LoyaltyProfile) => Promise<void>;
}) {
  const [propertyCode, setPropertyCode] = useState('');
  const [memberCode, setMemberCode] = useState('');
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.loginPage} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>HOTELQR REWARDS</Text>
        <Text style={styles.hero}>Your stay, rewarded.</Text>
        <Text style={styles.intro}>
          See your points and return to hotel ordering from one secure place.
        </Text>
        <Text style={styles.label}>Hotel code</Text>
        <TextInput
          accessibilityLabel="Hotel code"
          autoCapitalize="characters"
          autoCorrect={false}
          style={styles.input}
          value={propertyCode}
          onChangeText={setPropertyCode}
        />
        <Text style={styles.label}>Membership code</Text>
        <TextInput
          accessibilityLabel="Membership code"
          autoCapitalize="characters"
          autoCorrect={false}
          style={styles.input}
          value={memberCode}
          onChangeText={setMemberCode}
        />
        <Text style={styles.label}>PIN</Text>
        <TextInput
          accessibilityLabel="Membership PIN"
          secureTextEntry
          keyboardType="number-pad"
          style={styles.input}
          value={pin}
          onChangeText={setPin}
          onSubmitEditing={() => undefined}
        />
        <Pressable
          accessibilityRole="button"
          disabled={submitting || !propertyCode.trim() || !memberCode.trim() || pin.length < 6}
          style={({ pressed }) => [
            styles.primaryButton,
            (pressed || submitting) && styles.buttonPressed,
          ]}
          onPress={() => {
            setSubmitting(true);
            void signIn(propertyCode, memberCode, pin)
              .then((session) => onSignedIn(session.accessToken, session.profile))
              .catch((error: unknown) =>
                Alert.alert(
                  'Unable to sign in',
                  error instanceof Error ? error.message : 'Try again.',
                ),
              )
              .finally(() => {
                setPin('');
                setSubmitting(false);
              });
          }}
        >
          <Text style={styles.primaryButtonText}>
            {submitting ? 'Signing in…' : 'View my rewards'}
          </Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f3f1e9' },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    backgroundColor: '#f3f1e9',
  },
  page: { padding: 24, paddingBottom: 52 },
  loginPage: { flexGrow: 1, justifyContent: 'center', padding: 28 },
  eyebrow: {
    color: '#155e45',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1.6,
    marginBottom: 8,
  },
  hero: { color: '#17211b', fontSize: 40, lineHeight: 44, fontWeight: '800', marginBottom: 14 },
  title: { color: '#17211b', fontSize: 30, fontWeight: '800' },
  intro: { color: '#4c5b51', fontSize: 17, lineHeight: 25, marginBottom: 34 },
  member: { color: '#566159', fontSize: 15, marginTop: 5, marginBottom: 24 },
  label: { color: '#243129', fontSize: 14, fontWeight: '700', marginBottom: 7 },
  input: {
    backgroundColor: '#ffffff',
    borderColor: '#a9b3ab',
    borderWidth: 1,
    borderRadius: 12,
    color: '#17211b',
    fontSize: 17,
    minHeight: 52,
    paddingHorizontal: 15,
    marginBottom: 18,
  },
  balanceCard: { backgroundColor: '#155e45', borderRadius: 22, padding: 24, marginBottom: 18 },
  balanceLabel: { color: '#d8eee4', fontSize: 12, fontWeight: '800', letterSpacing: 1.2 },
  balance: { color: '#ffffff', fontSize: 38, fontWeight: '800', marginTop: 8 },
  balanceValue: { color: '#d8eee4', fontSize: 15, marginTop: 5 },
  primaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#155e45',
    borderRadius: 13,
    minHeight: 54,
    paddingHorizontal: 20,
    marginTop: 4,
  },
  primaryButtonText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  secondaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: '#155e45',
    borderWidth: 1,
    borderRadius: 13,
    minHeight: 52,
    paddingHorizontal: 20,
    marginTop: 10,
  },
  secondaryButtonText: { color: '#155e45', fontSize: 16, fontWeight: '800' },
  buttonPressed: { opacity: 0.65 },
  sectionTitle: {
    color: '#17211b',
    fontSize: 21,
    fontWeight: '800',
    marginTop: 30,
    marginBottom: 12,
  },
  empty: {
    color: '#566159',
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 18,
    lineHeight: 21,
  },
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    marginBottom: 9,
  },
  entryText: { flex: 1, paddingRight: 12 },
  entryTitle: {
    color: '#243129',
    fontWeight: '700',
    fontSize: 15,
    textTransform: 'capitalize',
    marginBottom: 4,
  },
  entryPoints: { color: '#155e45', fontWeight: '800', fontSize: 18 },
  negative: { color: '#9f2d20' },
  muted: { color: '#5d6961', fontSize: 14 },
  linkButton: { alignItems: 'center', padding: 18, marginTop: 20 },
  linkButtonText: { color: '#155e45', fontWeight: '800', fontSize: 15 },
});
