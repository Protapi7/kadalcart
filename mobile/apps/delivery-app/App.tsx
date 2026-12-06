import React, { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { COLORS, createApiClient, Order, User } from '../../packages/shared/api';
import { AuthModal } from '../../packages/shared/AuthModal';

const DEFAULT_API =
  Platform.OS === 'android' ? 'http://10.0.2.2:8080' : 'http://localhost:8080';
const api = createApiClient(DEFAULT_API);

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [rider, setRider] = useState<any>(null);
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [availableOrders, setAvailableOrders] = useState<Order[]>([]);
  const [otpMap, setOtpMap] = useState<Record<number, string>>({});
  const [authOpen, setAuthOpen] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const login = await api.demoLogin('rider');
        api.setToken(login.token);
        await refresh();
      } catch (e: any) {
        Alert.alert('Connection Error', e.message);
      }
    })();
  }, []);

  async function refresh() {
    const [meRes, ordRes] = await Promise.all([api.me(), api.getOrders()]);
    setUser(meRes.user);
    setRider(meRes.rider);
    setMyOrders(ordRes.orders || []);
    setAvailableOrders(ordRes.available_orders || []);
  }

  async function toggleDuty() {
    if (!rider) return;
    await api.toggleRiderDuty(rider.id, !rider.is_online);
    await refresh();
  }

  async function claim(orderId: number) {
    try {
      await api.claimOrder(orderId);
      await refresh();
    } catch (e: any) {
      Alert.alert('Claim Failed', e.message);
    }
  }

  async function markPickedUp(orderId: number) {
    await api.updateOrderStatus(orderId, 'picked_up');
    await refresh();
  }

  async function markDelivered(orderId: number) {
    const otp = (otpMap[orderId] || '').trim();
    if (!otp) {
      Alert.alert('OTP Required', 'Ask the customer for their 4-digit delivery OTP.');
      return;
    }
    try {
      await api.updateOrderStatus(orderId, 'delivered', otp);
      Alert.alert('Delivered!', 'Earnings credited to your rider wallet.');
      await refresh();
    } catch (e: any) {
      Alert.alert('OTP Error', e.message);
    }
  }

  const activeTrips = myOrders.filter((o) => !['delivered', 'cancelled'].includes(o.status));

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Image source={require('./assets/logo.png')} style={{ width: 42, height: 34, resizeMode: 'contain', backgroundColor: '#fff', borderRadius: 8 }} />
          <View>
            <Text style={styles.title}>KadalCart Rider</Text>
            <Text style={styles.sub}>
              {user?.name} · {rider?.vehicle_number}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <TouchableOpacity
            style={[styles.dutyBtn, { backgroundColor: '#334155' }]}
            onPress={() => setAuthOpen(true)}
          >
            <Text style={styles.dutyText}>👤 Account</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.dutyBtn, rider?.is_online ? styles.online : styles.offline]}
            onPress={toggleDuty}
          >
            <Text style={styles.dutyText}>{rider?.is_online ? 'ON DUTY' : 'OFFLINE'}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <AuthModal
        visible={authOpen}
        defaultRole="rider"
        api={api}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={refresh}
      />

      <ScrollView style={styles.body}>
        <View style={styles.kpiRow}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>TODAY</Text>
            <Text style={styles.kpiVal}>₹{rider?.earnings_today || 0}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>TOTAL EARNED</Text>
            <Text style={styles.kpiVal}>₹{rider?.earnings_total || 0}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>TRIPS</Text>
            <Text style={styles.kpiVal}>{rider?.total_deliveries || 0}</Text>
          </View>
        </View>

        {activeTrips.map((o) => (
          <View key={o.id} style={[styles.card, { borderColor: COLORS.aqua, borderWidth: 1.5 }]}>
            <Text style={styles.cardTitle}>
              ACTIVE: {o.order_code} · {o.store?.name}
            </Text>
            <Text style={styles.muted}>Pickup: {o.store?.address}</Text>
            <Text style={styles.muted}>Drop: {o.delivery_address}</Text>
            <Text style={styles.payout}>Your Payout: ₹{o.rider_payout}</Text>

            {o.status !== 'picked_up' ? (
              <TouchableOpacity style={styles.primaryBtn} onPress={() => markPickedUp(o.id)}>
                <Text style={styles.btnText}>📦 Confirm Picked Up</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <TextInput
                  style={styles.otpInput}
                  placeholder="4-digit OTP"
                  placeholderTextColor="#94A3B8"
                  keyboardType="number-pad"
                  maxLength={4}
                  value={otpMap[o.id] || ''}
                  onChangeText={(v) => setOtpMap((p) => ({ ...p, [o.id]: v }))}
                />
                <TouchableOpacity style={styles.greenBtn} onPress={() => markDelivered(o.id)}>
                  <Text style={styles.btnText}>✅ Deliver</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ))}

        <Text style={styles.section}>Available Nearby Orders ({availableOrders.length})</Text>
        {availableOrders.map((o) => (
          <View key={o.id} style={styles.card}>
            <Text style={styles.cardTitle}>
              {o.order_code} · {o.store?.name}
            </Text>
            <Text style={styles.muted}>
              {o.store?.area} → {o.delivery_address}
            </Text>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
              <Text style={styles.payout}>Earn ₹{o.rider_payout}</Text>
              <TouchableOpacity style={styles.greenBtn} onPress={() => claim(o.id)}>
                <Text style={styles.btnText}>Accept →</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        <TouchableOpacity style={styles.refreshBtn} onPress={refresh}>
          <Text style={styles.btnText}>🔄 Refresh Radar</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0F172A' },
  header: {
    padding: 16,
    borderBottomWidth: 1,
    borderColor: '#1E293B',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { color: '#fff', fontSize: 20, fontWeight: '900' },
  sub: { color: '#94A3B8', fontSize: 12 },
  dutyBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  online: { backgroundColor: COLORS.green },
  offline: { backgroundColor: COLORS.danger },
  dutyText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  body: { flex: 1, padding: 14 },
  kpiRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  kpiCard: { flex: 1, backgroundColor: '#1E293B', padding: 12, borderRadius: 12 },
  kpiLabel: { color: '#94A3B8', fontSize: 10, fontWeight: '700' },
  kpiVal: { color: '#34D399', fontSize: 18, fontWeight: '900', marginTop: 4 },
  section: { color: '#fff', fontSize: 16, fontWeight: '800', marginVertical: 10 },
  card: { backgroundColor: '#1E293B', borderRadius: 14, padding: 14, marginBottom: 10 },
  cardTitle: { color: '#fff', fontSize: 15, fontWeight: '800' },
  muted: { color: '#CBD5E1', fontSize: 12, marginTop: 3 },
  payout: { color: '#34D399', fontWeight: '800', marginTop: 6 },
  primaryBtn: { backgroundColor: COLORS.navy, padding: 12, borderRadius: 10, alignItems: 'center', marginTop: 10 },
  greenBtn: { backgroundColor: COLORS.green, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  refreshBtn: { backgroundColor: '#334155', padding: 12, borderRadius: 10, alignItems: 'center', marginTop: 8, marginBottom: 24 },
  btnText: { color: '#fff', fontWeight: '800' },
  otpInput: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#475569',
    color: '#fff',
    borderRadius: 10,
    paddingHorizontal: 12,
  },
});
