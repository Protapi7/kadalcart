const PartnerApp = (() => {
  const ROLE_SCOPE = 'partner';
  const { request, ensureDemoSession, switchDemoAccount, openAuthModal, connectEvents, fmtMoney, fmtStatus, fmtTime, toast, esc } = window.KadalAPI;

  let state = {
    user: null,
    partners: [],
    stores: [],
    selectedStoreId: null,
    items: [],
    orders: [],
    tab: 'orders',
  };

  async function init() {
    const [me, demo] = await Promise.all([
      ensureDemoSession(ROLE_SCOPE, 'partner'),
      request('/api/demo-accounts'),
    ]);
    state.user = me.user;
    state.partners = (demo.accounts || []).filter((a) => a.role === 'partner');
    renderAccountSelector();
    await refreshAll();

    connectEvents((ev) => {
      if (['order_created', 'order_updated', 'catalog_updated'].includes(ev.type)) {
        refreshAll();
      }
    });
  }

  function renderAccountSelector() {
    const sel = document.getElementById('partner-account-sel');
    sel.innerHTML = state.partners
      .map((p) => `<option value="${p.id}" ${p.id === state.user?.id ? 'selected' : ''}>${esc(p.avatar)} ${esc(p.name)}</option>`)
      .join('');
  }

  async function switchPartner(uid) {
    const me = await switchDemoAccount(ROLE_SCOPE, Number(uid));
    state.user = me.user;
    state.selectedStoreId = null;
    await refreshAll();
    toast(`Switched to ${me.user.name}`, 'success');
  }

  async function refreshAll() {
    const [storesRes, ordersRes] = await Promise.all([
      request(`/api/stores?owner_id=${state.user.id}&include_all=1`, { roleScope: ROLE_SCOPE }),
      request('/api/orders', { roleScope: ROLE_SCOPE }),
    ]);
    state.stores = storesRes.stores || [];
    if (!state.selectedStoreId && state.stores.length) {
      state.selectedStoreId = state.stores[0].id;
    }
    state.orders = ordersRes.orders || [];

    if (state.selectedStoreId) {
      const detail = await request(`/api/stores/${state.selectedStoreId}`, { roleScope: ROLE_SCOPE });
      state.items = detail.items || [];
    } else {
      state.items = [];
    }

    const activeStore = state.stores.find((s) => s.id === state.selectedStoreId);
    const openBtn = document.getElementById('store-open-btn');
    if (activeStore) {
      openBtn.textContent = activeStore.is_open ? '🟢 Store OPEN' : '🔴 Store CLOSED';
      openBtn.className = `btn btn-sm ${activeStore.is_open ? 'btn-green' : 'btn-danger'}`;
    }

    const pendingCount = state.orders.filter((o) => ['placed', 'confirmed', 'preparing'].includes(o.status)).length;
    document.getElementById('new-orders-badge').textContent = pendingCount;
    render();
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tab-pill').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    render();
  }

  function render() {
    const root = document.getElementById('partner-content');
    const storeSelector = state.stores.length > 1 ? `
      <div class="card" style="padding:12px 16px;margin-bottom:14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <strong style="font-size:13px;">Managing Outlet:</strong>
        ${state.stores.map((s) => `
          <button class="btn btn-sm ${s.id === state.selectedStoreId ? 'btn-dark' : 'btn-outline'}" onclick="PartnerApp.selectStore(${s.id})">
            ${esc(s.image_emoji)} ${esc(s.name)}
          </button>
        `).join('')}
      </div>
    ` : '';

    if (state.tab === 'orders') root.innerHTML = storeSelector + renderOrdersTab();
    else if (state.tab === 'menu') root.innerHTML = storeSelector + renderMenuTab();
    else root.innerHTML = storeSelector + renderPayoutsTab();
  }

  function renderOrdersTab() {
    if (!state.orders.length) {
      return '<div class="card" style="padding:28px;text-align:center;color:var(--muted);">No orders received yet. Place an order in the Customer App!</div>';
    }
    return `
      <div class="order-grid">
        ${state.orders.map((o) => `
          <div class="card" style="padding:16px;display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <div>
                <strong style="font-size:15px;">${esc(o.order_code)}</strong>
                <div style="font-size:11px;color:var(--muted);">${esc(o.store?.name)} · ${fmtTime(o.created_at)}</div>
              </div>
              <span class="badge badge-${esc(o.status)}">${esc(fmtStatus(o.status))}</span>
            </div>
            <div style="background:#f8fafc;border-radius:10px;padding:10px;font-size:13px;">
              ${o.items.map((it) => `<div><strong>${it.quantity}×</strong> ${esc(it.item_name)}</div>`).join('')}
              ${o.customer_note ? `<div style="margin-top:6px;font-size:12px;color:#b45309;">📝 Note: ${esc(o.customer_note)}</div>` : ''}
            </div>
            <div style="display:flex;justify-content:space-between;font-size:13px;">
              <span>Customer: <strong>${esc(o.customer?.name)}</strong></span>
              <span>Net Payout: <strong style="color:#15803d;">${fmtMoney(o.store_payout)}</strong></span>
            </div>
            ${o.rider ? `<div style="font-size:12px;color:#0369a1;">🛵 Rider: ${esc(o.rider.name)} (${esc(o.rider.vehicle_number)})</div>` : ''}
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;">
              ${o.status === 'placed' ? `
                <button class="btn btn-green btn-sm" style="flex:1;" onclick="PartnerApp.setOrderStatus(${o.id}, 'confirmed')">✓ Accept Order</button>
                <button class="btn btn-danger btn-sm" onclick="PartnerApp.setOrderStatus(${o.id}, 'cancelled')">Reject</button>
              ` : ''}
              ${o.status === 'confirmed' ? `
                <button class="btn btn-primary btn-sm" style="flex:1;" onclick="PartnerApp.setOrderStatus(${o.id}, 'preparing')">🔥 Start Preparing</button>
              ` : ''}
              ${o.status === 'preparing' ? `
                <button class="btn btn-dark btn-sm" style="flex:1;" onclick="PartnerApp.setOrderStatus(${o.id}, 'ready_for_pickup')">📦 Mark Ready for Pickup</button>
              ` : ''}
              ${o.status === 'ready_for_pickup' ? `<span style="font-size:12px;color:#6d28d9;font-weight:700;">⏳ Waiting for delivery rider pickup...</span>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderMenuTab() {
    const activeStore = state.stores.find((s) => s.id === state.selectedStoreId);
    if (!activeStore) return '<div class="card" style="padding:20px;">No store selected.</div>';
    return `
      <div class="card" style="padding:18px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
          <h3 style="margin:0;">${esc(activeStore.image_emoji)} ${esc(activeStore.name)} — Menu & Stock (${state.items.length})</h3>
          <button class="btn btn-primary btn-sm" onclick="PartnerApp.openAddItemModal()">+ Add New Item</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;">
          ${state.items.map((it) => `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px;border:1px solid var(--border);border-radius:12px;flex-wrap:wrap;">
              <div style="display:flex;align-items:center;gap:10px;">
                <span class="${it.is_veg ? 'veg-dot' : 'nonveg-dot'}"></span>
                <div>
                  <strong>${esc(it.image_emoji)} ${esc(it.name)}</strong>
                  <div style="font-size:12px;color:var(--muted);">${esc(it.category)} · ${esc(it.unit)} · Stock: <strong>${it.stock_qty}</strong></div>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                <input type="number" class="input" style="width:90px;padding:6px 8px;" value="${it.price}"
                  onchange="PartnerApp.updateItem(${it.id}, { price: Number(this.value) })" />
                <button class="btn btn-sm ${it.in_stock ? 'btn-green' : 'btn-danger'}" onclick="PartnerApp.updateItem(${it.id}, { in_stock: ${!it.in_stock}, stock_qty: ${it.in_stock ? 0 : 50} })">
                  ${it.in_stock ? 'In Stock' : 'Out of Stock'}
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  function renderPayoutsTab() {
    const activeStore = state.stores.find((s) => s.id === state.selectedStoreId);
    const delivered = state.orders.filter((o) => o.status === 'delivered');
    const gross = delivered.reduce((a, b) => a + b.subtotal, 0);
    const net = delivered.reduce((a, b) => a + b.store_payout, 0);
    const comm = delivered.reduce((a, b) => a + b.commission_amount, 0);

    return `
      <div class="stat-row">
        <div class="card" style="padding:16px;"><div style="font-size:12px;color:var(--muted);">Delivered Orders</div><div style="font-size:24px;font-weight:800;">${delivered.length}</div></div>
        <div class="card" style="padding:16px;"><div style="font-size:12px;color:var(--muted);">Gross Sales</div><div style="font-size:24px;font-weight:800;">${fmtMoney(gross)}</div></div>
        <div class="card" style="padding:16px;"><div style="font-size:12px;color:var(--muted);">Platform Commission</div><div style="font-size:24px;font-weight:800;color:#dc2626;">-${fmtMoney(comm)}</div></div>
        <div class="card" style="padding:16px;"><div style="font-size:12px;color:var(--muted);">Net Store Earnings</div><div style="font-size:24px;font-weight:800;color:#15803d;">${fmtMoney(net)}</div></div>
      </div>
      ${activeStore ? `
        <div class="card" style="padding:18px;max-width:520px;">
          <h3 style="margin-top:0;">⏱️ Prep Time & Offer Banner</h3>
          <form onsubmit="PartnerApp.saveStorePrefs(event)" style="display:flex;flex-direction:column;gap:10px;">
            <label style="font-size:12px;color:var(--muted);">Estimated Prep Time (Minutes)</label>
            <input class="input" type="number" name="prep_time_mins" value="${activeStore.prep_time_mins}" />
            <label style="font-size:12px;color:var(--muted);">Store Offer Tagline</label>
            <input class="input" name="offer_tag" value="${esc(activeStore.offer_tag)}" />
            <button class="btn btn-primary" type="submit">Update Store Info</button>
          </form>
        </div>
      ` : ''}
    `;
  }

  return {
    init,
    switchPartner,
    openAuth() {
      openAuthModal({
        roleScope: ROLE_SCOPE,
        defaultRole: 'partner',
        onSuccess: async (me) => {
          state.user = me.user;
          state.selectedStoreId = null;
          const demo = await request('/api/demo-accounts');
          state.partners = (demo.accounts || []).filter((a) => a.role === 'partner');
          renderAccountSelector();
          await refreshAll();
        },
      });
    },
    setTab,
    async selectStore(id) { state.selectedStoreId = id; await refreshAll(); },
    async toggleStoreOpen() {
      const s = state.stores.find((x) => x.id === state.selectedStoreId);
      if (!s) return;
      await request(`/api/stores/${s.id}`, { method: 'PATCH', body: { is_open: !s.is_open }, roleScope: ROLE_SCOPE });
      toast(`Store marked ${!s.is_open ? 'OPEN' : 'CLOSED'}`, 'success');
      await refreshAll();
    },
    async setOrderStatus(orderId, status) {
      try {
        await request(`/api/orders/${orderId}/status`, { method: 'POST', body: { status }, roleScope: ROLE_SCOPE });
        toast(`Order updated: ${fmtStatus(status)}`, 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async updateItem(itemId, patch) {
      try {
        await request(`/api/items/${itemId}`, { method: 'PATCH', body: patch, roleScope: ROLE_SCOPE });
        toast('Item updated', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    openAddItemModal() {
      document.getElementById('modal-root').innerHTML = `
        <div class="modal-backdrop" onclick="if(event.target===this) this.remove()">
          <div class="modal-panel">
            <h3 style="margin-top:0;">Add Menu / Grocery Item</h3>
            <form onsubmit="PartnerApp.submitNewItem(event)" style="display:flex;flex-direction:column;gap:10px;">
              <input class="input" name="name" placeholder="Item Name" required />
              <input class="input" name="category" placeholder="Category (e.g. Biryani, Dairy)" required />
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <input class="input" type="number" name="price" placeholder="Price (₹)" required />
                <input class="input" type="number" name="stock_qty" value="50" placeholder="Stock Qty" />
              </div>
              <input class="input" name="unit" value="1 serving" placeholder="Unit (e.g. 500g, 1 Pack)" />
              <input class="input" name="description" placeholder="Short description" />
              <select class="input" name="is_veg">
                <option value="1">🟢 Pure Veg</option>
                <option value="0">🔺 Non-Veg</option>
              </select>
              <div style="display:flex;gap:8px;justify-content:flex-end;">
                <button type="button" class="btn btn-outline" onclick="document.getElementById('modal-root').innerHTML=''">Cancel</button>
                <button type="submit" class="btn btn-primary">Add Item</button>
              </div>
            </form>
          </div>
        </div>
      `;
    },
    async submitNewItem(ev) {
      ev.preventDefault();
      const body = Object.fromEntries(new FormData(ev.target).entries());
      body.price = Number(body.price);
      body.stock_qty = Number(body.stock_qty);
      body.is_veg = body.is_veg === '1';
      try {
        await request(`/api/stores/${state.selectedStoreId}/items`, { method: 'POST', body, roleScope: ROLE_SCOPE });
        document.getElementById('modal-root').innerHTML = '';
        toast('New item added!', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async saveStorePrefs(ev) {
      ev.preventDefault();
      const body = Object.fromEntries(new FormData(ev.target).entries());
      body.prep_time_mins = Number(body.prep_time_mins);
      await request(`/api/stores/${state.selectedStoreId}`, { method: 'PATCH', body, roleScope: ROLE_SCOPE });
      toast('Store preferences updated', 'success');
      await refreshAll();
    },
  };
})();

window.addEventListener('DOMContentLoaded', () => PartnerApp.init());
