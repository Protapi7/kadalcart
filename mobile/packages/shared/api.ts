/**
 * Shared TypeScript models, Lakshadweep Islands list, theme tokens, and REST API client
 * for KadalCart Android & iOS React Native (Expo) apps.
 */

export type UserRole = 'customer' | 'partner' | 'rider' | 'admin';
export type StoreType = 'food' | 'grocery';
export type OrderStatus =
  | 'placed'
  | 'confirmed'
  | 'preparing'
  | 'ready_for_pickup'
  | 'rider_assigned'
  | 'picked_up'
  | 'delivered'
  | 'cancelled';

export const LAKSHADWEEP_ISLANDS = [
  'All',
  'Kavaratti',
  'Agatti',
  'Minicoy',
  'Amini',
  'Kadmat',
  'Andrott',
  'Kalpeni',
  'Kiltan',
  'Chetlat',
  'Bitra',
] as const;

export interface User {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  avatar: string;
  address: string;
  island?: string;
}

export interface Store {
  id: number;
  owner_id: number;
  name: string;
  store_type: StoreType;
  cuisine_or_category: string;
  description: string;
  address: string;
  area: string;
  island: string;
  rating: number;
  rating_count: number;
  prep_time_mins: number;
  cost_for_two: number;
  is_pure_veg: number;
  is_open: number;
  offer_tag: string;
  banner_color: string;
  image_emoji: string;
}

export interface MenuItem {
  id: number;
  store_id: number;
  name: string;
  category: string;
  description: string;
  price: number;
  original_price?: number | null;
  unit: string;
  is_veg: number;
  is_bestseller: number;
  in_stock: number;
  stock_qty: number;
  image_emoji: string;
}

export interface OrderItem {
  id: number;
  menu_item_id: number;
  item_name: string;
  unit_price: number;
  quantity: number;
  is_veg: number;
}

export interface Order {
  id: number;
  order_code: string;
  order_type: StoreType;
  status: OrderStatus;
  delivery_address: string;
  island: string;
  payment_method: string;
  subtotal: number;
  discount: number;
  delivery_fee: number;
  platform_fee: number;
  tax_amount: number;
  tip_amount: number;
  total_amount: number;
  store_payout: number;
  rider_payout: number;
  delivery_otp: string;
  created_at: string;
  store?: Store;
  customer?: User;
  rider?: {
    id: number;
    name: string;
    phone: string;
    vehicle_type: string;
    vehicle_number: string;
  } | null;
  items: OrderItem[];
}

export const COLORS = {
  navy: '#0B3B66',
  aqua: '#00A8B5',
  coral: '#FF6B35',
  green: '#0C831F',
  dark: '#0F172A',
  bg: '#F8FAFC',
  card: '#FFFFFF',
  border: '#E2E8F0',
  muted: '#64748B',
  danger: '#DC2626',
};

export function createApiClient(baseUrl: string) {
  let token = '';

  async function req<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data as T;
  }

  return {
    setToken(t: string) {
      token = t;
    },
    demoLogin: (role: UserRole) =>
      req<{ token: string; user: User }>('/api/auth/demo-login', 'POST', { role }),
    login: (email: string, password: string) =>
      req<{ token: string; user: User }>('/api/auth/login', 'POST', { email, password }),
    register: (payload: {
      name: string;
      email: string;
      phone: string;
      password: string;
      role: UserRole;
      island?: string;
      address?: string;
      store_name?: string;
      store_type?: StoreType;
      vehicle_type?: string;
      vehicle_number?: string;
    }) => req<{ token: string; user: User }>('/api/auth/register', 'POST', payload),
    me: () => req<{ user: User; rider?: any; stores?: Store[] }>('/api/auth/me'),
    getStores: (type?: StoreType, search?: string, island?: string) => {
      const q = new URLSearchParams();
      if (type) q.set('type', type);
      if (search) q.set('search', search);
      if (island && island !== 'All') q.set('island', island);
      return req<{ stores: Store[] }>(`/api/stores?${q.toString()}`);
    },
    getStoreDetail: (id: number) => req<{ store: Store; items: MenuItem[] }>(`/api/stores/${id}`),
    updateStore: (id: number, patch: Partial<Store>) =>
      req<{ store: Store }>(`/api/stores/${id}`, 'PATCH', patch),
    updateMenuItem: (id: number, patch: Partial<MenuItem>) =>
      req<{ item: MenuItem }>(`/api/items/${id}`, 'PATCH', patch),
    createMenuItem: (storeId: number, payload: Partial<MenuItem>) =>
      req<{ item: MenuItem }>(`/api/stores/${storeId}/items`, 'POST', payload),
    getOrders: () =>
      req<{ orders: Order[]; available_orders?: Order[] }>('/api/orders'),
    placeOrder: (payload: {
      store_id: number;
      items: Array<{ menu_item_id: number; quantity: number }>;
      delivery_address: string;
      island?: string;
      payment_method: string;
      promo_code?: string;
      tip_amount?: number;
    }) => req<{ order: Order }>('/api/orders', 'POST', payload),
    updateOrderStatus: (orderId: number, status: OrderStatus, otp?: string) =>
      req<{ order: Order }>(`/api/orders/${orderId}/status`, 'POST', { status, otp }),
    claimOrder: (orderId: number) =>
      req<{ order: Order }>(`/api/orders/${orderId}/claim`, 'POST'),
    toggleRiderDuty: (riderId: number, is_online: boolean) =>
      req(`/api/riders/${riderId}`, 'PATCH', { is_online }),
  };
}
