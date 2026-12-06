const CustomerApp = (() => {
  const ROLE_SCOPE = 'customer';
  const { LAKSHADWEEP_ISLANDS, request, ensureDemoSession, switchDemoAccount, openAuthModal, connectEvents, fmtMoney, fmtStatus, fmtTime, toast, esc } = window.KadalAPI;

  let state = {
    user: null,
    customers: [],
    island: 'All',
    mode: 'food',
    view: 'home',
    search: '',
    vegOnly: false,
    stores: [],
    activeStore: null,
    activeItems: [],
    promos: [],
    orders: [],
    cart: { storeId: null, storeName: '', storeType: 'food', items: {} },
    promoCode: '',
    tipAmount: 0,
    quote: null,
  };

  async function init() {
    const [me, demoAccs, promos] = await Promise.all([
      ensureDemoSession(ROLE_SCOPE, 'customer'),
      request('/api/demo-accounts'),
      request('/api/promos'),
    ]);
    state.user = me.user;
    state.customers = (demoAccs.accounts || []).filter((a) => a.role === 'customer');
    state.promos = promos.promos || [];
    renderAccountSwitcher();
    renderIslandSwitcher();

    await Promise.all([loadStores(), loadOrders()]);
    render();

    connectEvents((ev) => {
      if (['order_created', 'order_updated', 'catalog_updated', 'settings_updated'].includes(ev.type)) {
        loadStores();
        loadOrders();
        if (state.view === 'store' && state.activeStore) {
          openStore(state.activeStore.id, false);
        }
      }
    });
  }

  function renderAccountSwitcher() {
    const sel = document.getElementById('account-switcher');
    sel.innerHTML = state.customers
      .map((c) => `<option value="${c.id}" ${c.id === state.user?.id ? 'selected' : ''}>${esc(c.avatar)} ${esc(c.name)}</option>`)
      .join('');
  }

  function renderIslandSwitcher() {
    const sel = document.getElementById('island-switcher');
    const opts = ['All', ...LAKSHADWEEP_ISLANDS];
    sel.innerHTML = opts
      .map((isl) => `<option value="${esc(isl)}" ${state.island === isl ? 'selected' : ''}>🏝️ ${isl === 'All' ? 'All Lakshadweep' : `${esc(isl)} Island`}</option>`)
      .join('');
  }

  async function switchAccount(uid) {
    const me = await switchDemoAccount(ROLE_SCOPE, Number(uid));
    state.user = me.user;
    state.cart = { storeId: null, storeName: '', storeType: 'food', items: {} };
    await loadOrders();
    render();
    toast(`Switched to ${me.user.name}`, 'success');
  }

  function setIsland(isl) {
    state.island = isl;
    state.view = 'home';
    loadStores();
  }

  async function loadStores() {
    const q = new URLSearchParams({ type: state.mode });
    if (state.island && state.island !== 'All') q.set('island', state.island);
    if (state.search) q.set('search', state.search);
    if (state.vegOnly) q.set('veg', '1');
    const res = await request(`/api/stores?${q.toString()}`, { roleScope: ROLE_SCOPE });
    state.stores = res.stores || [];
    if (state.view === 'home') render();
  }

  async function loadOrders() {
    const res = await request('/api/orders', { roleScope: ROLE_SCOPE });
    state.orders = res.orders || [];
    const activeCount = state.orders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length;
    const badge = document.getElementById('active-order-count');
    badge.textContent = activeCount > 0 ? `(${activeCount})` : '';
    if (state.view === 'orders') render();
  }

  async function openStore(storeId, switchView = true) {
    const res = await request(`/api/stores/${storeId}`, { roleScope: ROLE_SCOPE });
    state.activeStore = res.store;
    state.activeItems = res.items || [];
    if (switchView) state.view = 'store';
    render();
  }

  function setMode(mode) {
    state.mode = mode;
    state.view = 'home';
    document.getElementById('mode-food').className = `mode-pill ${mode === 'food' ? 'active-food' : ''}`;
    document.getElementById('mode-grocery').className = `mode-pill ${mode === 'grocery' ? 'active-grocery' : ''}`;
    loadStores();
  }

  function addToCart(itemId) {
    const item = state.activeItems.find((i) => i.id === itemId);
    if (!item || !item.in_stock) return;
    if (state.cart.storeId && state.cart.storeId !== state.activeStore.id) {
      if (!confirm(`Replace your cart from "${state.cart.storeName}" with items from "${state.activeStore.name}"?`)) {
        return;
      }
      state.cart.items = {};
      state.promoCode = '';
    }
    state.cart.storeId = state.activeStore.id;
    state.cart.storeName = state.activeStore.name;
    state.cart.storeType = state.activeStore.store_type;
    const cur = state.cart.items[itemId]?.qty || 0;
    if (cur >= item.stock_qty) {
      toast('Maximum available stock reached', 'error');
      return;
    }
    state.cart.items[itemId] = { item, qty: cur + 1 };
    render();
  }

  function decFromCart(itemId) {
    const entry = state.cart.items[itemId];
    if (!entry) return;
    if (entry.qty <= 1) delete state.cart.items[itemId];
    else entry.qty -= 1;
    if (Object.keys(state.cart.items).length === 0) {
      state.cart.storeId = null;
      state.promoCode = '';
    }
    render();
  }

  function cartTotals() {
    const list = Object.values(state.cart.items);
    const count = list.reduce((a, b) => a + b.qty, 0);
    const subtotal = list.reduce((a, b) => a + b.item.price * b.qty, 0);
    return { list, count, subtotal };
  }

  async function openCheckoutModal() {
    const { list } = cartTotals();
    if (!list.length) return;
    try {
      const res = await request('/api/orders/quote', {
        method: 'POST',
        body: {
          store_id: state.cart.storeId,
          items: list.map((e) => ({ menu_item_id: e.item.id, quantity: e.qty })),
          promo_code: state.promoCode,
          tip_amount: state.tipAmount,
        },
        roleScope: ROLE_SCOPE,
      });
      state.quote = res.quote;
      renderCheckoutModal();
    } catch (err) {
      if (state.promoCode) {
        toast(err.message, 'error');
        state.promoCode = '';
        openCheckoutModal();
      } else {
        toast(err.message, 'error');
      }
    }
  }

  function renderCheckoutModal() {
    const q = state.quote;
    if (!q) return;
    const eligiblePromos = state.promos.filter((p) => p.applicable_type === 'all' || p.applicable_type === q.store.store_type);
    const defaultIsland = q.store.island || (state.island !== 'All' ? state.island : 'Kavaratti');

    document.getElementById('modal-root').innerHTML = `
      <div class="modal-backdrop" onclick="if(event.target===this) CustomerApp.closeModal()">
        <div class="modal-panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h3 style="margin:0;">🛒 Checkout · ${esc(q.store.name)} (${esc(q.store.island)})</h3>
            <button class="btn btn-outline btn-sm" onclick="CustomerApp.closeModal()">✕</button>
          </div>

          <div style="background:#f8fafc;border-radius:12px;padding:12px;margin-bottom:12px;">
            ${q.items.map((it) => `
              <div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;">
                <span>${it.quantity} × ${esc(it.item_name)}</span>
                <strong>${fmtMoney(it.line_total)}</strong>
              </div>
            `).join('')}
          </div>

          <div style="margin-bottom:12px;">
            <label style="font-size:12px;font-weight:700;color:var(--muted);">APPLY KADALCART COUPON</label>
            <div style="display:flex;gap:8px;margin-top:5px;">
              <input id="promo-input" class="input" value="${esc(state.promoCode)}" placeholder="Enter code e.g. KADAL50" />
              <button class="btn btn-dark btn-sm" onclick="CustomerApp.applyPromo(document.getElementById('promo-input').value)">Apply</button>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
              ${eligiblePromos.map((p) => `<button class="chip" onclick="CustomerApp.applyPromo('${esc(p.code)}')">🏷️ ${esc(p.code)}</button>`).join('')}
            </div>
            ${q.promo_message ? `<div style="font-size:12px;color:#15803d;font-weight:700;margin-top:5px;">✅ ${esc(q.promo_message)}</div>` : ''}
          </div>

          <div style="margin-bottom:12px;">
            <label style="font-size:12px;font-weight:700;color:var(--muted);">TIP YOUR ISLAND DELIVERY PARTNER</label>
            <div style="display:flex;gap:8px;margin-top:5px;">
              ${[0, 10, 20, 30, 50].map((t) => `<button class="chip ${state.tipAmount === t ? 'active' : ''}" onclick="CustomerApp.setTip(${t})">${t === 0 ? 'No Tip' : `₹${t}`}</button>`).join('')}
            </div>
          </div>

          <form onsubmit="CustomerApp.placeOrder(event)" style="display:flex;flex-direction:column;gap:10px;">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div>
                <label style="font-size:12px;font-weight:700;color:var(--muted);">LAKSHADWEEP ISLAND</label>
                <select class="input" name="island">
                  ${LAKSHADWEEP_ISLANDS.map((isl) => `<option value="${esc(isl)}" ${isl === defaultIsland ? 'selected' : ''}>${esc(isl)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label style="font-size:12px;font-weight:700;color:var(--muted);">PAYMENT METHOD</label>
                <select class="input" name="payment_method">
                  <option value="UPI">UPI (GPay / PhonePe)</option>
                  <option value="CARD">Credit / Debit Card</option>
                  <option value="WALLET">KadalCart Wallet</option>
                  <option value="COD">Cash on Delivery</option>
                </select>
              </div>
            </div>
            <div>
              <label style="font-size:12px;font-weight:700;color:var(--muted);">DELIVERY ADDRESS</label>
              <input class="input" name="delivery_address" value="${esc(state.user?.address || '')}" required />
            </div>
            <div>
              <label style="font-size:12px;font-weight:700;color:var(--muted);">DELIVERY NOTE</label>
              <input class="input" name="customer_note" placeholder="Near Jetty / Call on arrival" />
            </div>

            <div style="background:#f8fafc;border-radius:12px;padding:12px;font-size:13px;display:flex;flex-direction:column;gap:5px;">
              <div style="display:flex;justify-content:space-between;"><span>Item Total</span><span>${fmtMoney(q.subtotal)}</span></div>
              ${q.discount > 0 ? `<div style="display:flex;justify-content:space-between;color:#15803d;"><span>Promo Discount</span><span>-${fmtMoney(q.discount)}</span></div>` : ''}
              <div style="display:flex;justify-content:space-between;"><span>Delivery Fee ${q.surge_multiplier > 1 ? `(${q.surge_multiplier}x Surge)` : ''}</span><span>${q.delivery_fee === 0 ? '<strong style="color:#15803d;">FREE</strong>' : fmtMoney(q.delivery_fee)}</span></div>
              <div style="display:flex;justify-content:space-between;"><span>Platform Fee + GST</span><span>${fmtMoney(q.platform_fee + q.tax_amount)}</span></div>
              ${q.tip_amount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Rider Tip</span><span>${fmtMoney(q.tip_amount)}</span></div>` : ''}
              <hr style="border:0;border-top:1px solid var(--border);margin:4px 0;" />
              <div style="display:flex;justify-content:space-between;font-size:16px;font-weight:800;"><span>To Pay</span><span>${fmtMoney(q.total_amount)}</span></div>
            </div>

            <button type="submit" class="btn btn-green" style="padding:12px;font-size:15px;">✅ Pay & Place Order (${fmtMoney(q.total_amount)})</button>
          </form>
        </div>
      </div>
    `;
  }

  function render() {
    const main = document.getElementById('cust-main');
    if (state.view === 'home') main.innerHTML = renderHome();
    else if (state.view === 'store') main.innerHTML = renderStoreView();
    else if (state.view === 'orders') main.innerHTML = renderOrdersView();

    const { count, subtotal } = cartTotals();
    const fc = document.getElementById('floating-cart-root');
    if (count > 0) {
      fc.innerHTML = `
        <div class="floating-cart" onclick="CustomerApp.openCheckoutModal()">
          <div>
            <div style="font-weight:800;font-size:14px;">${count} item${count > 1 ? 's' : ''} | ${fmtMoney(subtotal)}</div>
            <div style="font-size:11px;opacity:0.9;">From ${esc(state.cart.storeName)}</div>
          </div>
          <div style="font-weight:800;font-size:14px;">View Cart & Pay →</div>
        </div>
      `;
    } else {
      fc.innerHTML = '';
    }
  }

  function renderHome() {
    const isFood = state.mode === 'food';
    const relevantPromos = state.promos.filter((p) => p.applicable_type === 'all' || p.applicable_type === state.mode);
    return `
      <section class="hero-banner ${isFood ? 'hero-food' : 'hero-grocery'}">
        <div>
          <div style="font-size:12px;font-weight:700;opacity:0.9;letter-spacing:0.06em;">
            ${isFood ? 'KADALCART LAKSHADWEEP FOOD DELIVERY' : 'KADALMART 12-MIN ISLAND GROCERY'}
          </div>
          <h1 style="margin:6px 0 8px;font-size:26px;font-weight:900;">
            ${isFood ? 'Fresh Island Tuna, Biryani & Coastal Grills' : 'Groceries, Coconuts & Essentials Across Lakshadweep'}
          </h1>
          <div style="font-size:13px;opacity:0.95;">Delivering to: <strong>${esc(state.user?.address || 'Kavaratti Island')}</strong></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${relevantPromos.map((p) => `
            <div style="background:rgba(255,255,255,0.18);padding:8px 12px;border-radius:12px;font-size:12px;">
              <strong>${esc(p.code)}</strong><div style="opacity:0.9;">${esc(p.title)}</div>
            </div>
          `).join('')}
        </div>
      </section>

      <div class="filter-bar">
        <input class="input" style="max-width:320px;" placeholder="${isFood ? 'Search island hotels, tuna biryani, dosa...' : 'Search coconut, milk, water, rice...'}"
          value="${esc(state.search)}" oninput="CustomerApp.onSearch(this.value)" />
        <button class="chip ${state.vegOnly ? 'active' : ''}" onclick="CustomerApp.toggleVeg()">🟢 Pure Veg</button>
        ${['All', 'Kavaratti', 'Agatti', 'Minicoy', 'Kadmat'].map((isl) => `
          <button class="chip ${state.island === isl ? 'active' : ''}" onclick="CustomerApp.setIsland('${isl}')">🏝️ ${isl}</button>
        `).join('')}
        <button class="chip" onclick="CustomerApp.setMode('${isFood ? 'grocery' : 'food'}')">Switch to ${isFood ? '🛒 Groceries' : '🍔 Food'}</button>
      </div>

      ${state.stores.length === 0 ? `
        <div class="card" style="margin:16px;padding:28px;text-align:center;">
          <div style="font-size:32px;margin-bottom:8px;">🏝️</div>
          <strong>No ${isFood ? 'restaurants' : 'grocery stores'} listed on ${esc(state.island)} yet.</strong>
          <div style="font-size:13px;color:var(--muted);margin:6px 0 14px;">Switch to "All Lakshadweep" or add a partner store for ${esc(state.island)} in the Full Control Admin Software!</div>
          <button class="btn btn-primary btn-sm" onclick="CustomerApp.setIsland('All')">Show All Lakshadweep Islands</button>
        </div>
      ` : `
        <div class="store-grid">
          ${state.stores.map((s) => `
            <div class="card store-card" onclick="CustomerApp.openStore(${s.id})">
              <div class="store-cover" style="background:linear-gradient(135deg, ${esc(s.banner_color)}, #0f172a);">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span style="background:rgba(0,0,0,0.45);padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;">${esc(s.offer_tag || 'ISLAND EXPRESS')}</span>
                  <span style="background:${s.is_open ? '#16a34a' : '#dc2626'};padding:3px 8px;border-radius:999px;font-size:10px;font-weight:700;">${s.is_open ? 'OPEN' : 'CLOSED'}</span>
                </div>
                <div style="font-weight:800;font-size:18px;max-width:78%;">${esc(s.name)}</div>
                <div class="store-emoji">${esc(s.image_emoji)}</div>
              </div>
              <div style="padding:14px;">
                <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:4px;">
                  <span>⭐ ${s.rating} (${s.rating_count}+)</span>
                  <span>⏱️ ${s.prep_time_mins} mins</span>
                </div>
                <div style="font-size:12px;color:var(--muted);margin-bottom:6px;">${esc(s.cuisine_or_category)}</div>
                <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);">
                  <span>🏝️ ${esc(s.island)} · ${esc(s.area)}</span>
                  <span>${s.store_type === 'food' ? `₹${s.cost_for_two} for two` : `${s.item_count} essentials`}</span>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    `;
  }

  function renderStoreView() {
    const s = state.activeStore;
    if (!s) return '';
    const categories = [...new Set(state.activeItems.map((i) => i.category))];
    return `
      <div style="padding:16px;">
        <button class="btn btn-outline btn-sm" onclick="CustomerApp.openView('home')" style="margin-bottom:12px;">← Back to Island Stores</button>
        <div class="card" style="padding:20px;margin-bottom:16px;background:linear-gradient(120deg, ${esc(s.banner_color)}18, #ffffff);">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
            <div>
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:32px;">${esc(s.image_emoji)}</span>
                <h2 style="margin:0;">${esc(s.name)}</h2>
                <span class="badge ${s.is_open ? 'badge-delivered' : 'badge-cancelled'}">${s.is_open ? 'Open Now' : 'Closed'}</span>
              </div>
              <div style="font-size:13px;color:var(--muted);margin-top:4px;">🏝️ ${esc(s.island)} · ${esc(s.cuisine_or_category)} · ${esc(s.address)}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:18px;font-weight:800;color:#15803d;">⭐ ${s.rating}</div>
              <div style="font-size:12px;color:var(--muted);">⏱️ ${s.prep_time_mins} mins · ${esc(s.offer_tag)}</div>
            </div>
          </div>
        </div>

        ${categories.map((cat) => `
          <div class="card" style="padding:16px;margin-bottom:14px;">
            <h3 style="margin:0 0 8px;font-size:16px;">${esc(cat)}</h3>
            ${state.activeItems.filter((i) => i.category === cat).map((item) => {
              const qty = state.cart.items[item.id]?.qty || 0;
              return `
                <div class="menu-item-row">
                  <div style="flex:1;">
                    <div style="display:flex;align-items:center;gap:7px;">
                      <span class="${item.is_veg ? 'veg-dot' : 'nonveg-dot'}"></span>
                      <strong style="font-size:15px;">${esc(item.image_emoji)} ${esc(item.name)}</strong>
                      ${item.is_bestseller ? '<span class="badge badge-preparing">★ Bestseller</span>' : ''}
                    </div>
                    <div style="font-size:14px;font-weight:700;margin-top:4px;">
                      ${fmtMoney(item.price)}
                      ${item.original_price ? `<span style="text-decoration:line-through;color:var(--muted);font-weight:400;font-size:12px;margin-left:5px;">${fmtMoney(item.original_price)}</span>` : ''}
                      <span style="font-size:11px;color:var(--muted);font-weight:500;"> · ${esc(item.unit)}</span>
                    </div>
                    <div style="font-size:12px;color:var(--muted);margin-top:3px;">${esc(item.description)}</div>
                    ${item.stock_qty <= 10 && item.in_stock ? `<div style="font-size:11px;color:#d97706;font-weight:700;">Only ${item.stock_qty} left!</div>` : ''}
                  </div>
                  <div>
                    ${!item.in_stock || !s.is_open ? `<button class="btn btn-outline btn-sm" disabled>${!s.is_open ? 'Closed' : 'Out of Stock'}</button>` : (
                      qty === 0
                        ? `<button class="btn btn-outline btn-sm" style="border-color:var(--kadal-green);color:var(--kadal-green);font-weight:800;padding:8px 18px;" onclick="CustomerApp.addToCart(${item.id})">+ ADD</button>`
                        : `<div class="qty-ctrl"><button onclick="CustomerApp.decFromCart(${item.id})">−</button><span>${qty}</span><button onclick="CustomerApp.addToCart(${item.id})">+</button></div>`
                    )}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderOrdersView() {
    const steps = ['placed', 'confirmed', 'preparing', 'ready_for_pickup', 'picked_up', 'delivered'];
    return `
      <div style="padding:16px;">
        <h2 style="margin:0 0 14px;">📦 My KadalCart Orders & Live Tracking</h2>
        ${state.orders.length === 0 ? '<div class="card" style="padding:24px;">No orders yet. Explore island food or groceries!</div>' : state.orders.map((o) => {
          const curIdx = steps.indexOf(o.status === 'rider_assigned' ? 'ready_for_pickup' : o.status);
          const isCancelled = o.status === 'cancelled';
          return `
            <div class="card" style="padding:18px;margin-bottom:14px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
                <div>
                  <strong style="font-size:16px;">${esc(o.store?.image_emoji)} ${esc(o.store?.name)}</strong>
                  <div style="font-size:12px;color:var(--muted);">${esc(o.order_code)} · 🏝️ ${esc(o.island || o.store?.island)} · ${fmtTime(o.created_at)} · ${esc(o.payment_method)}</div>
                </div>
                <div style="display:flex;align-items:center;gap:8px;">
                  <span class="badge badge-${esc(o.status)}">${esc(fmtStatus(o.status))}</span>
                  <strong style="font-size:16px;">${fmtMoney(o.total_amount)}</strong>
                </div>
              </div>

              ${!isCancelled ? `
                <div class="stepper">
                  ${steps.map((st, idx) => `
                    <div class="step-node ${idx <= curIdx ? 'done' : ''}">
                      <div class="step-dot">${idx <= curIdx ? '✓' : idx + 1}</div>
                      <div>${esc(fmtStatus(st))}</div>
                    </div>
                  `).join('')}
                </div>
              ` : `<div style="margin:10px 0;color:#b91c1c;font-size:13px;font-weight:600;">Cancelled: ${esc(o.cancel_reason || 'Cancelled')}</div>`}

              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;background:#f8fafc;padding:12px;border-radius:12px;font-size:13px;">
                <div>
                  <div><strong>Items:</strong> ${o.items.map((i) => `${i.quantity}× ${esc(i.item_name)}`).join(', ')}</div>
                  <div style="color:var(--muted);font-size:12px;margin-top:3px;">📍 ${esc(o.delivery_address)}</div>
                  ${o.rider ? `<div style="margin-top:4px;color:#0f172a;">🛵 Rider: <strong>${esc(o.rider.name)}</strong> (${esc(o.rider.vehicle_number)}) · ${esc(o.rider.phone)}</div>` : '<div style="margin-top:4px;color:var(--muted);">Waiting for island delivery rider assignment...</div>'}
                </div>
                <div style="text-align:right;">
                  ${o.status !== 'delivered' && !isCancelled ? `
                    <div style="background:#fef3c7;border:1px solid #f59e0b;padding:8px 12px;border-radius:10px;">
                      <div style="font-size:10px;font-weight:700;color:#92400e;">SHARE OTP WITH RIDER</div>
                      <div style="font-size:20px;font-weight:900;letter-spacing:3px;color:#78350f;">${esc(o.delivery_otp)}</div>
                    </div>
                  ` : ''}
                  ${o.status === 'delivered' && !o.rating_store ? `
                    <button class="btn btn-primary btn-sm" onclick="CustomerApp.rateOrder(${o.id})">⭐ Rate 5★</button>
                  ` : o.rating_store ? `<span style="color:#15803d;font-weight:700;">Rated ${o.rating_store}★</span>` : ''}
                  ${['placed', 'confirmed'].includes(o.status) ? `<button class="btn btn-danger btn-sm" style="margin-left:6px;" onclick="CustomerApp.cancelOrder(${o.id})">Cancel</button>` : ''}
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  return {
    init,
    setMode,
    setIsland,
    switchAccount,
    openAuth() {
      openAuthModal({
        roleScope: ROLE_SCOPE,
        defaultRole: 'customer',
        onSuccess: async (me) => {
          state.user = me.user;
          state.cart = { storeId: null, storeName: '', storeType: 'food', items: {} };
          const demoAccs = await request('/api/demo-accounts');
          state.customers = (demoAccs.accounts || []).filter((a) => a.role === 'customer');
          renderAccountSwitcher();
          await Promise.all([loadStores(), loadOrders()]);
          render();
        },
      });
    },
    openView(v) { state.view = v; render(); },
    onSearch(v) { state.search = v; loadStores(); },
    toggleVeg() { state.vegOnly = !state.vegOnly; loadStores(); },
    openStore,
    addToCart,
    decFromCart,
    openCheckoutModal,
    closeModal() { document.getElementById('modal-root').innerHTML = ''; },
    applyPromo(code) { state.promoCode = (code || '').trim().toUpperCase(); openCheckoutModal(); },
    setTip(t) { state.tipAmount = t; openCheckoutModal(); },
    async placeOrder(ev) {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const { list } = cartTotals();
      try {
        const res = await request('/api/orders', {
          method: 'POST',
          body: {
            store_id: state.cart.storeId,
            items: list.map((e) => ({ menu_item_id: e.item.id, quantity: e.qty })),
            promo_code: state.promoCode,
            tip_amount: state.tipAmount,
            island: fd.get('island'),
            delivery_address: fd.get('delivery_address'),
            payment_method: fd.get('payment_method'),
            customer_note: fd.get('customer_note'),
          },
          roleScope: ROLE_SCOPE,
        });
        state.cart = { storeId: null, storeName: '', storeType: 'food', items: {} };
        state.promoCode = '';
        state.tipAmount = 0;
        document.getElementById('modal-root').innerHTML = '';
        toast(`Order ${res.order.order_code} placed! OTP: ${res.order.delivery_otp}`, 'success');
        state.view = 'orders';
        await loadOrders();
        render();
      } catch (err) { toast(err.message, 'error'); }
    },
    async cancelOrder(orderId) {
      try {
        await request(`/api/orders/${orderId}/status`, {
          method: 'POST',
          body: { status: 'cancelled', note: 'Cancelled by customer' },
          roleScope: ROLE_SCOPE,
        });
        toast('Order cancelled & refunded', 'success');
        await loadOrders();
        render();
      } catch (err) { toast(err.message, 'error'); }
    },
    async rateOrder(orderId) {
      try {
        await request(`/api/orders/${orderId}/rate`, {
          method: 'POST',
          body: { rating_store: 5, rating_rider: 5 },
          roleScope: ROLE_SCOPE,
        });
        toast('Thanks for your 5★ rating!', 'success');
        await loadOrders();
        render();
      } catch (err) { toast(err.message, 'error'); }
    },
  };
})();

window.addEventListener('DOMContentLoaded', () => CustomerApp.init());
