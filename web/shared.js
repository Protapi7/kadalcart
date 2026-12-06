/**
 * Shared API, Auth, SSE/BroadcastChannel, and Static-Host Live Engine
 * for KadalCart Web Apps.
 * - Automatically talks to the Python REST API + SSE when hosted on localhost/backend.
 * - Seamlessly runs an in-browser localStorage + BroadcastChannel engine when hosted
 *   on static hosts like GitHub Pages (https://<user>.github.io/kadalcart/).
 */
window.ZestAPI = (() => {
  const API_BASE = window.location.origin;
  const IS_STATIC_HOST =
    window.location.hostname.endsWith('github.io') ||
    window.location.protocol === 'file:';

  let useLocalEngine = IS_STATIC_HOST;
  const BC = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('kadalcart_events') : null;
  const DB_KEY = 'kadalcart_browser_db_v1';

  function tokenKey(roleScope) {
    return `kadalcart_token_${roleScope || 'default'}`;
  }

  function getToken(roleScope) {
    return localStorage.getItem(tokenKey(roleScope)) || '';
  }

  function setToken(roleScope, token) {
    if (token) localStorage.setItem(tokenKey(roleScope), token);
    else localStorage.removeItem(tokenKey(roleScope));
  }

  // ---------------- IN-BROWSER ENGINE FOR GITHUB PAGES ----------------
  function nowIso() {
    return new Date().toISOString().slice(0, 19);
  }

  function loadBrowserDB() {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (_) {}
    }
    const ts = nowIso();
    const seeded = {
      users: [
        { id: 1, name: 'Super Admin', email: 'admin@kadalcart.app', phone: '+91-9000000001', role: 'admin', avatar: '👑', address: 'KadalCart HQ, Coastal Road', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 2, name: 'Aarav Sharma', email: 'customer@kadalcart.app', phone: '+91-9876543210', role: 'customer', avatar: '🧑', address: 'Flat 402, Skyview Residency, Indiranagar', wallet_balance: 850, is_active: 1, created_at: ts },
        { id: 3, name: 'Priya Nair', email: 'priya@kadalcart.app', phone: '+91-9876501234', role: 'customer', avatar: '👩', address: '12B, Palm Grove Apartments, Koramangala', wallet_balance: 420, is_active: 1, created_at: ts },
        { id: 4, name: 'Chef Vikram (Spice Route)', email: 'hotel1@kadalcart.app', phone: '+91-9811111111', role: 'partner', avatar: '👨‍🍳', address: '100 Feet Road, Indiranagar', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 5, name: 'Marco Rossi (Napoli Crust)', email: 'hotel2@kadalcart.app', phone: '+91-9822222222', role: 'partner', avatar: '🍕', address: 'Church Street, Central', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 6, name: 'Meera Iyer (Udupi Sagar)', email: 'hotel3@kadalcart.app', phone: '+91-9833333333', role: 'partner', avatar: '🍛', address: 'Jayanagar 4th Block', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 7, name: 'KadalMart Hub Manager', email: 'grocery@kadalcart.app', phone: '+91-9844444444', role: 'partner', avatar: '🛒', address: 'Domlur Dark Store #04', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 8, name: 'Rohan Verma', email: 'rider1@kadalcart.app', phone: '+91-9711111111', role: 'rider', avatar: '🛵', address: 'Indiranagar Hub', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 9, name: 'Karthik Raj', email: 'rider2@kadalcart.app', phone: '+91-9722222222', role: 'rider', avatar: '🏍️', address: 'Koramangala Hub', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 10, name: 'Imran Khan', email: 'rider3@kadalcart.app', phone: '+91-9733333333', role: 'rider', avatar: '🚲', address: 'MG Road Hub', wallet_balance: 0, is_active: 1, created_at: ts },
      ],
      riders: [
        { id: 1, user_id: 8, vehicle_type: 'Electric Scooter', vehicle_number: 'KA-01-EV-4821', zone: 'Indiranagar', is_online: 1, is_available: 1, is_approved: 1, rating: 4.9, total_deliveries: 148, earnings_today: 360, earnings_total: 24800 },
        { id: 2, user_id: 9, vehicle_type: 'Motorbike', vehicle_number: 'KA-05-MJ-9012', zone: 'Koramangala', is_online: 1, is_available: 1, is_approved: 1, rating: 4.8, total_deliveries: 214, earnings_today: 490, earnings_total: 38120 },
        { id: 3, user_id: 10, vehicle_type: 'E-Bike', vehicle_number: 'KA-03-EB-1190', zone: 'Central', is_online: 0, is_available: 1, is_approved: 1, rating: 4.7, total_deliveries: 89, earnings_today: 0, earnings_total: 12450 },
      ],
      stores: [
        { id: 1, owner_id: 4, name: 'Royal Spice Route', store_type: 'food', cuisine_or_category: 'Biryani, North Indian, Kebabs', description: 'Authentic dum biryanis & tandoor platters', address: '100 Feet Road, Indiranagar', area: 'Indiranagar', rating: 4.6, rating_count: 1840, prep_time_mins: 28, cost_for_two: 600, is_pure_veg: 0, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: 0.20, banner_color: '#0B3B66', image_emoji: '🍛', offer_tag: '50% OFF up to ₹100' },
        { id: 2, owner_id: 5, name: 'Napoli Woodfire Crust', store_type: 'food', cuisine_or_category: 'Pizza, Pasta, Italian, Desserts', description: '48-hour fermented Neapolitan sourdough pizzas', address: 'Church Street, MG Road', area: 'Central', rating: 4.7, rating_count: 960, prep_time_mins: 25, cost_for_two: 750, is_pure_veg: 0, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: 0.22, banner_color: '#E23744', image_emoji: '🍕', offer_tag: 'FREE Delivery + ₹75 OFF' },
        { id: 3, owner_id: 6, name: 'Udupi Heritage Sagar', store_type: 'food', cuisine_or_category: 'South Indian, Dosa, Filter Coffee', description: 'Pure vegetarian crispy dosas & idli vadas', address: '4th Block, Jayanagar', area: 'Jayanagar', rating: 4.8, rating_count: 3200, prep_time_mins: 18, cost_for_two: 250, is_pure_veg: 1, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: 0.16, banner_color: '#1BA672', image_emoji: '🥘', offer_tag: 'Items at ₹99' },
        { id: 4, owner_id: 4, name: 'Wok & Flame Street', store_type: 'food', cuisine_or_category: 'Chinese, Momos, Noodles, Bowls', description: 'Smoky wok-tossed noodles & dimsums', address: '80 Feet Road, Koramangala', area: 'Koramangala', rating: 4.4, rating_count: 710, prep_time_mins: 22, cost_for_two: 450, is_pure_veg: 0, is_open: 1, is_featured: 0, is_approved: 1, commission_rate: 0.18, banner_color: '#D97706', image_emoji: '🍜', offer_tag: '20% OFF above ₹299' },
        { id: 5, owner_id: 7, name: 'KadalMart Instamart Express', store_type: 'grocery', cuisine_or_category: 'Fruits, Vegetables, Dairy, Snacks, Staples', description: 'Groceries & daily essentials delivered in 12 mins', address: 'Domlur Dark Store #04', area: 'Indiranagar', rating: 4.8, rating_count: 5420, prep_time_mins: 12, cost_for_two: 300, is_pure_veg: 1, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: 0.12, banner_color: '#00A8B5', image_emoji: '🛒', offer_tag: '12-MIN DELIVERY' },
        { id: 6, owner_id: 7, name: 'FreshBasket Organic Mart', store_type: 'grocery', cuisine_or_category: 'Organic Produce, Bakery, Beverages, Care', description: 'Farm-fresh organic greens, artisan breads & cold-pressed juices', address: 'Koramangala 6th Block', area: 'Koramangala', rating: 4.6, rating_count: 1280, prep_time_mins: 15, cost_for_two: 400, is_pure_veg: 1, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: 0.14, banner_color: '#0C831F', image_emoji: '🥦', offer_tag: 'FLAT ₹50 OFF on Fresh' },
      ],
      items: [
        { id: 1, store_id: 1, name: 'Hyderabadi Chicken Dum Biryani', category: 'Biryani', description: 'Slow-cooked aromatic basmati rice with marinated chicken & saffron', price: 329, original_price: 369, unit: '500g Bowl', is_veg: 0, is_bestseller: 1, in_stock: 1, stock_qty: 45, image_emoji: '🍛' },
        { id: 2, store_id: 1, name: 'Subz Nizami Veg Biryani', category: 'Biryani', description: 'Fragrant saffron basmati layered with spiced veggies & paneer', price: 269, original_price: 299, unit: '500g Bowl', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 60, image_emoji: '🍚' },
        { id: 3, store_id: 1, name: 'Paneer Tikka Butter Masala', category: 'Main Course', description: 'Char-grilled cottage cheese cubes in rich makhani gravy', price: 289, original_price: null, unit: '350g', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 40, image_emoji: '🧈' },
        { id: 4, store_id: 1, name: 'Garlic Butter Naan (2 Pcs)', category: 'Breads', description: 'Tandoor-baked leavened flatbread brushed with garlic butter', price: 99, original_price: null, unit: '2 Pcs', is_veg: 1, is_bestseller: 0, in_stock: 1, stock_qty: 100, image_emoji: '🫓' },
        { id: 5, store_id: 2, name: 'Classic Margherita Woodfire Pizza', category: 'Pizzas', description: 'San Marzano tomato sauce, buffalo mozzarella & basil', price: 349, original_price: 399, unit: '10-inch', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 35, image_emoji: '🍕' },
        { id: 6, store_id: 2, name: 'Smoky Pepperoni & Hot Honey', category: 'Pizzas', description: 'Crispy pepperoni, aged mozzarella & chili wild honey', price: 459, original_price: 499, unit: '10-inch', is_veg: 0, is_bestseller: 1, in_stock: 1, stock_qty: 25, image_emoji: '🍕' },
        { id: 7, store_id: 2, name: 'Truffle Mushroom Alfredo Pasta', category: 'Pasta', description: 'Fettuccine tossed in roasted garlic cream & truffle oil', price: 339, original_price: null, unit: '400g', is_veg: 1, is_bestseller: 0, in_stock: 1, stock_qty: 30, image_emoji: '🍝' },
        { id: 8, store_id: 3, name: 'Ghee Podi Masala Dosa', category: 'Dosas', description: 'Golden crispy crepe roasted in pure ghee with milagai podi', price: 139, original_price: 159, unit: '1 Dosa', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 90, image_emoji: '🥞' },
        { id: 9, store_id: 3, name: 'Button Idli & Medu Vada Combo', category: 'Breakfast', description: '4 steamed idlis + 2 crispy vadas with hot sambar', price: 119, original_price: null, unit: '1 Plate', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 120, image_emoji: '🍥' },
        { id: 10, store_id: 3, name: 'Madras Filter Kaapi', category: 'Beverages', description: 'Authentic brass-davara decoction coffee with frothy milk', price: 59, original_price: null, unit: '150ml', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 150, image_emoji: '☕' },
        { id: 11, store_id: 4, name: 'Schezwan Hakka Noodles', category: 'Noodles', description: 'Wok-seared noodles with peppers & spicy schezwan', price: 219, original_price: null, unit: '450g', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 50, image_emoji: '🍜' },
        { id: 12, store_id: 4, name: 'Steamed Chicken Dimsums (6 Pcs)', category: 'Momos', description: 'Juicy minced chicken dumplings with roasted chili oil', price: 189, original_price: 210, unit: '6 Pcs', is_veg: 0, is_bestseller: 1, in_stock: 1, stock_qty: 40, image_emoji: '🥟' },
        { id: 13, store_id: 5, name: 'Farm Fresh A2 Cow Milk', category: 'Dairy & Bread', description: 'Pasteurized farm-fresh A2 full cream milk pouch', price: 68, original_price: 72, unit: '1 Litre', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 200, image_emoji: '🥛' },
        { id: 14, store_id: 5, name: 'Organic Red Tomatoes', category: 'Fresh Vegetables', description: 'Handpicked juicy vine-ripened red tomatoes', price: 42, original_price: 55, unit: '500g', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 180, image_emoji: '🍅' },
        { id: 15, store_id: 5, name: 'Hass Avocados (Imported)', category: 'Fresh Fruits', description: 'Creamy ready-to-eat ripe Hass avocados', price: 189, original_price: 240, unit: '2 Pcs', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 65, image_emoji: '🥑' },
        { id: 16, store_id: 5, name: 'India Gate Basmati Rice', category: 'Staples & Grains', description: 'Aged extra-long grain aromatic basmati rice', price: 195, original_price: 220, unit: '1 Kg', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 110, image_emoji: '🌾' },
        { id: 17, store_id: 6, name: 'Alphonso Mango Pack', category: 'Fresh Fruits', description: 'Naturally ripened Ratnagiri Alphonso mangoes', price: 349, original_price: 420, unit: '1 Kg (4 Pcs)', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 45, image_emoji: '🥭' },
        { id: 18, store_id: 6, name: 'Cold-Pressed Valencia Orange Juice', category: 'Beverages', description: '100% pure fruit juice with no added sugar', price: 120, original_price: 140, unit: '300ml', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 55, image_emoji: '🍊' },
      ],
      promos: [
        { id: 1, code: 'SWIGGYIT', title: '50% OFF up to ₹120 on Food', discount_type: 'percent', discount_value: 50, min_order: 199, max_discount: 120, applicable_type: 'food', is_active: 1 },
        { id: 2, code: 'ZOMATO100', title: 'Flat ₹100 OFF above ₹399', discount_type: 'flat', discount_value: 100, min_order: 399, max_discount: 100, applicable_type: 'all', is_active: 1 },
        { id: 3, code: 'INSTA50', title: 'Flat ₹50 OFF on Groceries', discount_type: 'flat', discount_value: 50, min_order: 249, max_discount: 50, applicable_type: 'grocery', is_active: 1 },
        { id: 4, code: 'WELCOME40', title: '40% OFF up to ₹100 (All Orders)', discount_type: 'percent', discount_value: 40, min_order: 149, max_discount: 100, applicable_type: 'all', is_active: 1 },
      ],
      settings: {
        platform_name: 'KadalCart',
        base_delivery_fee: '35',
        free_delivery_threshold: '499',
        platform_fee: '6',
        gst_percent: '5',
        surge_multiplier: '1.0',
        rider_base_payout: '40',
        auto_assign_riders: 'false',
        maintenance_mode: 'false',
      },
      orders: [
        {
          id: 1, order_code: 'KC-1001', customer_id: 2, store_id: 1, rider_id: 1, order_type: 'food', status: 'delivered',
          delivery_address: 'Flat 402, Skyview Residency, Indiranagar', payment_method: 'UPI', payment_status: 'paid',
          subtotal: 618, discount: 120, promo_code: 'SWIGGYIT', delivery_fee: 0, platform_fee: 6, tax_amount: 30.9, tip_amount: 20,
          total_amount: 554.9, commission_amount: 123.6, store_payout: 494.4, rider_payout: 60, delivery_otp: '4829',
          customer_note: 'Please send extra raita', cancel_reason: '', rating_store: 5, rating_rider: 5, created_at: ts, updated_at: ts,
          items: [
            { id: 1, menu_item_id: 1, item_name: 'Hyderabadi Chicken Dum Biryani', unit_price: 329, quantity: 1, is_veg: 0 },
            { id: 2, menu_item_id: 3, item_name: 'Paneer Tikka Butter Masala', unit_price: 289, quantity: 1, is_veg: 1 },
          ],
          events: [{ status: 'delivered', actor_role: 'rider', note: 'Delivered with OTP 4829', created_at: ts }],
        },
        {
          id: 2, order_code: 'KC-1002', customer_id: 3, store_id: 5, rider_id: null, order_type: 'grocery', status: 'placed',
          delivery_address: '12B, Palm Grove Apartments, Koramangala', payment_method: 'UPI', payment_status: 'paid',
          subtotal: 299, discount: 50, promo_code: 'INSTA50', delivery_fee: 35, platform_fee: 6, tax_amount: 14.95, tip_amount: 10,
          total_amount: 314.95, commission_amount: 35.88, store_payout: 263.12, rider_payout: 50, delivery_otp: '7391',
          customer_note: 'Leave at security gate if no answer', cancel_reason: '', rating_store: null, rating_rider: null, created_at: ts, updated_at: ts,
          items: [
            { id: 3, menu_item_id: 13, item_name: 'Farm Fresh A2 Cow Milk', unit_price: 68, quantity: 1, is_veg: 1 },
            { id: 4, menu_item_id: 14, item_name: 'Organic Red Tomatoes', unit_price: 42, quantity: 1, is_veg: 1 },
            { id: 5, menu_item_id: 15, item_name: 'Hass Avocados (Imported)', unit_price: 189, quantity: 1, is_veg: 1 },
          ],
          events: [{ status: 'placed', actor_role: 'customer', note: 'KadalMart order placed via UPI', created_at: ts }],
        },
      ],
    };
    localStorage.setItem(DB_KEY, JSON.stringify(seeded));
    return seeded;
  }

  function saveBrowserDB(db, eventType) {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    if (eventType) {
      const ev = { type: eventType, ts: nowIso() };
      if (BC) BC.postMessage(ev);
      window.dispatchEvent(new CustomEvent('kadalcart-event', { detail: ev }));
    }
  }

  function hydrateOrderBrowser(db, o) {
    const store = db.stores.find((s) => s.id === o.store_id) || null;
    const customer = db.users.find((u) => u.id === o.customer_id) || null;
    let rider = null;
    if (o.rider_id) {
      const r = db.riders.find((x) => x.id === o.rider_id);
      const ru = r ? db.users.find((u) => u.id === r.user_id) : null;
      if (r && ru) rider = { ...r, name: ru.name, phone: ru.phone, avatar: ru.avatar };
    }
    return { ...o, store, customer, rider };
  }

  function quoteBrowser(db, storeId, itemsIn, promoCode = '', tipAmount = 0) {
    const store = db.stores.find((s) => s.id === Number(storeId));
    if (!store) throw new Error('Store not found');
    if (!store.is_approved) throw new Error('Store is not approved');
    if (!store.is_open) throw new Error(`${store.name} is currently closed`);
    if (!itemsIn || !itemsIn.length) throw new Error('Cart cannot be empty');

    let subtotal = 0;
    const items = itemsIn.map((entry) => {
      const item = db.items.find((i) => i.id === Number(entry.menu_item_id || entry.id) && i.store_id === store.id);
      const qty = Number(entry.quantity || 0);
      if (!item || qty <= 0) throw new Error('Invalid cart item');
      if (!item.in_stock || item.stock_qty < qty) throw new Error(`${item.name} is out of stock`);
      const lineTotal = Math.round(item.price * qty * 100) / 100;
      subtotal += lineTotal;
      return { menu_item_id: item.id, item_name: item.name, unit_price: item.price, quantity: qty, is_veg: item.is_veg, line_total: lineTotal };
    });
    subtotal = Math.round(subtotal * 100) / 100;

    const cfg = db.settings;
    const baseDelivery = Number(cfg.base_delivery_fee || 35);
    const freeThresh = Number(cfg.free_delivery_threshold || 499);
    const platformFee = Number(cfg.platform_fee || 6);
    const gstPct = Number(cfg.gst_percent || 5);
    const surge = Number(cfg.surge_multiplier || 1);
    const riderBase = Number(cfg.rider_base_payout || 40);

    const deliveryFee = subtotal >= freeThresh ? 0 : Math.round(baseDelivery * surge * 100) / 100;
    const taxAmount = Math.round(subtotal * (gstPct / 100) * 100) / 100;
    const tip = Math.max(0, Number(tipAmount || 0));

    let discount = 0;
    let appliedPromo = '';
    let promoMessage = '';
    const code = (promoCode || '').trim().toUpperCase();
    if (code) {
      const promo = db.promos.find((p) => p.code.toUpperCase() === code && p.is_active);
      if (!promo) throw new Error(`Promo code '${code}' is invalid or inactive`);
      if (promo.applicable_type !== 'all' && promo.applicable_type !== store.store_type) {
        throw new Error(`Promo '${code}' is only valid on ${promo.applicable_type} orders`);
      }
      if (subtotal < promo.min_order) throw new Error(`Minimum order of ₹${promo.min_order} required`);
      discount = promo.discount_type === 'percent'
        ? Math.min(subtotal * (promo.discount_value / 100), promo.max_discount)
        : Math.min(promo.discount_value, subtotal);
      discount = Math.round(discount * 100) / 100;
      appliedPromo = promo.code;
      promoMessage = `Saved ₹${Math.round(discount)} with ${promo.code}`;
    }

    const totalAmount = Math.round(Math.max(0, subtotal - discount + deliveryFee + platformFee + taxAmount + tip) * 100) / 100;
    const commissionAmount = Math.round(subtotal * store.commission_rate * 100) / 100;
    const storePayout = Math.round((subtotal - commissionAmount) * 100) / 100;
    const riderPayout = Math.round((riderBase * surge + tip) * 100) / 100;

    return {
      store, items, subtotal, discount, promo_code: appliedPromo, promo_message: promoMessage,
      delivery_fee: deliveryFee, platform_fee: platformFee, tax_amount: taxAmount, tip_amount: tip,
      total_amount: totalAmount, commission_amount: commissionAmount, store_payout: storePayout,
      rider_payout: riderPayout, surge_multiplier: surge,
    };
  }

  async function browserRequest(pathWithQuery, { method = 'GET', body = null, roleScope = 'default' } = {}) {
    const db = loadBrowserDB();
    const url = new URL(pathWithQuery, 'https://kadalcart.local');
    const path = url.pathname;
    const qs = url.searchParams;

    const tok = getToken(roleScope);
    const uid = tok.startsWith('local_') ? Number(tok.slice(6)) : null;
    const currentUser = uid ? db.users.find((u) => u.id === uid && u.is_active) : null;

    if (path === '/api/demo-accounts') return { accounts: db.users.filter((u) => u.is_active) };
    if (path === '/api/settings') {
      if (method === 'PATCH') {
        Object.assign(db.settings, body || {});
        saveBrowserDB(db, 'settings_updated');
      }
      return { settings: db.settings };
    }
    if (path === '/api/auth/demo-login' && method === 'POST') {
      const user = body?.user_id
        ? db.users.find((u) => u.id === Number(body.user_id))
        : db.users.find((u) => u.role === body?.role);
      if (!user) throw new Error('Demo user not found');
      return { token: `local_${user.id}`, user };
    }
    if (path === '/api/auth/me') {
      if (!currentUser) throw new Error('Authentication required');
      const extra = {};
      if (currentUser.role === 'rider') extra.rider = db.riders.find((r) => r.user_id === currentUser.id);
      if (currentUser.role === 'partner') extra.stores = db.stores.filter((s) => s.owner_id === currentUser.id);
      return { user: currentUser, ...extra };
    }

    if (path === '/api/stores' && method === 'GET') {
      let list = db.stores.slice();
      if (qs.get('include_all') !== '1') list = list.filter((s) => s.is_approved);
      const t = qs.get('type');
      if (t) list = list.filter((s) => s.store_type === t);
      if (qs.get('veg') === '1') list = list.filter((s) => s.is_pure_veg);
      if (qs.get('owner_id')) list = list.filter((s) => s.owner_id === Number(qs.get('owner_id')));
      const q = (qs.get('search') || '').toLowerCase();
      if (q) list = list.filter((s) => (s.name + s.cuisine_or_category + s.area).toLowerCase().includes(q));
      list = list.map((s) => ({ ...s, item_count: db.items.filter((i) => i.store_id === s.id && i.in_stock).length }));
      return { stores: list };
    }
    if (path === '/api/stores' && method === 'POST') {
      const nextId = Math.max(0, ...db.stores.map((s) => s.id)) + 1;
      const store = {
        id: nextId, owner_id: Number(body.owner_id || currentUser?.id || 4), name: body.name,
        store_type: body.store_type || 'food', cuisine_or_category: body.cuisine_or_category || 'Specials',
        description: body.description || '', address: body.address || 'Main Road', area: body.area || 'Central',
        rating: 4.5, rating_count: 10, prep_time_mins: Number(body.prep_time_mins || 20), cost_for_two: 400,
        is_pure_veg: 0, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: Number(body.commission_rate || 0.18),
        banner_color: body.store_type === 'grocery' ? '#00A8B5' : '#0B3B66',
        image_emoji: body.store_type === 'grocery' ? '🛒' : '🍽️', offer_tag: 'NEW PARTNER',
      };
      db.stores.push(store);
      saveBrowserDB(db, 'catalog_updated');
      return { store };
    }
    let m = path.match(/^\/api\/stores\/(\d+)$/);
    if (m) {
      const sid = Number(m[1]);
      const store = db.stores.find((s) => s.id === sid);
      if (!store) throw new Error('Store not found');
      if (method === 'PATCH') {
        Object.assign(store, body || {});
        if ('is_open' in (body || {})) store.is_open = body.is_open ? 1 : 0;
        if ('is_approved' in (body || {})) store.is_approved = body.is_approved ? 1 : 0;
        if ('is_featured' in (body || {})) store.is_featured = body.is_featured ? 1 : 0;
        saveBrowserDB(db, 'catalog_updated');
        return { store };
      }
      return { store, items: db.items.filter((i) => i.store_id === sid) };
    }
    m = path.match(/^\/api\/stores\/(\d+)\/items$/);
    if (m && method === 'POST') {
      const sid = Number(m[1]);
      const nextId = Math.max(0, ...db.items.map((i) => i.id)) + 1;
      const item = {
        id: nextId, store_id: sid, name: body.name, category: body.category || 'Specials',
        description: body.description || '', price: Number(body.price), original_price: null,
        unit: body.unit || '1 serving', is_veg: body.is_veg ? 1 : 0, is_bestseller: 0, in_stock: 1,
        stock_qty: Number(body.stock_qty || 50), image_emoji: '🍲',
      };
      db.items.push(item);
      saveBrowserDB(db, 'catalog_updated');
      return { item };
    }
    m = path.match(/^\/api\/items\/(\d+)$/);
    if (m && method === 'PATCH') {
      const item = db.items.find((i) => i.id === Number(m[1]));
      if (!item) throw new Error('Item not found');
      Object.assign(item, body || {});
      if ('in_stock' in (body || {})) item.in_stock = body.in_stock ? 1 : 0;
      saveBrowserDB(db, 'catalog_updated');
      return { item };
    }

    if (path === '/api/promos') {
      if (method === 'POST') {
        const promo = { id: db.promos.length + 1, ...body, code: String(body.code).toUpperCase(), is_active: 1 };
        db.promos.unshift(promo);
        saveBrowserDB(db);
        return { promo };
      }
      const list = qs.get('include_all') === '1' ? db.promos : db.promos.filter((p) => p.is_active);
      return { promos: list };
    }
    m = path.match(/^\/api\/promos\/(\d+)$/);
    if (m && method === 'PATCH') {
      const p = db.promos.find((x) => x.id === Number(m[1]));
      if (p) p.is_active = body.is_active ? 1 : 0;
      saveBrowserDB(db);
      return { promo: p };
    }

    if (path === '/api/orders/quote' && method === 'POST') {
      return { quote: quoteBrowser(db, body.store_id, body.items, body.promo_code, body.tip_amount) };
    }
    if (path === '/api/orders' && method === 'GET') {
      if (!currentUser) throw new Error('Authentication required');
      if (currentUser.role === 'customer') {
        return { orders: db.orders.filter((o) => o.customer_id === currentUser.id).sort((a, b) => b.id - a.id).map((o) => hydrateOrderBrowser(db, o)) };
      }
      if (currentUser.role === 'partner') {
        const myStoreIds = new Set(db.stores.filter((s) => s.owner_id === currentUser.id).map((s) => s.id));
        return { orders: db.orders.filter((o) => myStoreIds.has(o.store_id)).sort((a, b) => b.id - a.id).map((o) => hydrateOrderBrowser(db, o)) };
      }
      if (currentUser.role === 'rider') {
        const r = db.riders.find((x) => x.user_id === currentUser.id);
        const myOrders = db.orders.filter((o) => o.rider_id === r?.id).sort((a, b) => b.id - a.id).map((o) => hydrateOrderBrowser(db, o));
        const available = db.orders.filter((o) => !o.rider_id && ['confirmed', 'preparing', 'ready_for_pickup'].includes(o.status)).map((o) => hydrateOrderBrowser(db, o));
        return { orders: myOrders, available_orders: available };
      }
      return { orders: db.orders.slice().sort((a, b) => b.id - a.id).map((o) => hydrateOrderBrowser(db, o)) };
    }
    if (path === '/api/orders' && method === 'POST') {
      if (db.settings.maintenance_mode === 'true' && currentUser?.role !== 'admin') throw new Error('Platform is in maintenance mode');
      const q = quoteBrowser(db, body.store_id, body.items, body.promo_code, body.tip_amount);
      const nextId = Math.max(0, ...db.orders.map((o) => o.id)) + 1;
      const otp = String(Math.floor(1000 + Math.random() * 9000));
      const ts = nowIso();
      let riderId = null;
      if (db.settings.auto_assign_riders === 'true') {
        const r = db.riders.find((x) => x.is_online && x.is_available && x.is_approved);
        if (r) riderId = r.id;
      }
      q.items.forEach((qi) => {
        const it = db.items.find((x) => x.id === qi.menu_item_id);
        if (it) {
          it.stock_qty = Math.max(0, it.stock_qty - qi.quantity);
          if (it.stock_qty <= 0) it.in_stock = 0;
        }
      });
      const order = {
        id: nextId, order_code: `KC-${1000 + nextId}`, customer_id: currentUser.id, store_id: Number(body.store_id),
        rider_id: riderId, order_type: q.store.store_type, status: 'placed', delivery_address: body.delivery_address,
        payment_method: body.payment_method || 'UPI', payment_status: body.payment_method === 'COD' ? 'pending' : 'paid',
        subtotal: q.subtotal, discount: q.discount, promo_code: q.promo_code, delivery_fee: q.delivery_fee,
        platform_fee: q.platform_fee, tax_amount: q.tax_amount, tip_amount: q.tip_amount, total_amount: q.total_amount,
        commission_amount: q.commission_amount, store_payout: q.store_payout, rider_payout: q.rider_payout,
        delivery_otp: otp, customer_note: body.customer_note || '', cancel_reason: '', rating_store: null, rating_rider: null,
        created_at: ts, updated_at: ts, items: q.items,
        events: [{ status: 'placed', actor_role: currentUser.role, note: 'Order placed', created_at: ts }],
      };
      db.orders.push(order);
      saveBrowserDB(db, 'order_created');
      return { order: hydrateOrderBrowser(db, order) };
    }
    m = path.match(/^\/api\/orders\/(\d+)\/status$/);
    if (m && method === 'POST') {
      const o = db.orders.find((x) => x.id === Number(m[1]));
      if (!o) throw new Error('Order not found');
      if (currentUser?.role === 'rider' && body.status === 'delivered' && String(body.otp || '').trim() !== o.delivery_otp) {
        throw new Error('Invalid 4-digit customer Delivery OTP');
      }
      o.status = body.status;
      o.updated_at = nowIso();
      if (body.status === 'delivered' && o.rider_id) {
        const r = db.riders.find((x) => x.id === o.rider_id);
        if (r) {
          r.is_available = 1;
          r.total_deliveries += 1;
          r.earnings_today = Math.round((r.earnings_today + o.rider_payout) * 100) / 100;
          r.earnings_total = Math.round((r.earnings_total + o.rider_payout) * 100) / 100;
        }
      }
      saveBrowserDB(db, 'order_updated');
      return { order: hydrateOrderBrowser(db, o) };
    }
    m = path.match(/^\/api\/orders\/(\d+)\/claim$/);
    if (m && method === 'POST') {
      const r = db.riders.find((x) => x.user_id === currentUser?.id);
      if (!r || !r.is_online) throw new Error('Go online first to accept deliveries');
      const o = db.orders.find((x) => x.id === Number(m[1]));
      if (!o || o.rider_id) throw new Error('Order already claimed');
      o.rider_id = r.id;
      o.status = 'rider_assigned';
      o.updated_at = nowIso();
      r.is_available = 0;
      saveBrowserDB(db, 'order_updated');
      return { order: hydrateOrderBrowser(db, o) };
    }
    m = path.match(/^\/api\/orders\/(\d+)\/assign-rider$/);
    if (m && method === 'POST') {
      const o = db.orders.find((x) => x.id === Number(m[1]));
      if (!o) throw new Error('Order not found');
      o.rider_id = Number(body.rider_id);
      if (['placed', 'confirmed', 'preparing', 'ready_for_pickup'].includes(o.status)) o.status = 'rider_assigned';
      o.updated_at = nowIso();
      saveBrowserDB(db, 'order_updated');
      return { order: hydrateOrderBrowser(db, o) };
    }
    m = path.match(/^\/api\/orders\/(\d+)\/rate$/);
    if (m && method === 'POST') {
      const o = db.orders.find((x) => x.id === Number(m[1]));
      if (o) o.rating_store = Number(body.rating_store || 5);
      saveBrowserDB(db);
      return { order: hydrateOrderBrowser(db, o) };
    }

    if (path === '/api/riders') {
      if (method === 'POST') {
        const uidNext = Math.max(0, ...db.users.map((u) => u.id)) + 1;
        const ridNext = Math.max(0, ...db.riders.map((r) => r.id)) + 1;
        db.users.push({ id: uidNext, name: body.name, email: body.email, phone: body.phone, role: 'rider', avatar: '🛵', address: body.zone || 'Central', wallet_balance: 0, is_active: 1, created_at: nowIso() });
        const rider = { id: ridNext, user_id: uidNext, vehicle_type: body.vehicle_type || 'Bike', vehicle_number: body.vehicle_number || 'KA-01-KC-2026', zone: body.zone || 'Central', is_online: 1, is_available: 1, is_approved: 1, rating: 4.8, total_deliveries: 0, earnings_today: 0, earnings_total: 0 };
        db.riders.push(rider);
        saveBrowserDB(db, 'rider_updated');
        return { rider };
      }
      return {
        riders: db.riders.map((r) => {
          const u = db.users.find((x) => x.id === r.user_id) || {};
          return { ...r, name: u.name, email: u.email, phone: u.phone, avatar: u.avatar, is_active: u.is_active };
        }),
      };
    }
    m = path.match(/^\/api\/riders\/(\d+)$/);
    if (m && method === 'PATCH') {
      const r = db.riders.find((x) => x.id === Number(m[1]));
      if (!r) throw new Error('Rider not found');
      Object.assign(r, body || {});
      if ('is_online' in (body || {})) r.is_online = body.is_online ? 1 : 0;
      if ('is_approved' in (body || {})) r.is_approved = body.is_approved ? 1 : 0;
      saveBrowserDB(db, 'rider_updated');
      return { rider: r };
    }

    if (path === '/api/admin/users') return { users: db.users };
    m = path.match(/^\/api\/admin\/users\/(\d+)$/);
    if (m && method === 'PATCH') {
      const u = db.users.find((x) => x.id === Number(m[1]));
      if (u) u.is_active = body.is_active ? 1 : 0;
      saveBrowserDB(db);
      return { user: u };
    }
    if (path === '/api/admin/overview') {
      const delivered = db.orders.filter((o) => o.status === 'delivered');
      const nonCancelled = db.orders.filter((o) => o.status !== 'cancelled');
      const activeSet = new Set(['placed', 'confirmed', 'preparing', 'ready_for_pickup', 'rider_assigned', 'picked_up']);
      return {
        kpis: {
          total_orders: db.orders.length,
          active_orders: db.orders.filter((o) => activeSet.has(o.status)).length,
          delivered_orders: delivered.length,
          cancelled_orders: db.orders.filter((o) => o.status === 'cancelled').length,
          gmv: Math.round(nonCancelled.reduce((a, b) => a + b.total_amount, 0) * 100) / 100,
          platform_revenue: Math.round(delivered.reduce((a, b) => a + b.commission_amount + b.platform_fee, 0) * 100) / 100,
          food_gmv: Math.round(nonCancelled.filter((o) => o.order_type === 'food').reduce((a, b) => a + b.total_amount, 0) * 100) / 100,
          grocery_gmv: Math.round(nonCancelled.filter((o) => o.order_type === 'grocery').reduce((a, b) => a + b.total_amount, 0) * 100) / 100,
          open_stores: db.stores.filter((s) => s.is_open && s.is_approved).length,
          total_stores: db.stores.length,
          online_riders: db.riders.filter((r) => r.is_online && r.is_approved).length,
          total_riders: db.riders.length,
        },
        settlements: db.stores.map((s) => {
          const so = delivered.filter((o) => o.store_id === s.id);
          return {
            store_id: s.id, store_name: s.name, store_type: s.store_type, delivered_count: so.length,
            gross_sales: Math.round(so.reduce((a, b) => a + b.subtotal, 0) * 100) / 100,
            commission_earned: Math.round(so.reduce((a, b) => a + b.commission_amount, 0) * 100) / 100,
            net_store_payout: Math.round(so.reduce((a, b) => a + b.store_payout, 0) * 100) / 100,
          };
        }),
      };
    }

    throw new Error(`Unsupported local route: ${path}`);
  }

  // ---------------- DUAL-MODE REQUEST DISPATCHER ----------------
  async function request(path, opts = {}) {
    if (useLocalEngine) {
      return await browserRequest(path, opts);
    }
    const { method = 'GET', body = null, roleScope = 'default' } = opts;
    const headers = { 'Content-Type': 'application/json' };
    const token = getToken(roleScope);
    if (token) headers['Authorization'] = `Bearer ${token}`;

    try {
      const res = await fetch(`${API_BASE}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : null,
      });
      const text = await res.text();
      let data = {};
      try {
        data = JSON.parse(text);
      } catch (_) {
        if (res.status === 404 || text.trim().startsWith('<')) {
          useLocalEngine = true;
          return await browserRequest(path, opts);
        }
      }
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      return data;
    } catch (err) {
      if (err instanceof TypeError) {
        useLocalEngine = true;
        return await browserRequest(path, opts);
      }
      throw err;
    }
  }

  async function ensureDemoSession(roleScope, preferredRole) {
    const existing = getToken(roleScope);
    if (existing) {
      try {
        const me = await request('/api/auth/me', { roleScope });
        if (me.user && (!preferredRole || me.user.role === preferredRole)) {
          return me;
        }
      } catch (_) {
        setToken(roleScope, '');
      }
    }
    const login = await request('/api/auth/demo-login', {
      method: 'POST',
      body: { role: preferredRole },
      roleScope,
    });
    setToken(roleScope, login.token);
    return await request('/api/auth/me', { roleScope });
  }

  async function switchDemoAccount(roleScope, userId) {
    const login = await request('/api/auth/demo-login', {
      method: 'POST',
      body: { user_id: userId },
      roleScope,
    });
    setToken(roleScope, login.token);
    return await request('/api/auth/me', { roleScope });
  }

  function connectEvents(onEvent) {
    if (BC) {
      BC.onmessage = (ev) => {
        if (ev.data?.type) onEvent(ev.data);
      };
    }
    window.addEventListener('kadalcart-event', (ev) => {
      if (ev.detail?.type) onEvent(ev.detail);
    });
    if (useLocalEngine) return null;

    const es = new EventSource(`${API_BASE}/api/events`);
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed.type && parsed.type !== 'connected') onEvent(parsed);
      } catch (_) {}
    };
    es.onerror = () => {
      if (useLocalEngine) es.close();
    };
    return es;
  }

  function fmtMoney(n) {
    return `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  }

  function fmtStatus(status) {
    return (status || '').replace(/_/g, ' ');
  }

  function fmtTime(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (_) {
      return iso;
    }
  }

  function toast(msg, type = 'info') {
    let box = document.getElementById('zest-toast-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'zest-toast-box';
      box.className = 'toast-box';
      document.body.appendChild(box);
    }
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  return {
    request,
    ensureDemoSession,
    switchDemoAccount,
    getToken,
    setToken,
    connectEvents,
    fmtMoney,
    fmtStatus,
    fmtTime,
    toast,
    esc,
  };
})();
