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
import {
  COLORS,
  createApiClient,
  LAKSHADWEEP_ISLANDS,
  MenuItem,
  Order,
  Store,
  StoreType,
  User,
} from '../../packages/shared/api';
import { AuthModal } from '../../packages/shared/AuthModal';

const DEFAULT_API =
  Platform.OS === 'android' ? 'http://10.0.2.2:8080' : 'http://localhost:8080';
const api = createApiClient(DEFAULT_API);

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [island, setIsland] = useState<string>('All');
  const [mode, setMode] = useState<StoreType>('food');
  const [tab, setTab] = useState<'explore' | 'store' | 'orders'>('explore');
  const [search, setSearch] = useState('');
  const [stores, setStores] = useState<Store[]>([]);
  const [activeStore, setActiveStore] = useState<Store | null>(null);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [cart, setCart] = useState<Record<number, { item: MenuItem; qty: number }>>({});
  const [cartStoreId, setCartStoreId] = useState<number | null>(null);
  const [promoCode, setPromoCode] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [authOpen, setAuthOpen] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const login = await api.demoLogin('customer');
        api.setToken(login.token);
        setUser(login.user);
        await refreshStores('food', '', 'All');
        await refreshOrders();
      } catch (e: any) {
        Alert.alert('Connection Error', e.message);
      }
    })();
  }, []);

  async function refreshStores(nextMode = mode, q = search, nextIsland = island) {
    const res = await api.getStores(nextMode, q, nextIsland);
    setStores(res.stores);
  }

  async function refreshOrders() {
    const res = await api.getOrders();
    setOrders(res.orders);
  }

  async function openStore(store: Store) {
    const detail = await api.getStoreDetail(store.id);
    setActiveStore(detail.store);
    setItems(detail.items);
    setTab('store');
  }

  function addItem(item: MenuItem) {
    if (cartStoreId && cartStoreId !== item.store_id) {
      setCart({ [item.id]: { item, qty: 1 } });
      setCartStoreId(item.store_id);
      return;
    }
    setCartStoreId(item.store_id);
    setCart((prev) => ({
      ...prev,
      [item.id]: { item, qty: (prev[item.id]?.qty || 0) + 1 },
    }));
  }

  function removeItem(itemId: number) {
    setCart((prev) => {
      const next = { ...prev };
      if (!next[itemId]) return prev;
      if (next[itemId].qty <= 1) delete next[itemId];
      else next[itemId] = { ...next[itemId], qty: next[itemId].qty - 1 };
      if (Object.keys(next).length === 0) setCartStoreId(null);
      return next;
    });
  }

  async function placeOrder() {
    if (!cartStoreId || !user) return;
    const lineItems = Object.values(cart).map((c) => ({
      menu_item_id: c.item.id,
      quantity: c.qty,
    }));
    try {
      const res = await api.placeOrder({
        store_id: cartStoreId,
        items: lineItems,
        delivery_address: user.address || 'Main Jetty Road, Kavaratti',
        island: activeStore?.island || (island === 'All' ? 'Kavaratti' : island),
        payment_method: 'UPI',
        promo_code: promoCode,
      });
      setCart({});
      setCartStoreId(null);
      setPromoCode('');
      Alert.alert(
        'Order Confirmed!',
        `${res.order.order_code} placed. Delivery OTP: ${res.order.delivery_otp}`
      );
      await refreshOrders();
      setTab('orders');
    } catch (e: any) {
      Alert.alert('Checkout Error', e.message);
    }
  }

  const cartList = Object.values(cart);
  const cartTotal = cartList.reduce((acc, c) => acc + c.item.price * c.qty, 0);
  const cartCount = cartList.reduce((acc, c) => acc + c.qty, 0);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Image source={require('./assets/logo.png')} style={{ width: 42, height: 34, resizeMode: 'contain' }} />
          <View>
            <Text style={styles.brand}>KadalCart</Text>
            <Text style={styles.sub}>{user?.address || 'Lakshadweep Islands'}</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <TouchableOpacity style={styles.ordersPill} onPress={() => setAuthOpen(true)}>
            <Text style={styles.ordersPillText}>👤 Account</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.ordersPill}
            onPress={() => {
              refreshOrders();
              setTab(tab === 'orders' ? 'explore' : 'orders');
            }}
          >
            <Text style={styles.ordersPillText}>
              {tab === 'orders' ? 'Explore' : `Orders (${orders.length})`}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <AuthModal
        visible={authOpen}
        defaultRole="customer"
        api={api}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={async () => {
          const me = await api.me();
          setUser(me.user);
          await Promise.all([refreshStores(), refreshOrders()]);
        }}
      />

      {tab === 'explore' && (
        <ScrollView style={styles.body}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
            {LAKSHADWEEP_ISLANDS.map((isl) => (
              <TouchableOpacity
                key={isl}
                style={[styles.islandChip, island === isl && styles.islandChipActive]}
                onPress={() => {
                  setIsland(isl);
                  refreshStores(mode, search, isl);
                }}
              >
                <Text style={[styles.islandText, island === isl && styles.islandTextActive]}>
                  🏝️ {isl === 'All' ? 'All Islands' : isl}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View style={styles.modeRow}>
            <TouchableOpacity
              style={[styles.modeBtn, mode === 'food' && styles.modeFoodActive]}
              onPress={() => {
                setMode('food');
                refreshStores('food', search, island);
              }}
            >
              <Text style={[styles.modeText, mode === 'food' && styles.modeTextActive]}>
                🍔 Island Food
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeBtn, mode === 'grocery' && styles.modeGroceryActive]}
              onPress={() => {
                setMode('grocery');
                refreshStores('grocery', search, island);
              }}
            >
              <Text style={[styles.modeText, mode === 'grocery' && styles.modeTextActive]}>
                🛒 KadalMart Grocery
              </Text>
            </TouchableOpacity>
          </View>

          <TextInput
            style={styles.searchInput}
            placeholder={
              mode === 'food'
                ? 'Search hotels, tuna biryani, dosa...'
                : 'Search coconut, milk, water, rice...'
            }
            value={search}
            onChangeText={(txt) => {
              setSearch(txt);
              refreshStores(mode, txt, island);
            }}
          />

          {stores.map((s) => (
            <TouchableOpacity key={s.id} style={styles.card} onPress={() => openStore(s)}>
              <View style={styles.cardRow}>
                <Text style={styles.emoji}>{s.image_emoji}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.storeTitle}>{s.name}</Text>
                  <Text style={styles.muted}>
                    ⭐ {s.rating} · {s.prep_time_mins} mins · 🏝️ {s.island} ({s.area})
                  </Text>
                  <Text style={styles.muted}>{s.cuisine_or_category}</Text>
                  {!!s.offer_tag && <Text style={styles.offerTag}>{s.offer_tag}</Text>}
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {tab === 'store' && activeStore && (
        <ScrollView style={styles.body}>
          <TouchableOpacity onPress={() => setTab('explore')} style={{ marginBottom: 10 }}>
            <Text style={{ color: COLORS.navy, fontWeight: '700' }}>← Back to Island Stores</Text>
          </TouchableOpacity>
          <View style={styles.card}>
            <Text style={styles.storeTitle}>
              {activeStore.image_emoji} {activeStore.name}
            </Text>
            <Text style={styles.muted}>
              ⭐ {activeStore.rating} · {activeStore.prep_time_mins} mins · 🏝️ {activeStore.island}
            </Text>
          </View>

          {items.map((it) => {
            const qty = cart[it.id]?.qty || 0;
            return (
              <View key={it.id} style={styles.itemRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>
                    {it.is_veg ? '🟢' : '🔺'} {it.image_emoji} {it.name}
                  </Text>
                  <Text style={styles.itemPrice}>
                    ₹{it.price} · {it.unit}
                  </Text>
                  <Text style={styles.muted}>{it.description}</Text>
                </View>
                {qty === 0 ? (
                  <TouchableOpacity style={styles.addBtn} onPress={() => addItem(it)}>
                    <Text style={styles.addBtnText}>+ ADD</Text>
                  </TouchableOpacity>
                ) : (
                  <View style={styles.qtyBox}>
                    <TouchableOpacity onPress={() => removeItem(it.id)}>
                      <Text style={styles.qtyBtn}>−</Text>
                    </TouchableOpacity>
                    <Text style={styles.qtyNum}>{qty}</Text>
                    <TouchableOpacity onPress={() => addItem(it)}>
                      <Text style={styles.qtyBtn}>+</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
      )}

      {tab === 'orders' && (
        <ScrollView style={styles.body}>
          <Text style={styles.sectionHeading}>My KadalCart Orders</Text>
          {orders.map((o) => (
            <View key={o.id} style={styles.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={styles.storeTitle}>
                  {o.order_code} · {o.store?.name}
                </Text>
                <Text style={styles.statusBadge}>{o.status.replace(/_/g, ' ').toUpperCase()}</Text>
              </View>
              <Text style={styles.muted}>
                {o.items.map((i) => `${i.quantity}x ${i.item_name}`).join(', ')}
              </Text>
              <Text style={{ fontWeight: '800', marginTop: 6 }}>Total: ₹{o.total_amount}</Text>
              {o.status !== 'delivered' && o.status !== 'cancelled' && (
                <Text style={styles.otpBox}>Delivery OTP: {o.delivery_otp}</Text>
              )}
              {o.rider && (
                <Text style={styles.muted}>
                  Rider: {o.rider.name} ({o.rider.vehicle_number})
                </Text>
              )}
            </View>
          ))}
        </ScrollView>
      )}

      {cartCount > 0 && (
        <View style={styles.cartBar}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#fff', fontWeight: '800' }}>
              {cartCount} items · ₹{cartTotal}
            </Text>
            <TextInput
              style={styles.promoMini}
              placeholder="Promo (KADAL50)"
              placeholderTextColor="#cbd5e1"
              value={promoCode}
              onChangeText={setPromoCode}
            />
          </View>
          <TouchableOpacity style={styles.payBtn} onPress={placeOrder}>
            <Text style={{ color: COLORS.navy, fontWeight: '900' }}>Place Order →</Text>
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    padding: 16,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  brand: { fontSize: 22, fontWeight: '900', color: COLORS.navy },
  sub: { fontSize: 12, color: COLORS.muted, maxWidth: 185 },
  ordersPill: { backgroundColor: COLORS.dark, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  ordersPillText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  body: { flex: 1, padding: 14 },
  islandChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 8,
  },
  islandChipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  islandText: { fontSize: 12, fontWeight: '700', color: COLORS.dark },
  islandTextActive: { color: '#fff' },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  modeBtn: {
    flex: 1,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
  },
  modeFoodActive: { backgroundColor: COLORS.navy },
  modeGroceryActive: { backgroundColor: COLORS.aqua },
  modeText: { fontWeight: '700', color: COLORS.dark },
  modeTextActive: { color: '#fff' },
  searchInput: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  emoji: { fontSize: 40 },
  storeTitle: { fontSize: 16, fontWeight: '800', color: COLORS.dark },
  muted: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  offerTag: { marginTop: 4, color: COLORS.aqua, fontWeight: '800', fontSize: 12 },
  itemRow: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  itemTitle: { fontSize: 15, fontWeight: '700', color: COLORS.dark },
  itemPrice: { fontSize: 14, fontWeight: '800', marginTop: 3 },
  addBtn: {
    borderWidth: 1.5,
    borderColor: COLORS.green,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  addBtnText: { color: COLORS.green, fontWeight: '800' },
  qtyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.green,
    borderRadius: 10,
  },
  qtyBtn: { paddingHorizontal: 10, paddingVertical: 6, color: COLORS.green, fontWeight: '900', fontSize: 16 },
  qtyNum: { fontWeight: '800', color: COLORS.green },
  sectionHeading: { fontSize: 18, fontWeight: '800', marginBottom: 12 },
  statusBadge: { color: COLORS.aqua, fontWeight: '800', fontSize: 11 },
  otpBox: {
    marginTop: 8,
    backgroundColor: '#FEF3C7',
    color: '#92400E',
    fontWeight: '900',
    padding: 8,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  cartBar: {
    backgroundColor: COLORS.navy,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  promoMini: {
    marginTop: 4,
    backgroundColor: 'rgba(255,255,255,0.15)',
    color: '#fff',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 12,
  },
  payBtn: { backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 },
});
