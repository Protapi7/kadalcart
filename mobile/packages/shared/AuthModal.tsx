import React, { useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { COLORS, LAKSHADWEEP_ISLANDS, StoreType, UserRole } from './api';

interface AuthModalProps {
  visible: boolean;
  defaultRole: UserRole;
  api: any;
  onClose: () => void;
  onAuthenticated: () => Promise<void>;
}

export function AuthModal({
  visible,
  defaultRole,
  api,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [island, setIsland] = useState('Kavaratti');
  const [address, setAddress] = useState('');
  const [storeName, setStoreName] = useState('');
  const [storeType, setStoreType] = useState<StoreType>('food');
  const [vehicleNumber, setVehicleNumber] = useState('');

  async function submit() {
    try {
      if (mode === 'signin') {
        const res = await api.login(email.trim(), password);
        api.setToken(res.token);
      } else {
        const res = await api.register({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim() || '+91-9447000000',
          password: password || 'demo123',
          role: defaultRole,
          island,
          address: address.trim() || `${island} Island`,
          store_name: defaultRole === 'partner' ? storeName.trim() : undefined,
          store_type: defaultRole === 'partner' ? storeType : undefined,
          vehicle_number: defaultRole === 'rider' ? vehicleNumber.trim() : undefined,
        });
        api.setToken(res.token);
      }
      await onAuthenticated();
      onClose();
    } catch (e: any) {
      Alert.alert('Authentication Error', e.message);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.backdrop}>
        <ScrollView contentContainerStyle={styles.panel}>
          <View style={styles.topRow}>
            <Text style={styles.heading}>
              {mode === 'signin' ? 'Sign In to KadalCart' : 'Create KadalCart Account'}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.close}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.tabs}>
            <TouchableOpacity
              style={[styles.tab, mode === 'signin' && styles.tabActive]}
              onPress={() => setMode('signin')}
            >
              <Text style={[styles.tabText, mode === 'signin' && styles.tabTextActive]}>
                Sign In
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, mode === 'signup' && styles.tabActive]}
              onPress={() => setMode('signup')}
            >
              <Text style={[styles.tabText, mode === 'signup' && styles.tabTextActive]}>
                New User Sign Up
              </Text>
            </TouchableOpacity>
          </View>

          {mode === 'signup' && (
            <>
              <TextInput
                style={styles.input}
                placeholder="Full Name"
                value={name}
                onChangeText={setName}
              />
              <TextInput
                style={styles.input}
                placeholder="Phone (+91-9447...)"
                value={phone}
                onChangeText={setPhone}
              />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                {LAKSHADWEEP_ISLANDS.filter((i) => i !== 'All').map((isl) => (
                  <TouchableOpacity
                    key={isl}
                    style={[styles.chip, island === isl && styles.chipActive]}
                    onPress={() => setIsland(isl)}
                  >
                    <Text style={{ color: island === isl ? '#fff' : COLORS.dark, fontSize: 12, fontWeight: '700' }}>
                      🏝️ {isl}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TextInput
                style={styles.input}
                placeholder="Address / Jetty Landmark"
                value={address}
                onChangeText={setAddress}
              />
              {defaultRole === 'partner' && (
                <>
                  <TextInput
                    style={styles.input}
                    placeholder="Hotel / Store Name"
                    value={storeName}
                    onChangeText={setStoreName}
                  />
                  <View style={styles.tabs}>
                    <TouchableOpacity
                      style={[styles.tab, storeType === 'food' && styles.tabActive]}
                      onPress={() => setStoreType('food')}
                    >
                      <Text style={[styles.tabText, storeType === 'food' && styles.tabTextActive]}>
                        🍽️ Food Hotel
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.tab, storeType === 'grocery' && styles.tabActive]}
                      onPress={() => setStoreType('grocery')}
                    >
                      <Text style={[styles.tabText, storeType === 'grocery' && styles.tabTextActive]}>
                        🛒 Grocery Store
                      </Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
              {defaultRole === 'rider' && (
                <TextInput
                  style={styles.input}
                  placeholder="Vehicle Plate (e.g. LD-01-EV-4501)"
                  value={vehicleNumber}
                  onChangeText={setVehicleNumber}
                />
              )}
            </>
          )}

          <TextInput
            style={styles.input}
            placeholder="Email address"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
          <TextInput
            style={styles.input}
            placeholder="Password"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />

          <TouchableOpacity style={styles.submitBtn} onPress={submit}>
            <Text style={styles.submitText}>
              {mode === 'signin' ? 'Sign In →' : 'Create Account & Sign In →'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    padding: 16,
  },
  panel: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 18,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  heading: { fontSize: 17, fontWeight: '800', color: COLORS.dark },
  close: { fontSize: 18, fontWeight: '800', color: COLORS.muted, padding: 4 },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tab: { flex: 1, padding: 9, borderRadius: 10, backgroundColor: '#E2E8F0', alignItems: 'center' },
  tabActive: { backgroundColor: COLORS.navy },
  tabText: { fontWeight: '700', color: COLORS.dark, fontSize: 12 },
  tabTextActive: { color: '#fff' },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, marginRight: 6 },
  chipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    color: COLORS.dark,
  },
  submitBtn: { backgroundColor: COLORS.green, padding: 13, borderRadius: 10, alignItems: 'center', marginTop: 4 },
  submitText: { color: '#fff', fontWeight: '800', fontSize: 14 },
});
