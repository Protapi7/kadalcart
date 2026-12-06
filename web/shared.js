/**
 * Shared API, Auth, SSE/BroadcastChannel, and Static-Host Live Engine
 * for KadalCart (Lakshadweep Food & Grocery Delivery Platform).
 * - Uses the Python REST API + SSE when hosted on localhost/backend.
 * - Seamlessly runs an in-browser localStorage + BroadcastChannel engine when hosted
 *   on GitHub Pages or static file hosting.
 */
window.KadalAPI = (() => {
  const API_BASE = window.location.origin;
  const IS_STATIC_HOST =
    window.location.hostname.endsWith('github.io') ||
    window.location.protocol === 'file:';

  const LAKSHADWEEP_ISLANDS = [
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
  ];

  let useLocalEngine = IS_STATIC_HOST;
  const BC = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('kadalcart_events') : null;
  const DB_KEY = 'kadalcart_lakshadweep_db_v2';
  const GH_CFG_KEY = 'kadalcart_gh_sync_cfg_v1';

  function getGithubConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem(GH_CFG_KEY) || '{}');
      return {
        repo: saved.repo || 'Protapi7/kadalcart',
        branch: saved.branch || 'main',
        path: saved.path || 'data/kadalcart-db.json',
        token: saved.token || '',
        autoSync: saved.autoSync !== false,
        lastSyncAt: saved.lastSyncAt || '',
        lastError: saved.lastError || '',
      };
    } catch (_) {
      return { repo: 'Protapi7/kadalcart', branch: 'main', path: 'data/kadalcart-db.json', token: '', autoSync: true, lastSyncAt: '', lastError: '' };
    }
  }

  function saveGithubConfig(patch) {
    const next = { ...getGithubConfig(), ...patch };
    localStorage.setItem(GH_CFG_KEY, JSON.stringify(next));
    return next;
  }

  function utf8ToB64(str) {
    return btoa(unescape(encodeURIComponent(str)));
  }

  function b64ToUtf8(b64) {
    return decodeURIComponent(escape(atob(b64.replace(/\n/g, ''))));
  }

  let _syncTimer = null;
  function scheduleGithubPush(reason) {
    const cfg = getGithubConfig();
    if (!cfg.token || !cfg.autoSync) return;
    clearTimeout(_syncTimer);
    _syncTimer = setTimeout(() => {
      pushToGitHub(reason, true).catch(() => {});
    }, 1200);
  }

  async function pullFromGitHub(silent = false) {
    const cfg = getGithubConfig();
    let snap = null;
    if (cfg.token) {
      const res = await fetch(`https://api.github.com/repos/${cfg.repo}/contents/${cfg.path}?ref=${encodeURIComponent(cfg.branch)}&t=${Date.now()}`, {
        headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) throw new Error(`GitHub read failed (${res.status})`);
      const meta = await res.json();
      snap = JSON.parse(b64ToUtf8(meta.content));
    } else {
      const res = await fetch(`https://raw.githubusercontent.com/${cfg.repo}/${cfg.branch}/${cfg.path}?t=${Date.now()}`);
      if (!res.ok) throw new Error(`GitHub raw read failed (${res.status})`);
      snap = await res.json();
    }
    if (!snap || !Array.isArray(snap.users) || !Array.isArray(snap.stores)) {
      throw new Error('Invalid KadalCart database snapshot in GitHub');
    }
    localStorage.setItem(DB_KEY, JSON.stringify(snap));
    saveGithubConfig({ lastSyncAt: nowIso(), lastError: '' });
    if (BC) BC.postMessage({ type: 'order_updated', ts: nowIso() });
    window.dispatchEvent(new CustomEvent('kadalcart-event', { detail: { type: 'order_updated', ts: nowIso() } }));
    if (!silent) toast('Pulled latest live data from GitHub!', 'success');
    return snap;
  }

  async function pushToGitHub(reason = 'KadalCart live sync', silent = false) {
    const cfg = getGithubConfig();
    if (!cfg.token) throw new Error('Enter your GitHub Personal Access Token in Admin -> GitHub Cloud Sync first.');

    let snapshot;
    if (!useLocalEngine) {
      snapshot = await request('/api/admin/export-db', { roleScope: 'admin' });
    } else {
      const db = loadBrowserDB();
      snapshot = {
        ...db,
        users: db.users.map((u) => {
          const copy = { ...u };
          return copy;
        }),
      };
    }

    const apiUrl = `https://api.github.com/repos/${cfg.repo}/contents/${cfg.path}`;
    let sha = undefined;
    const headRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.branch)}&t=${Date.now()}`, {
      headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' },
    });
    if (headRes.ok) {
      const meta = await headRes.json();
      sha = meta.sha;
    }

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: `chore(data): ${reason} (${nowIso()})`,
        content: utf8ToB64(JSON.stringify(snapshot, null, 2)),
        branch: cfg.branch,
        ...(sha ? { sha } : {}),
      }),
    });
    const out = await putRes.json().catch(() => ({}));
    if (!putRes.ok) {
      saveGithubConfig({ lastError: out.message || `HTTP ${putRes.status}` });
      throw new Error(out.message || `GitHub push failed (${putRes.status})`);
    }
    saveGithubConfig({ lastSyncAt: nowIso(), lastError: '' });
    if (!silent) toast('All live data stored to your GitHub repo!', 'success');
    return out;
  }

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
      islands: LAKSHADWEEP_ISLANDS,
      users: [
        { id: 1, name: 'KadalCart Admin', email: 'admin@kadalcart.app', phone: '+91-9447000001', role: 'admin', avatar: '👑', address: 'Main Jetty HQ, Kavaratti', island: 'Kavaratti', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 2, name: 'Ameen Koya', email: 'customer@kadalcart.app', phone: '+91-9447123456', role: 'customer', avatar: '🧑', address: 'Lagoon View Road, Near Secretariat, Kavaratti', island: 'Kavaratti', wallet_balance: 850, is_active: 1, created_at: ts },
        { id: 3, name: 'Fathima Beevi', email: 'fathima@kadalcart.app', phone: '+91-9447654321', role: 'customer', avatar: '👩', address: 'Eastern Jetty Colony, Agatti Island', island: 'Agatti', wallet_balance: 420, is_active: 1, created_at: ts },
        { id: 4, name: 'Chef Hameed (Coral Lagoon)', email: 'hotel1@kadalcart.app', phone: '+91-9447111111', role: 'partner', avatar: '👨‍🍳', address: 'Lagoon Beach Road, Kavaratti', island: 'Kavaratti', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 5, name: 'Ibrahim Reef Grill', email: 'hotel2@kadalcart.app', phone: '+91-9447222222', role: 'partner', avatar: '🐟', address: 'Airport Road, Agatti Island', island: 'Agatti', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 6, name: 'Amina Kitchen (Minicoy)', email: 'hotel3@kadalcart.app', phone: '+91-9447333333', role: 'partner', avatar: '🍛', address: 'Bada Village, Minicoy Island', island: 'Minicoy', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 7, name: 'KadalMart Island Hub', email: 'grocery@kadalcart.app', phone: '+91-9447444444', role: 'partner', avatar: '🛒', address: 'Central Market Hub, Kavaratti', island: 'Kavaratti', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 8, name: 'Salman Ali', email: 'rider1@kadalcart.app', phone: '+91-9447555111', role: 'rider', avatar: '🛵', address: 'Kavaratti Jetty Hub', island: 'Kavaratti', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 9, name: 'Niyas P.', email: 'rider2@kadalcart.app', phone: '+91-9447555222', role: 'rider', avatar: '🏍️', address: 'Agatti Hub', island: 'Agatti', wallet_balance: 0, is_active: 1, created_at: ts },
        { id: 10, name: 'Rashid M.', email: 'rider3@kadalcart.app', phone: '+91-9447555333', role: 'rider', avatar: '🚲', address: 'Kadmat & Minicoy Hub', island: 'Minicoy', wallet_balance: 0, is_active: 1, created_at: ts },
      ],
      riders: [
        { id: 1, user_id: 8, vehicle_type: 'Electric Scooter', vehicle_number: 'LD-01-EV-1042', zone: 'Kavaratti', is_online: 1, is_available: 1, is_approved: 1, rating: 4.9, total_deliveries: 148, earnings_today: 360, earnings_total: 24800 },
        { id: 2, user_id: 9, vehicle_type: 'Motorbike', vehicle_number: 'LD-02-MJ-2089', zone: 'Agatti', is_online: 1, is_available: 1, is_approved: 1, rating: 4.8, total_deliveries: 214, earnings_today: 490, earnings_total: 38120 },
        { id: 3, user_id: 10, vehicle_type: 'Cargo E-Bike', vehicle_number: 'LD-03-EB-3110', zone: 'Minicoy', is_online: 1, is_available: 1, is_approved: 1, rating: 4.7, total_deliveries: 89, earnings_today: 180, earnings_total: 12450 },
      ],
      stores: [
        { id: 1, owner_id: 4, name: 'Coral Lagoon Kitchen', store_type: 'food', cuisine_or_category: 'Lakshadweep Tuna, Biryani, Malabar Parotta', description: 'Authentic island tuna curries, dum biryani & coastal grills', address: 'Lagoon Beach Road, Kavaratti', area: 'Secretariat & Jetty', island: 'Kavaratti', rating: 4.8, rating_count: 1840, prep_time_mins: 22, cost_for_two: 450, is_pure_veg: 0, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: 0.16, banner_color: '#0B3B66', image_emoji: '🍛', offer_tag: '50% OFF up to ₹120' },
        { id: 2, owner_id: 5, name: 'Agatti Reef & Grill', store_type: 'food', cuisine_or_category: 'Grilled Reef Fish, Pizza, Seafood Platters', description: 'Fresh catch grilled over coconut husk & woodfire pizzas', address: 'Airport Approach Road, Agatti', area: 'Airport & Eastern Jetty', island: 'Agatti', rating: 4.7, rating_count: 960, prep_time_mins: 25, cost_for_two: 600, is_pure_veg: 0, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: 0.18, banner_color: '#008B9A', image_emoji: '🐟', offer_tag: 'FREE Delivery + ₹100 OFF' },
        { id: 3, owner_id: 6, name: 'Minicoy Spice Harbour', store_type: 'food', cuisine_or_category: 'Mas Riha, Appam, Dosa, Island Chai', description: 'Traditional Minicoy flavours, crispy dosas & morning snacks', address: 'Bada Village Road, Minicoy', area: 'Bada & Lighthouse', island: 'Minicoy', rating: 4.8, rating_count: 1420, prep_time_mins: 18, cost_for_two: 280, is_pure_veg: 0, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: 0.15, banner_color: '#0B3B66', image_emoji: '🥘', offer_tag: 'Combos at ₹99' },
        { id: 4, owner_id: 4, name: 'Kadmat Palm Café & Veg', store_type: 'food', cuisine_or_category: 'South Indian, Pure Veg Meals, Fresh Juices', description: 'Pure vegetarian island meals, dosas & cold tropical shakes', address: 'North Jetty Road, Kadmat', area: 'Kadmat Beach', island: 'Kadmat', rating: 4.6, rating_count: 610, prep_time_mins: 20, cost_for_two: 250, is_pure_veg: 1, is_open: 1, is_featured: 0, is_approved: 1, commission_rate: 0.14, banner_color: '#0C831F', image_emoji: '🥥', offer_tag: '20% OFF above ₹249' },
        { id: 5, owner_id: 7, name: 'KadalMart Island Express', store_type: 'grocery', cuisine_or_category: 'Coconuts, Dairy, Rice, Water, Produce', description: 'Island groceries & essentials delivered in 12 mins', address: 'Central Market Hub, Kavaratti', area: 'Kavaratti Central', island: 'Kavaratti', rating: 4.9, rating_count: 5420, prep_time_mins: 12, cost_for_two: 300, is_pure_veg: 1, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: 0.12, banner_color: '#00A8B5', image_emoji: '🛒', offer_tag: '12-MIN ISLAND DELIVERY' },
        { id: 6, owner_id: 7, name: 'Agatti & Amini Fresh Mart', store_type: 'grocery', cuisine_or_category: 'Fresh Produce, Bakery, Beverages, Care', description: 'Fresh coconuts, farm produce, bread & daily household needs', address: 'Jetty Bazaar, Agatti', area: 'Agatti & Amini', island: 'Agatti', rating: 4.7, rating_count: 1280, prep_time_mins: 15, cost_for_two: 350, is_pure_veg: 1, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: 0.12, banner_color: '#0C831F', image_emoji: '🥦', offer_tag: 'FLAT ₹50 OFF on Fresh' },
      ],
      items: [
        { id: 1, store_id: 1, name: 'Kavaratti Tuna Dum Biryani', category: 'Biryani', description: 'Fragrant spiced basmati rice layered with Lakshadweep yellowfin tuna', price: 289, original_price: 329, unit: '500g Bowl', is_veg: 0, is_bestseller: 1, in_stock: 1, stock_qty: 45, image_emoji: '🍛' },
        { id: 2, store_id: 1, name: 'Mus Kavaab & Malabar Parotta', category: 'Island Specials', description: 'Traditional smoked tuna kavaab served with 2 flaky parottas', price: 249, original_price: 279, unit: '1 Combo', is_veg: 0, is_bestseller: 1, in_stock: 1, stock_qty: 60, image_emoji: '🐟' },
        { id: 3, store_id: 1, name: 'Paneer Coconut Korma', category: 'Main Course', description: 'Soft cottage cheese simmered in roasted coconut & curry leaf gravy', price: 239, original_price: null, unit: '350g', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 40, image_emoji: '🥥' },
        { id: 4, store_id: 1, name: 'Malabar Chicken Dum Biryani', category: 'Biryani', description: 'Slow-cooked aromatic kaima rice with tender spiced chicken', price: 269, original_price: 299, unit: '500g Bowl', is_veg: 0, is_bestseller: 1, in_stock: 1, stock_qty: 50, image_emoji: '🍗' },
        { id: 5, store_id: 2, name: 'Char-Grilled Reef Snapper', category: 'Seafood Grill', description: 'Whole marinated reef snapper grilled with garlic butter & lime', price: 389, original_price: 439, unit: '1 Full Fish', is_veg: 0, is_bestseller: 1, in_stock: 1, stock_qty: 30, image_emoji: '🐟' },
        { id: 6, store_id: 2, name: 'Coastal Margherita Woodfire Pizza', category: 'Pizzas', description: 'San Marzano tomato sauce, mozzarella & fresh garden basil', price: 329, original_price: 369, unit: '10-inch', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 35, image_emoji: '🍕' },
        { id: 7, store_id: 2, name: 'Lagoon Masala Crab Roast', category: 'Seafood Grill', description: 'Fresh island crab tossed in roasted black pepper & shallots', price: 449, original_price: 499, unit: '400g', is_veg: 0, is_bestseller: 1, in_stock: 1, stock_qty: 20, image_emoji: '🦀' },
        { id: 8, store_id: 3, name: 'Minicoy Mas Riha & Appam', category: 'Island Specials', description: 'Authentic tuna coconut curry with 3 soft lacy appams', price: 199, original_price: 229, unit: '1 Combo', is_veg: 0, is_bestseller: 1, in_stock: 1, stock_qty: 70, image_emoji: '🥘' },
        { id: 9, store_id: 3, name: 'Ghee Podi Masala Dosa', category: 'Dosas', description: 'Crispy golden dosa with spiced podi & coconut chutney', price: 129, original_price: 149, unit: '1 Dosa', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 90, image_emoji: '🥞' },
        { id: 10, store_id: 3, name: 'Sulaimani Spiced Island Tea', category: 'Beverages', description: 'Aromatic black tea brewed with cardamom & fresh lime', price: 45, original_price: null, unit: '150ml', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 150, image_emoji: '☕' },
        { id: 11, store_id: 4, name: 'Veg Fried Rice & Manchurian', category: 'Meals', description: 'Wok-tossed veggie rice with crispy veg balls', price: 199, original_price: null, unit: '450g', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 50, image_emoji: '🍚' },
        { id: 12, store_id: 4, name: 'Fresh Tender Coconut Shake', category: 'Beverages', description: 'Chilled tender coconut blended with natural malai', price: 89, original_price: 110, unit: '300ml', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 60, image_emoji: '🥥' },
        { id: 13, store_id: 5, name: 'Fresh Tender Coconuts (Pack of 3)', category: 'Fresh Fruits', description: 'Chilled sweet Lakshadweep tender coconuts ready to sip', price: 110, original_price: 135, unit: '3 Pcs', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 200, image_emoji: '🥥' },
        { id: 14, store_id: 5, name: 'Farm Fresh A2 Cow Milk', category: 'Dairy & Bread', description: 'Pasteurized full cream milk pouch', price: 68, original_price: 72, unit: '1 Litre', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 180, image_emoji: '🥛' },
        { id: 15, store_id: 5, name: 'Mineral Drinking Water (20L Can)', category: 'Beverages', description: 'Sealed purified drinking water dispenser can', price: 80, original_price: 95, unit: '20 Litre', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 140, image_emoji: '💧' },
        { id: 16, store_id: 5, name: 'Cold-Pressed Virgin Coconut Oil', category: 'Cooking Oils', description: 'Pure Lakshadweep cold-pressed virgin coconut oil', price: 285, original_price: 320, unit: '500ml', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 75, image_emoji: '🫒' },
        { id: 17, store_id: 6, name: 'Fresh Green Spinach & Coriander', category: 'Fresh Vegetables', description: 'Crisp island-packed leafy greens', price: 55, original_price: 70, unit: '250g', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 70, image_emoji: '🥬' },
        { id: 18, store_id: 6, name: 'Crispy Banana Chips (Coconut Oil)', category: 'Snacks & Munchies', description: 'Golden thin-sliced banana chips fried in pure coconut oil', price: 95, original_price: 110, unit: '200g', is_veg: 1, is_bestseller: 1, in_stock: 1, stock_qty: 85, image_emoji: '🍌' },
      ],
      promos: [
        { id: 1, code: 'KADAL50', title: '50% OFF up to ₹120 on Island Food', discount_type: 'percent', discount_value: 50, min_order: 199, max_discount: 120, applicable_type: 'food', is_active: 1 },
        { id: 2, code: 'ISLAND100', title: 'Flat ₹100 OFF above ₹399', discount_type: 'flat', discount_value: 100, min_order: 399, max_discount: 100, applicable_type: 'all', is_active: 1 },
        { id: 3, code: 'LAGOON50', title: 'Flat ₹50 OFF on Island Groceries', discount_type: 'flat', discount_value: 50, min_order: 249, max_discount: 50, applicable_type: 'grocery', is_active: 1 },
        { id: 4, code: 'WELCOME40', title: '40% OFF up to ₹100 (All Islands)', discount_type: 'percent', discount_value: 40, min_order: 149, max_discount: 100, applicable_type: 'all', is_active: 1 },
      ],
      settings: {
        platform_name: 'KadalCart',
        default_island: 'Kavaratti',
        base_delivery_fee: '30',
        free_delivery_threshold: '499',
        platform_fee: '5',
        gst_percent: '5',
        surge_multiplier: '1.0',
        rider_base_payout: '40',
        auto_assign_riders: 'false',
        maintenance_mode: 'false',
      },
      orders: [
        {
          id: 1, order_code: 'KC-1001', customer_id: 2, store_id: 1, rider_id: 1, order_type: 'food', status: 'delivered',
          delivery_address: 'Lagoon View Road, Near Secretariat, Kavaratti', island: 'Kavaratti', payment_method: 'UPI', payment_status: 'paid',
          subtotal: 538, discount: 120, promo_code: 'KADAL50', delivery_fee: 0, platform_fee: 5, tax_amount: 26.9, tip_amount: 20,
          total_amount: 469.9, commission_amount: 86.08, store_payout: 451.92, rider_payout: 60, delivery_otp: '4829',
          customer_note: 'Near Secretariat gate', cancel_reason: '', rating_store: 5, rating_rider: 5, created_at: ts, updated_at: ts,
          items: [
            { id: 1, menu_item_id: 1, item_name: 'Kavaratti Tuna Dum Biryani', unit_price: 289, quantity: 1, is_veg: 0 },
            { id: 2, menu_item_id: 2, item_name: 'Mus Kavaab & Malabar Parotta', unit_price: 249, quantity: 1, is_veg: 0 },
          ],
          events: [{ status: 'delivered', actor_role: 'rider', note: 'Delivered with OTP 4829', created_at: ts }],
        },
        {
          id: 2, order_code: 'KC-1002', customer_id: 3, store_id: 6, rider_id: null, order_type: 'grocery', status: 'placed',
          delivery_address: 'Eastern Jetty Colony, Agatti Island', island: 'Agatti', payment_method: 'UPI', payment_status: 'paid',
          subtotal: 375, discount: 50, promo_code: 'LAGOON50', delivery_fee: 30, platform_fee: 5, tax_amount: 18.75, tip_amount: 10,
          total_amount: 388.75, commission_amount: 45, store_payout: 330, rider_payout: 50, delivery_otp: '7391',
          customer_note: 'Call on arrival near Jetty', cancel_reason: '', rating_store: null, rating_rider: null, created_at: ts, updated_at: ts,
          items: [
            { id: 3, menu_item_id: 17, item_name: 'Fresh Green Spinach & Coriander', unit_price: 55, quantity: 1, is_veg: 1 },
            { id: 4, menu_item_id: 18, item_name: 'Crispy Banana Chips (Coconut Oil)', unit_price: 95, quantity: 1, is_veg: 1 },
          ],
          events: [{ status: 'placed', actor_role: 'customer', note: 'Island grocery order placed via UPI', created_at: ts }],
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
      scheduleGithubPush(eventType);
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
    const baseDelivery = Number(cfg.base_delivery_fee || 30);
    const freeThresh = Number(cfg.free_delivery_threshold || 499);
    const platformFee = Number(cfg.platform_fee || 5);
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

    if (path === '/api/islands') return { islands: LAKSHADWEEP_ISLANDS };
    if (path === '/api/demo-accounts') return { accounts: db.users.filter((u) => u.is_active) };
    if (path === '/api/settings') {
      if (method === 'PATCH') {
        Object.assign(db.settings, body || {});
        saveBrowserDB(db, 'settings_updated');
      }
      return { settings: db.settings };
    }
    if (path === '/api/auth/login' && method === 'POST') {
      const email = (body?.email || '').trim().toLowerCase();
      const pw = body?.password || '';
      const user = db.users.find((u) => u.email.toLowerCase() === email);
      const expectedPw = user ? (user._pw || (user.role === 'admin' ? 'admin123' : 'demo123')) : '';
      if (!user || pw !== expectedPw) throw new Error('Invalid email or password');
      if (!user.is_active) throw new Error('Account is suspended');
      const { _pw, ...safeUser } = user;
      return { token: `local_${user.id}`, user: safeUser };
    }
    if (path === '/api/auth/register' && method === 'POST') {
      const name = (body?.name || '').trim();
      const email = (body?.email || '').trim().toLowerCase();
      const phone = (body?.phone || '+91-9447000000').trim();
      const password = body?.password || 'demo123';
      const role = body?.role || 'customer';
      const island = (body?.island || 'Kavaratti').trim();
      if (!['customer', 'partner', 'rider'].includes(role)) throw new Error('Invalid role');
      if (!name || !email) throw new Error('Name and email are required');
      if (db.users.some((u) => u.email.toLowerCase() === email)) throw new Error('Email already registered');

      const uidNext = Math.max(0, ...db.users.map((u) => u.id)) + 1;
      const avatar = { customer: '🧑', partner: '🏪', rider: '🛵' }[role];
      const user = {
        id: uidNext, name, email, phone, role, avatar,
        address: (body?.address || `${island} Island`).trim(),
        island, wallet_balance: role === 'customer' ? 500 : 0,
        is_active: 1, created_at: nowIso(), _pw: password,
      };
      db.users.push(user);

      if (role === 'rider') {
        const ridNext = Math.max(0, ...db.riders.map((r) => r.id)) + 1;
        db.riders.push({
          id: ridNext, user_id: uidNext,
          vehicle_type: body?.vehicle_type || 'E-Scooter',
          vehicle_number: body?.vehicle_number || `LD-01-KC-${1000 + uidNext}`,
          zone: body?.zone || island,
          is_online: 1, is_available: 1, is_approved: 1,
          rating: 5.0, total_deliveries: 0, earnings_today: 0, earnings_total: 0,
        });
      } else if (role === 'partner' && (body?.store_name || '').trim()) {
        const sidNext = Math.max(0, ...db.stores.map((s) => s.id)) + 1;
        const stype = body?.store_type === 'grocery' ? 'grocery' : 'food';
        db.stores.push({
          id: sidNext, owner_id: uidNext, name: body.store_name.trim(), store_type: stype,
          cuisine_or_category: body?.cuisine_or_category || (stype === 'food' ? 'Island Cuisine' : 'Island Essentials'),
          description: `Serving ${island} Island`,
          address: user.address, area: island, island,
          rating: 4.8, rating_count: 1, prep_time_mins: stype === 'food' ? 20 : 12,
          cost_for_two: 350, is_pure_veg: 0, is_open: 1, is_featured: 1, is_approved: 1,
          commission_rate: stype === 'food' ? 0.16 : 0.12,
          banner_color: stype === 'grocery' ? '#00A8B5' : '#0B3B66',
          image_emoji: stype === 'grocery' ? '🛒' : '🍽️',
          offer_tag: 'NEW ISLAND PARTNER',
        });
      }

      saveBrowserDB(db, 'catalog_updated');
      const { _pw, ...safeUser } = user;
      return { token: `local_${user.id}`, user: safeUser };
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
      const isl = (qs.get('island') || '').trim();
      if (isl && isl.toLowerCase() !== 'all') list = list.filter((s) => (s.island || '').toLowerCase() === isl.toLowerCase());
      if (qs.get('veg') === '1') list = list.filter((s) => s.is_pure_veg);
      if (qs.get('owner_id')) list = list.filter((s) => s.owner_id === Number(qs.get('owner_id')));
      const q = (qs.get('search') || '').toLowerCase();
      if (q) list = list.filter((s) => (s.name + s.cuisine_or_category + s.area + (s.island || '')).toLowerCase().includes(q));
      list = list.map((s) => ({ ...s, item_count: db.items.filter((i) => i.store_id === s.id && i.in_stock).length }));
      return { stores: list };
    }
    if (path === '/api/stores' && method === 'POST') {
      const nextId = Math.max(0, ...db.stores.map((s) => s.id)) + 1;
      const store = {
        id: nextId, owner_id: Number(body.owner_id || currentUser?.id || 4), name: body.name,
        store_type: body.store_type || 'food', cuisine_or_category: body.cuisine_or_category || 'Island Specials',
        description: body.description || '', address: body.address || 'Main Jetty Road', area: body.area || 'Central',
        island: body.island || 'Kavaratti',
        rating: 4.6, rating_count: 10, prep_time_mins: Number(body.prep_time_mins || 20), cost_for_two: 350,
        is_pure_veg: 0, is_open: 1, is_featured: 1, is_approved: 1, commission_rate: Number(body.commission_rate || 0.16),
        banner_color: body.store_type === 'grocery' ? '#00A8B5' : '#0B3B66',
        image_emoji: body.store_type === 'grocery' ? '🛒' : '🍽️', offer_tag: 'NEW ISLAND PARTNER',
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
        island: body.island || q.store.island || 'Kavaratti',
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
        db.users.push({ id: uidNext, name: body.name, email: body.email, phone: body.phone, role: 'rider', avatar: '🛵', address: body.zone || 'Kavaratti', island: body.zone || 'Kavaratti', wallet_balance: 0, is_active: 1, created_at: nowIso() });
        const rider = { id: ridNext, user_id: uidNext, vehicle_type: body.vehicle_type || 'E-Scooter', vehicle_number: body.vehicle_number || 'LD-01-KC-2026', zone: body.zone || 'Kavaratti', is_online: 1, is_available: 1, is_approved: 1, rating: 4.8, total_deliveries: 0, earnings_today: 0, earnings_total: 0 };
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

  let _bootstrapped = false;
  let _bootstrapPromise = null;
  async function ensureBootstrapped() {
    if (_bootstrapped || !useLocalEngine) return;
    if (localStorage.getItem(DB_KEY)) {
      _bootstrapped = true;
      return;
    }
    if (!_bootstrapPromise) {
      _bootstrapPromise = pullFromGitHub(true).catch(() => {}).finally(() => { _bootstrapped = true; });
    }
    await _bootstrapPromise;
  }

  async function request(path, opts = {}) {
    if (useLocalEngine) {
      await ensureBootstrapped();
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
    let box = document.getElementById('kadal-toast-box');
    if (!box) {
      box = document.createElement('div');
      box.id = 'kadal-toast-box';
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

  function openAuthModal({ roleScope = 'default', defaultRole = 'customer', onSuccess = null } = {}) {
    const existing = document.getElementById('kadal-auth-modal-root');
    if (existing) existing.remove();
    const root = document.createElement('div');
    root.id = 'kadal-auth-modal-root';
    document.body.appendChild(root);

    let mode = 'signin';
    let selectedRole = defaultRole;

    function draw() {
      root.innerHTML = `
        <div class="modal-backdrop" onclick="if(event.target===this) document.getElementById('kadal-auth-modal-root').remove()">
          <div class="modal-panel" style="max-width:460px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
              <div style="display:flex;align-items:center;gap:10px;">
                <img src="./logo.png" alt="KadalCart" style="height:34px;background:#fff;padding:2px 6px;border-radius:8px;object-fit:contain;" />
                <strong style="font-size:16px;">${mode === 'signin' ? 'Sign In to KadalCart' : 'Create KadalCart Account'}</strong>
              </div>
              <button class="btn btn-outline btn-sm" onclick="document.getElementById('kadal-auth-modal-root').remove()">✕</button>
            </div>

            <div style="display:flex;gap:8px;margin-bottom:14px;">
              <button type="button" id="auth-tab-in" class="btn btn-sm ${mode === 'signin' ? 'btn-primary' : 'btn-outline'}" style="flex:1;">Sign In</button>
              <button type="button" id="auth-tab-up" class="btn btn-sm ${mode === 'signup' ? 'btn-primary' : 'btn-outline'}" style="flex:1;">New User Sign Up</button>
            </div>

            <form id="kadal-auth-form" style="display:flex;flex-direction:column;gap:10px;">
              ${mode === 'signup' ? `
                <div>
                  <label style="font-size:11px;font-weight:700;opacity:0.75;">ACCOUNT TYPE</label>
                  <select id="auth-role-sel" class="input" name="role">
                    <option value="customer" ${selectedRole === 'customer' ? 'selected' : ''}>🧑 Customer (Order Food & Grocery)</option>
                    <option value="partner" ${selectedRole === 'partner' ? 'selected' : ''}>🍽️ Hotel / Grocery Store Owner</option>
                    <option value="rider" ${selectedRole === 'rider' ? 'selected' : ''}>🛵 Delivery Boy / Rider</option>
                  </select>
                </div>
                <input class="input" name="name" placeholder="Full Name" required />
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <input class="input" name="phone" placeholder="Phone (+91-9447...)" required />
                  <select class="input" name="island">
                    ${LAKSHADWEEP_ISLANDS.map((isl) => `<option value="${esc(isl)}">🏝️ ${esc(isl)}</option>`).join('')}
                  </select>
                </div>
                <input class="input" name="address" placeholder="Address / Landmark (e.g. Lagoon Road, Jetty)" required />
                ${selectedRole === 'partner' ? `
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                    <input class="input" name="store_name" placeholder="Hotel / Store Name" required />
                    <select class="input" name="store_type">
                      <option value="food">🍽️ Food Hotel / Café</option>
                      <option value="grocery">🛒 Grocery Store</option>
                    </select>
                  </div>
                ` : ''}
                ${selectedRole === 'rider' ? `
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                    <input class="input" name="vehicle_type" value="Electric Scooter" placeholder="Vehicle Type" />
                    <input class="input" name="vehicle_number" placeholder="Plate (LD-01-EV-...)" required />
                  </div>
                ` : ''}
              ` : ''}
              <input class="input" type="email" name="email" placeholder="Email address" required />
              <input class="input" type="password" name="password" placeholder="Password" required />
              <button type="submit" class="btn btn-green" style="padding:11px;font-size:14px;">
                ${mode === 'signin' ? 'Sign In →' : 'Create Account & Sign In →'}
              </button>
              ${mode === 'signin' ? `<div style="font-size:11px;opacity:0.75;">Demo credentials: <code>customer@kadalcart.app</code> / <code>demo123</code> · Admin: <code>admin@kadalcart.app</code> / <code>admin123</code></div>` : ''}
            </form>
          </div>
        </div>
      `;

      document.getElementById('auth-tab-in').onclick = () => { mode = 'signin'; draw(); };
      document.getElementById('auth-tab-up').onclick = () => { mode = 'signup'; draw(); };
      const roleSel = document.getElementById('auth-role-sel');
      if (roleSel) {
        roleSel.onchange = (e) => { selectedRole = e.target.value; draw(); };
      }

      document.getElementById('kadal-auth-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const body = Object.fromEntries(new FormData(ev.target).entries());
        try {
          const endpoint = mode === 'signin' ? '/api/auth/login' : '/api/auth/register';
          const res = await request(endpoint, { method: 'POST', body, roleScope });
          setToken(roleScope, res.token);
          const me = await request('/api/auth/me', { roleScope });
          root.remove();
          toast(mode === 'signin' ? `Welcome back, ${me.user.name}!` : `Account created! Welcome, ${me.user.name}!`, 'success');
          if (onSuccess) onSuccess(me);
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    }
    draw();
  }

  function logout(roleScope) {
    setToken(roleScope, '');
  }

  return {
    LAKSHADWEEP_ISLANDS,
    request,
    ensureDemoSession,
    switchDemoAccount,
    openAuthModal,
    logout,
    getToken,
    setToken,
    connectEvents,
    githubSync: {
      getConfig: getGithubConfig,
      saveConfig: saveGithubConfig,
      pull: pullFromGitHub,
      push: pushToGitHub,
    },
    fmtMoney,
    fmtStatus,
    fmtTime,
    toast,
    esc,
  };
})();
