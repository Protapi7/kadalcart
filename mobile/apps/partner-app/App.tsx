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
import { COLORS, createApiClient, MenuItem, Order, Store, User } from '../../packages/shared/api';
import { AuthModal } from '../../packages/shared/AuthModal';

const DEFAULT_API =
  Platform.OS === 'android' ? 'http://10.0.2.2:8080' : 'http://localhost:8080';
const api = createApiClient(DEFAULT_API);

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [selectedStore, setSelectedStore] = useState<Store | null>(null);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tab, setTab] = useState<'orders' | 'menu'>('orders');
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [authOpen, setAuthOpen] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const login = await api.demoLogin('partner');
        api.setToken(login.token);
        await refresh();
      } catch (e: any) {
        Alert.alert('Connection Error', e.message);
      }
    })();
  }, []);

  async function refresh(storeId?: number) {
    const [meRes, ordRes] = await Promise.all([api.me(), api.getOrders()]);
    setUser(meRes.user);
    const partnerStores: Store[] = meRes.stores || [];
    setStores(partnerStores);
    setOrders(ordRes.orders || []);
    const active = partnerStores.find((s) => s.id === (storeId || selectedStore?.id)) || partnerStores[0];
    if (active) {
      setSelectedStore(active);
      const detail = await api.getStoreDetail(active.id);
      setItems(detail.items);
    }
  }

  async function toggleOpen() {
    if (!selectedStore) return;
    await api.updateStore(selectedStore.id, { is_open: selectedStore.is_open ? 0 : 1 });
    await refresh(selectedStore.id);
  }

  async function updateOrder(orderId: number, status: Order['status']) {
    await api.updateOrderStatus(orderId, status);
    await refresh();
  }

  async function toggleStock(item: MenuItem) {
    await api.updateMenuItem(item.id, {
      in_stock: item.in_stock ? 0 : 1,
      stock_qty: item.in_stock ? 0 : 50,
    });
    await refresh();
  }

  async function addItem() {
    if (!selectedStore || !newName.trim() || !Number(newPrice)) return;
    await api.createMenuItem(selectedStore.id, {
      name: newName.trim(),
      price: Number(newPrice),
      category: 'Chef Specials',
      is_veg: 1,
      stock_qty: 50,
    });
    setNewName('');
    setNewPrice('');
    await refresh(selectedStore.id);
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Image source={require('./assets/logo.png')} style={{ width: 42, height: 34, resizeMode: 'contain', backgroundColor: '#fff', borderRadius: 8 }} />
          <View>
            <Text style={styles.title}>KadalCart Partner</Text>
            <Text style={styles.sub}>
              {user?.name} · {selectedStore?.name}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <TouchableOpacity
            style={[styles.openBtn, { backgroundColor: '#334155' }]}
            onPress={() => setAuthOpen(true)}
          >
            <Text style={styles.btnText}>👤 Account</Text>
          </TouchableOpacity>
          {selectedStore && (
            <TouchableOpacity
              style={[styles.openBtn, selectedStore.is_open ? styles.open : styles.closed]}
              onPress={toggleOpen}
            >
              <Text style={styles.btnText}>{selectedStore.is_open ? 'OPEN' : 'CLOSED'}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <AuthModal
        visible={authOpen}
        defaultRole="partner"
        api={api}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={() => refresh()}
      />

      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'orders' && styles.tabActive]}
          onPress={() => setTab('orders')}
        >
          <Text style={[styles.tabText, tab === 'orders' && styles.tabTextActive]}>
            Orders ({orders.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'menu' && styles.tabActive]}
          onPress={() => setTab('menu')}
        >
          <Text style={[styles.tabText, tab === 'menu' && styles.tabTextActive]}>
            Menu & Stock ({items.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.body}>
        {tab === 'orders' &&
          orders.map((o) => (
            <View key={o.id} style={styles.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={styles.cardTitle}>
                  {o.order_code} · {o.customer?.name}
                </Text>
                <Text style={styles.status}>{o.status.replace(/_/g, ' ').toUpperCase()}</Text>
              </View>
              <Text style={styles.muted}>
                {o.items.map((i) => `${i.quantity}x ${i.item_name}`).join(', ')}
              </Text>
              <Text style={styles.payout}>Net Store Payout: ₹{o.store_payout}</Text>

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                {o.status === 'placed' && (
                  <>
                    <TouchableOpacity
                      style={styles.greenBtn}
                      onPress={() => updateOrder(o.id, 'confirmed')}
                    >
                      <Text style={styles.btnText}>✓ Accept</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.dangerBtn}
                      onPress={() => updateOrder(o.id, 'cancelled')}
                    >
                      <Text style={styles.btnText}>Reject</Text>
                    </TouchableOpacity>
                  </>
                )}
                {o.status === 'confirmed' && (
                  <TouchableOpacity
                    style={styles.primaryBtn}
                    onPress={() => updateOrder(o.id, 'preparing')}
                  >
                    <Text style={styles.btnText}>🔥 Start Preparing</Text>
                  </TouchableOpacity>
                )}
                {o.status === 'preparing' && (
                  <TouchableOpacity
                    style={styles.darkBtn}
                    onPress={() => updateOrder(o.id, 'ready_for_pickup')}
                  >
                    <Text style={styles.btnText}>📦 Ready for Pickup</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))}

        {tab === 'menu' && (
          <View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>+ Quick Add Dish / Grocery Item</Text>
              <TextInput
                style={styles.input}
                placeholder="Item name"
                value={newName}
                onChangeText={setNewName}
              />
              <TextInput
                style={styles.input}
                placeholder="Price (₹)"
                keyboardType="numeric"
                value={newPrice}
                onChangeText={setNewPrice}
              />
              <TouchableOpacity style={styles.primaryBtn} onPress={addItem}>
                <Text style={styles.btnText}>Add to Menu</Text>
              </TouchableOpacity>
            </View>

            {items.map((it) => (
              <View key={it.id} style={styles.itemRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>
                    {it.image_emoji} {it.name}
                  </Text>
                  <Text style={styles.muted}>
                    ₹{it.price} · Stock: {it.stock_qty}
                  </Text>
                </View>
                <TouchableOpacity
                  style={it.in_stock ? styles.greenBtn : styles.dangerBtn}
                  onPress={() => toggleStock(it)}
                >
                  <Text style={styles.btnText}>{it.in_stock ? 'In Stock' : 'Out'}</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    backgroundColor: COLORS.dark,
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { color: '#fff', fontSize: 20, fontWeight: '900' },
  sub: { color: '#94A3B8', fontSize: 12 },
  openBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  open: { backgroundColor: COLORS.green },
  closed: { backgroundColor: COLORS.danger },
  tabRow: { flexDirection: 'row', padding: 12, gap: 8 },
  tabBtn: { flex: 1, padding: 10, borderRadius: 10, backgroundColor: '#E2E8F0', alignItems: 'center' },
  tabActive: { backgroundColor: COLORS.navy },
  tabText: { fontWeight: '700', color: COLORS.dark },
  tabTextActive: { color: '#fff' },
  body: { flex: 1, paddingHorizontal: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  itemRow: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: COLORS.dark },
  muted: { fontSize: 12, color: COLORS.muted, marginTop: 3 },
  status: { fontSize: 11, fontWeight: '800', color: COLORS.aqua },
  payout: { fontSize: 13, fontWeight: '800', color: COLORS.green, marginTop: 6 },
  greenBtn: { backgroundColor: COLORS.green, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  dangerBtn: { backgroundColor: COLORS.danger, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  primaryBtn: { backgroundColor: COLORS.navy, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  darkBtn: { backgroundColor: COLORS.dark, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  btnText: { color: '#fff', fontWeight: '800' },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
    marginBottom: 4,
  },
});
