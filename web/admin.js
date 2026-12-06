const AdminApp = (() => {
  const ROLE_SCOPE = 'admin';
  const { LAKSHADWEEP_ISLANDS, request, ensureDemoSession, openAuthModal, connectEvents, githubSync, fmtMoney, fmtStatus, fmtTime, toast, esc } = window.KadalAPI;

  let state = {
    tab: 'overview',
    overview: null,
    orders: [],
    stores: [],
    riders: [],
    promos: [],
    users: [],
    settings: {},
    orderFilter: '',
  };

  const TAB_TITLES = {
    overview: 'Command Overview',
    orders: 'Live Orders & Dispatch Control',
    stores: 'Hotels & Grocery Stores Control',
    riders: 'Delivery Fleet Control',
    promos: 'Promo Codes & Offers Engine',
    users: 'Customers & Accounts CRM',
    settings: 'Full Platform Pricing & System Controls',
    github: 'GitHub Cloud Storage & Live Sync',
  };

  async function init() {
    const me = await ensureDemoSession(ROLE_SCOPE, 'admin');
    document.getElementById('admin-user-label').textContent = `Logged in as ${me.user.name} (${me.user.email})`;

    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.tab = btn.dataset.tab;
        document.getElementById('page-title').textContent = TAB_TITLES[state.tab] || 'Admin';
        render();
      });
    });

    await refreshAll();
    connectEvents((ev) => {
      if (['order_created', 'order_updated', 'catalog_updated', 'rider_updated', 'settings_updated'].includes(ev.type)) {
        refreshAll();
      }
    });
  }

  async function refreshAll() {
    try {
      const [ov, ord, st, rd, pr, us, cfg] = await Promise.all([
        request('/api/admin/overview', { roleScope: ROLE_SCOPE }),
        request('/api/orders', { roleScope: ROLE_SCOPE }),
        request('/api/stores?include_all=1', { roleScope: ROLE_SCOPE }),
        request('/api/riders', { roleScope: ROLE_SCOPE }),
        request('/api/promos?include_all=1', { roleScope: ROLE_SCOPE }),
        request('/api/admin/users', { roleScope: ROLE_SCOPE }),
        request('/api/settings', { roleScope: ROLE_SCOPE }),
      ]);
      state.overview = ov;
      state.orders = ord.orders || [];
      state.stores = st.stores || [];
      state.riders = rd.riders || [];
      state.promos = pr.promos || [];
      state.users = us.users || [];
      state.settings = cfg.settings || {};
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function render() {
    const root = document.getElementById('tab-content');
    if (state.tab === 'overview') root.innerHTML = renderOverview();
    else if (state.tab === 'orders') root.innerHTML = renderOrders();
    else if (state.tab === 'stores') root.innerHTML = renderStores();
    else if (state.tab === 'riders') root.innerHTML = renderRiders();
    else if (state.tab === 'promos') root.innerHTML = renderPromos();
    else if (state.tab === 'users') root.innerHTML = renderUsers();
    else if (state.tab === 'settings') root.innerHTML = renderSettings();
    else if (state.tab === 'github') root.innerHTML = renderGithubSync();
  }

  function renderOverview() {
    const k = state.overview?.kpis || {};
    const settlements = state.overview?.settlements || [];
    const activeOrders = state.orders.filter((o) => !['delivered', 'cancelled'].includes(o.status));
    return `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Gross Merchandise Value (GMV)</div>
          <div class="kpi-value">${fmtMoney(k.gmv)}</div>
          <div class="kpi-sub">Food ${fmtMoney(k.food_gmv)} · Grocery ${fmtMoney(k.grocery_gmv)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Your Net Commission Revenue</div>
          <div class="kpi-value" style="color:#34d399;">${fmtMoney(k.platform_revenue)}</div>
          <div class="kpi-sub">From ${k.delivered_orders || 0} completed orders</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Live Active Orders</div>
          <div class="kpi-value" style="color:#fb923c;">${k.active_orders || 0}</div>
          <div class="kpi-sub">${k.total_orders || 0} total orders · ${k.cancelled_orders || 0} cancelled</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Stores & Fleet Online</div>
          <div class="kpi-value">${k.open_stores || 0}/${k.total_stores || 0} · ${k.online_riders || 0}/${k.total_riders || 0}</div>
          <div class="kpi-sub">Open Stores · Online Riders</div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-title">
            <span>🔥 Active Orders Requiring Attention (${activeOrders.length})</span>
            <button class="btn btn-outline btn-sm" style="background:#1e293b;color:#fff;border-color:#334155;" onclick="AdminApp.goTab('orders')">Manage All</button>
          </div>
          ${activeOrders.length === 0 ? '<div style="color:#94a3b8;font-size:13px;">No active orders right now. Place one from the Customer App!</div>' : `
            <table>
              <thead><tr><th>Order</th><th>Store</th><th>Status</th><th>Rider</th><th>Total</th></tr></thead>
              <tbody>
                ${activeOrders.slice(0, 6).map((o) => `
                  <tr>
                    <td><strong>${esc(o.order_code)}</strong><div style="font-size:11px;color:#94a3b8;">${esc(o.customer?.name)}</div></td>
                    <td>${esc(o.store?.image_emoji)} ${esc(o.store?.name)}</td>
                    <td><span class="badge badge-${esc(o.status)}">${esc(fmtStatus(o.status))}</span></td>
                    <td>${o.rider ? esc(o.rider.name) : '<span style="color:#f87171;">Unassigned</span>'}</td>
                    <td>${fmtMoney(o.total_amount)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          `}
        </div>

        <div class="panel">
          <div class="panel-title"><span>💰 Store Settlements & Commission Ledger</span></div>
          <table>
            <thead><tr><th>Partner Store</th><th>Orders</th><th>Gross</th><th>Your Comm.</th><th>Net Payout</th></tr></thead>
            <tbody>
              ${settlements.map((s) => `
                <tr>
                  <td><strong>${esc(s.store_name)}</strong><div style="font-size:11px;color:#94a3b8;">${esc(s.store_type.toUpperCase())}</div></td>
                  <td>${s.delivered_count}</td>
                  <td>${fmtMoney(s.gross_sales)}</td>
                  <td style="color:#34d399;font-weight:700;">${fmtMoney(s.commission_earned)}</td>
                  <td>${fmtMoney(s.net_store_payout)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderOrders() {
    const filtered = state.orderFilter
      ? state.orders.filter((o) => o.status === state.orderFilter)
      : state.orders;

    const statuses = ['', 'placed', 'confirmed', 'preparing', 'ready_for_pickup', 'rider_assigned', 'picked_up', 'delivered', 'cancelled'];
    return `
      <div class="panel">
        <div class="panel-title">
          <span>All Platform Orders (${filtered.length})</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <select class="input" style="width:180px;" onchange="AdminApp.setOrderFilter(this.value)">
              ${statuses.map((s) => `<option value="${s}" ${state.orderFilter === s ? 'selected' : ''}>${s ? fmtStatus(s).toUpperCase() : 'ALL STATUSES'}</option>`).join('')}
            </select>
          </div>
        </div>
        <div style="overflow-x:auto;">
          <table>
            <thead>
              <tr>
                <th>Code & Time</th>
                <th>Customer & Address</th>
                <th>Store & Items</th>
                <th>Status</th>
                <th>Assigned Rider</th>
                <th>OTP</th>
                <th>Bill / Comm</th>
                <th>Admin Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map((o) => `
                <tr>
                  <td>
                    <strong>${esc(o.order_code)}</strong>
                    <div style="font-size:11px;color:#94a3b8;">${esc(o.order_type.toUpperCase())} · ${fmtTime(o.created_at)}</div>
                  </td>
                  <td>
                    <div>${esc(o.customer?.name)}</div>
                    <div style="font-size:11px;color:#94a3b8;max-width:190px;">${esc(o.delivery_address)}</div>
                  </td>
                  <td>
                    <div>${esc(o.store?.image_emoji)} ${esc(o.store?.name)}</div>
                    <div style="font-size:11px;color:#94a3b8;">${o.items.map((i) => `${i.quantity}x ${esc(i.item_name)}`).join(', ')}</div>
                  </td>
                  <td><span class="badge badge-${esc(o.status)}">${esc(fmtStatus(o.status))}</span></td>
                  <td>
                    <select class="input" style="width:145px;padding:5px 8px;" onchange="AdminApp.assignRider(${o.id}, this.value)">
                      <option value="">-- Unassigned --</option>
                      ${state.riders.map((r) => `<option value="${r.id}" ${o.rider_id === r.id ? 'selected' : ''}>${esc(r.name)} (${r.is_online ? 'ON' : 'OFF'})</option>`).join('')}
                    </select>
                  </td>
                  <td><code style="background:#1e293b;padding:3px 7px;border-radius:6px;color:#fbbf24;">${esc(o.delivery_otp)}</code></td>
                  <td>
                    <strong>${fmtMoney(o.total_amount)}</strong>
                    <div style="font-size:11px;color:#34d399;">Comm: ${fmtMoney(o.commission_amount)}</div>
                  </td>
                  <td>
                    <div style="display:flex;gap:5px;flex-wrap:wrap;">
                      <select class="input" style="width:130px;padding:5px 8px;" onchange="if(this.value) AdminApp.forceStatus(${o.id}, this.value)">
                        <option value="">Force status...</option>
                        ${['confirmed', 'preparing', 'ready_for_pickup', 'picked_up', 'delivered', 'cancelled'].map((st) => `<option value="${st}">${fmtStatus(st)}</option>`).join('')}
                      </select>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderStores() {
    return `
      <div class="panel">
        <div class="panel-title">
          <span>Hotels, Restaurants & Grocery Dark Stores (${state.stores.length})</span>
          <button class="btn btn-primary btn-sm" onclick="AdminApp.openAddStoreModal()">+ Add Store / Hotel</button>
        </div>
        <div style="overflow-x:auto;">
          <table>
            <thead>
              <tr><th>Store</th><th>Island & Area</th><th>Rating</th><th>Commission %</th><th>Open</th><th>Featured</th><th>Approved</th></tr>
            </thead>
            <tbody>
              ${state.stores.map((s) => `
                <tr>
                  <td>
                    <strong>${esc(s.image_emoji)} ${esc(s.name)}</strong>
                    <div style="font-size:11px;color:#94a3b8;">${esc(s.cuisine_or_category)} · ${s.item_count || 0} items</div>
                  </td>
                  <td><span class="badge ${s.store_type === 'grocery' ? 'badge-delivered' : 'badge-preparing'}">${esc(s.store_type)}</span> · 🏝️ ${esc(s.island || 'Kavaratti')} (${esc(s.area)})</td>
                  <td>⭐ ${s.rating} (${s.rating_count})</td>
                  <td>
                    <input type="number" step="1" min="0" max="50" class="input" style="width:74px;padding:5px 8px;" value="${Math.round(s.commission_rate * 100)}"
                      onchange="AdminApp.updateStore(${s.id}, { commission_rate: Number(this.value) / 100 })" /> %
                  </td>
                  <td>
                    <button class="btn btn-sm ${s.is_open ? 'btn-green' : 'btn-outline'}" onclick="AdminApp.updateStore(${s.id}, { is_open: ${!s.is_open} })">
                      ${s.is_open ? 'OPEN' : 'CLOSED'}
                    </button>
                  </td>
                  <td>
                    <button class="btn btn-sm ${s.is_featured ? 'btn-primary' : 'btn-outline'}" onclick="AdminApp.updateStore(${s.id}, { is_featured: ${!s.is_featured} })">
                      ${s.is_featured ? '⭐ Featured' : 'Standard'}
                    </button>
                  </td>
                  <td>
                    <button class="btn btn-sm ${s.is_approved ? 'btn-dark' : 'btn-danger'}" onclick="AdminApp.updateStore(${s.id}, { is_approved: ${!s.is_approved} })">
                      ${s.is_approved ? 'Approved' : 'Suspended'}
                    </button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderRiders() {
    return `
      <div class="panel">
        <div class="panel-title">
          <span>Delivery Boys / Rider Fleet (${state.riders.length})</span>
          <button class="btn btn-primary btn-sm" onclick="AdminApp.openAddRiderModal()">+ Onboard Rider</button>
        </div>
        <table>
          <thead><tr><th>Rider</th><th>Vehicle & Zone</th><th>Duty Status</th><th>Trips</th><th>Today</th><th>Total Earned</th><th>Approval</th></tr></thead>
          <tbody>
            ${state.riders.map((r) => `
              <tr>
                <td><strong>${esc(r.avatar)} ${esc(r.name)}</strong><div style="font-size:11px;color:#94a3b8;">${esc(r.phone)}</div></td>
                <td>${esc(r.vehicle_type)} (${esc(r.vehicle_number)}) · ${esc(r.zone)}</td>
                <td><span class="badge ${r.is_online ? 'badge-delivered' : 'badge-cancelled'}">${r.is_online ? 'Online' : 'Offline'}</span></td>
                <td>${r.total_deliveries} · ⭐ ${r.rating}</td>
                <td>${fmtMoney(r.earnings_today)}</td>
                <td>${fmtMoney(r.earnings_total)}</td>
                <td>
                  <button class="btn btn-sm ${r.is_approved ? 'btn-green' : 'btn-danger'}" onclick="AdminApp.toggleRiderApproved(${r.id}, ${!r.is_approved})">
                    ${r.is_approved ? 'Approved' : 'Suspended'}
                  </button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderPromos() {
    return `
      <div class="panel">
        <div class="panel-title">
          <span>Promo Codes & Discounts (${state.promos.length})</span>
          <button class="btn btn-primary btn-sm" onclick="AdminApp.openAddPromoModal()">+ Create Promo</button>
        </div>
        <table>
          <thead><tr><th>Code</th><th>Offer</th><th>Applies To</th><th>Min Order</th><th>Max Disc</th><th>Status</th></tr></thead>
          <tbody>
            ${state.promos.map((p) => `
              <tr>
                <td><code style="background:#1e293b;padding:4px 8px;border-radius:6px;color:#fb923c;font-weight:700;">${esc(p.code)}</code></td>
                <td>${esc(p.title)}</td>
                <td>${esc(p.applicable_type.toUpperCase())}</td>
                <td>${fmtMoney(p.min_order)}</td>
                <td>${fmtMoney(p.max_discount)}</td>
                <td>
                  <button class="btn btn-sm ${p.is_active ? 'btn-green' : 'btn-danger'}" onclick="AdminApp.togglePromo(${p.id}, ${!p.is_active})">
                    ${p.is_active ? 'Active' : 'Disabled'}
                  </button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderUsers() {
    return `
      <div class="panel">
        <div class="panel-title"><span>All Platform Accounts (${state.users.length})</span></div>
        <table>
          <thead><tr><th>Name</th><th>Email & Phone</th><th>Role</th><th>Address</th><th>Status</th></tr></thead>
          <tbody>
            ${state.users.map((u) => `
              <tr>
                <td><strong>${esc(u.avatar)} ${esc(u.name)}</strong></td>
                <td>${esc(u.email)}<div style="font-size:11px;color:#94a3b8;">${esc(u.phone)}</div></td>
                <td><span class="badge badge-confirmed">${esc(u.role)}</span></td>
                <td style="font-size:12px;color:#94a3b8;">${esc(u.address)}</td>
                <td>
                  ${u.role === 'admin' ? '<span class="badge badge-delivered">Owner</span>' : `
                    <button class="btn btn-sm ${u.is_active ? 'btn-green' : 'btn-danger'}" onclick="AdminApp.toggleUser(${u.id}, ${!u.is_active})">
                      ${u.is_active ? 'Active' : 'Suspended'}
                    </button>
                  `}
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderSettings() {
    const s = state.settings;
    return `
      <div class="panel" style="max-width:720px;">
        <div class="panel-title"><span>⚙️ Platform Pricing, Surge & Automation Controls</span></div>
        <form onsubmit="AdminApp.saveSettings(event)" style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">
          <div>
            <label style="font-size:12px;color:#94a3b8;">Platform Brand Name</label>
            <input class="input" name="platform_name" value="${esc(s.platform_name || 'KadalCart')}" />
          </div>
          <div>
            <label style="font-size:12px;color:#94a3b8;">Surge Multiplier (e.g. 1.0, 1.5)</label>
            <input class="input" type="number" step="0.1" name="surge_multiplier" value="${esc(s.surge_multiplier || '1.0')}" />
          </div>
          <div>
            <label style="font-size:12px;color:#94a3b8;">Base Delivery Fee (₹)</label>
            <input class="input" type="number" name="base_delivery_fee" value="${esc(s.base_delivery_fee || '30')}" />
          </div>
          <div>
            <label style="font-size:12px;color:#94a3b8;">Free Delivery Above (₹)</label>
            <input class="input" type="number" name="free_delivery_threshold" value="${esc(s.free_delivery_threshold || '499')}" />
          </div>
          <div>
            <label style="font-size:12px;color:#94a3b8;">Platform Handling Fee (₹)</label>
            <input class="input" type="number" name="platform_fee" value="${esc(s.platform_fee || '5')}" />
          </div>
          <div>
            <label style="font-size:12px;color:#94a3b8;">GST / Tax (%)</label>
            <input class="input" type="number" step="0.5" name="gst_percent" value="${esc(s.gst_percent || '5')}" />
          </div>
          <div>
            <label style="font-size:12px;color:#94a3b8;">Rider Base Payout Per Trip (₹)</label>
            <input class="input" type="number" name="rider_base_payout" value="${esc(s.rider_base_payout || '40')}" />
          </div>
          <div>
            <label style="font-size:12px;color:#94a3b8;">Auto-Assign Available Riders</label>
            <select class="input" name="auto_assign_riders">
              <option value="false" ${s.auto_assign_riders !== 'true' ? 'selected' : ''}>Manual / Rider Claim</option>
              <option value="true" ${s.auto_assign_riders === 'true' ? 'selected' : ''}>Auto-Assign Immediately</option>
            </select>
          </div>
          <div style="grid-column:span 2;">
            <label style="font-size:12px;color:#94a3b8;">Emergency Maintenance Mode</label>
            <select class="input" name="maintenance_mode">
              <option value="false" ${s.maintenance_mode !== 'true' ? 'selected' : ''}>OFF — Accepting Live Customer Orders</option>
              <option value="true" ${s.maintenance_mode === 'true' ? 'selected' : ''}>ON — Pause All New Orders</option>
            </select>
          </div>
          <div style="grid-column:span 2;margin-top:6px;">
            <button type="submit" class="btn btn-primary">💾 Save Full Control Settings</button>
          </div>
        </form>
      </div>
    `;
  }

  function renderGithubSync() {
    const cfg = githubSync.getConfig();
    return `
      <div class="panel" style="max-width:760px;">
        <div class="panel-title">
          <span>☁️ Store Everything Live in Your GitHub Repository</span>
          <span class="badge ${cfg.token ? 'badge-delivered' : 'badge-placed'}">${cfg.token ? 'Connected' : 'Token Needed to Push'}</span>
        </div>
        <p style="font-size:13px;color:#94a3b8;margin-top:0;">
          All new users, hotels/grocery stores, menu items, delivery riders, orders, and pricing settings can be stored directly inside
          <code>${esc(cfg.repo)}/${esc(cfg.path)}</code> so every live visitor reads your latest data automatically.
          Your GitHub token is stored <strong>only in this browser's localStorage</strong> and is never committed to code.
        </p>

        <form onsubmit="AdminApp.saveGithubConfig(event)" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px;">
          <div>
            <label style="font-size:12px;color:#94a3b8;">GitHub Repository (owner/repo)</label>
            <input class="input" name="repo" value="${esc(cfg.repo)}" required />
          </div>
          <div>
            <label style="font-size:12px;color:#94a3b8;">Branch</label>
            <input class="input" name="branch" value="${esc(cfg.branch)}" required />
          </div>
          <div>
            <label style="font-size:12px;color:#94a3b8;">Database JSON File Path</label>
            <input class="input" name="path" value="${esc(cfg.path)}" required />
          </div>
          <div>
            <label style="font-size:12px;color:#94a3b8;">Auto-Save on Every Change</label>
            <select class="input" name="autoSync">
              <option value="true" ${cfg.autoSync ? 'selected' : ''}>ON — Auto-commit changes to GitHub</option>
              <option value="false" ${!cfg.autoSync ? 'selected' : ''}>OFF — Manual Push Only</option>
            </select>
          </div>
          <div style="grid-column:span 2;">
            <label style="font-size:12px;color:#94a3b8;">GitHub Fine-Grained Token (Contents: Read & Write on ${esc(cfg.repo)})</label>
            <input class="input" type="password" name="token" value="${esc(cfg.token)}" placeholder="github_pat_... (stored locally in your browser only)" />
          </div>
          <div style="grid-column:span 2;display:flex;gap:8px;flex-wrap:wrap;">
            <button type="submit" class="btn btn-primary">💾 Save Sync Settings</button>
            <button type="button" class="btn btn-green" onclick="AdminApp.pushGithubNow()">⬆️ Push All Data to GitHub Now</button>
            <button type="button" class="btn btn-aqua" onclick="AdminApp.pullGithubNow()">⬇️ Pull Live Data from GitHub</button>
            <button type="button" class="btn btn-outline" style="background:#1e293b;color:#fff;border-color:#334155;" onclick="AdminApp.downloadBackup()">📦 Download JSON Backup</button>
          </div>
        </form>

        <div style="background:#0f172a;border:1px solid #1e293b;border-radius:12px;padding:12px;font-size:12px;color:#cbd5e1;">
          <div><strong>Last Synced:</strong> ${cfg.lastSyncAt ? esc(cfg.lastSyncAt) : 'Not synced from this browser yet'}</div>
          ${cfg.lastError ? `<div style="color:#f87171;margin-top:4px;"><strong>Last Error:</strong> ${esc(cfg.lastError)}</div>` : ''}
          <div style="margin-top:6px;color:#94a3b8;">
            <strong>How to get a safe token:</strong> GitHub → Settings → Developer settings → Fine-grained tokens → Select only <code>Protapi7/kadalcart</code> → Repository permissions → <strong>Contents: Read and write</strong>.
          </div>
        </div>
      </div>
    `;
  }

  function openModal(html) {
    document.getElementById('modal-root').innerHTML = `<div class="modal-backdrop" onclick="if(event.target===this) AdminApp.closeModal()"><div class="modal-panel">${html}</div></div>`;
  }
  function closeModal() {
    document.getElementById('modal-root').innerHTML = '';
  }

  function openAddStoreModal() {
    const partners = state.users.filter((u) => u.role === 'partner');
    openModal(`
      <h3 style="margin-top:0;">Add Hotel / Restaurant / Grocery Store</h3>
      <form onsubmit="AdminApp.submitNewStore(event)" style="display:flex;flex-direction:column;gap:10px;">
        <input class="input" name="name" placeholder="Store Name (e.g. Bombay Biryani House)" required />
        <select class="input" name="store_type">
          <option value="food">🍽️ Food Restaurant / Hotel</option>
          <option value="grocery">🛒 Grocery Dark Store / Mart</option>
        </select>
        <select class="input" name="owner_id">
          ${partners.map((p) => `<option value="${p.id}">${esc(p.name)} (${esc(p.email)})</option>`).join('')}
        </select>
        <input class="input" name="cuisine_or_category" placeholder="Cuisines / Categories" required />
        <select class="input" name="island">
          ${LAKSHADWEEP_ISLANDS.map((isl) => `<option value="${esc(isl)}">🏝️ ${esc(isl)} Island</option>`).join('')}
        </select>
        <input class="input" name="area" placeholder="Locality / Jetty (e.g. Lagoon Beach Road)" required />
        <input class="input" name="address" placeholder="Full Street Address" required />
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <input class="input" type="number" name="prep_time_mins" value="20" placeholder="Prep mins" />
          <input class="input" type="number" step="0.01" name="commission_rate" value="0.18" placeholder="Commission (0.18)" />
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
          <button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Create Store</button>
        </div>
      </form>
    `);
  }

  function openAddRiderModal() {
    openModal(`
      <h3 style="margin-top:0;">Onboard New Delivery Rider</h3>
      <form onsubmit="AdminApp.submitNewRider(event)" style="display:flex;flex-direction:column;gap:10px;">
        <input class="input" name="name" placeholder="Full Name" required />
        <input class="input" type="email" name="email" placeholder="Email" required />
        <input class="input" name="phone" placeholder="Phone (+91-9447...)" required />
        <input class="input" name="vehicle_type" value="Electric Scooter" placeholder="Vehicle Type" />
        <input class="input" name="vehicle_number" placeholder="Plate Number (e.g. LD-01-EV-7777)" required />
        <select class="input" name="zone">
          ${LAKSHADWEEP_ISLANDS.map((isl) => `<option value="${esc(isl)}">🏝️ ${esc(isl)} Island Hub</option>`).join('')}
        </select>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
          <button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Add Rider</button>
        </div>
      </form>
    `);
  }

  function openAddPromoModal() {
    openModal(`
      <h3 style="margin-top:0;">Create New Promo Code</h3>
      <form onsubmit="AdminApp.submitNewPromo(event)" style="display:flex;flex-direction:column;gap:10px;">
        <input class="input" name="code" placeholder="Code (e.g. FESTIVE60)" required />
        <input class="input" name="title" placeholder="Description (e.g. Flat ₹60 OFF)" required />
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <select class="input" name="discount_type">
            <option value="flat">Flat ₹ Discount</option>
            <option value="percent">Percent % Discount</option>
          </select>
          <input class="input" type="number" name="discount_value" value="60" required />
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <input class="input" type="number" name="min_order" value="199" placeholder="Min Order" />
          <input class="input" type="number" name="max_discount" value="150" placeholder="Max Discount" />
        </div>
        <select class="input" name="applicable_type">
          <option value="all">All (Food & Grocery)</option>
          <option value="food">Food Only</option>
          <option value="grocery">Grocery Only</option>
        </select>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
          <button type="button" class="btn btn-outline" onclick="AdminApp.closeModal()">Cancel</button>
          <button type="submit" class="btn btn-primary">Create Promo</button>
        </div>
      </form>
    `);
  }

  return {
    init,
    refreshAll,
    openAuth() {
      openAuthModal({
        roleScope: ROLE_SCOPE,
        defaultRole: 'customer',
        onSuccess: async (me) => {
          document.getElementById('admin-user-label').textContent = `Logged in as ${me.user.name} (${me.user.email})`;
          await refreshAll();
        },
      });
    },
    saveGithubConfig(ev) {
      ev.preventDefault();
      const fd = Object.fromEntries(new FormData(ev.target).entries());
      githubSync.saveConfig({
        repo: fd.repo.trim(),
        branch: fd.branch.trim(),
        path: fd.path.trim(),
        autoSync: fd.autoSync === 'true',
        token: fd.token.trim(),
      });
      toast('GitHub Cloud Sync settings saved locally', 'success');
      render();
    },
    async pushGithubNow() {
      try {
        await githubSync.push('Manual full database sync from KadalCart Admin');
        render();
      } catch (e) { toast(e.message, 'error'); }
    },
    async pullGithubNow() {
      try {
        await githubSync.pull();
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    downloadBackup() {
      const data = localStorage.getItem('kadalcart_lakshadweep_db_v2') || JSON.stringify({ stores: state.stores, users: state.users, orders: state.orders, promos: state.promos, settings: state.settings }, null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `kadalcart-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    },
    goTab(t) {
      document.querySelector(`.nav-btn[data-tab="${t}"]`)?.click();
    },
    setOrderFilter(v) { state.orderFilter = v; render(); },
    async assignRider(orderId, riderId) {
      if (!riderId) return;
      try {
        await request(`/api/orders/${orderId}/assign-rider`, { method: 'POST', body: { rider_id: Number(riderId) }, roleScope: ROLE_SCOPE });
        toast('Rider assigned successfully', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async forceStatus(orderId, status) {
      try {
        await request(`/api/orders/${orderId}/status`, { method: 'POST', body: { status, note: `Admin override to ${status}` }, roleScope: ROLE_SCOPE });
        toast(`Order updated to ${status}`, 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async updateStore(storeId, patch) {
      try {
        await request(`/api/stores/${storeId}`, { method: 'PATCH', body: patch, roleScope: ROLE_SCOPE });
        toast('Store updated', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async toggleRiderApproved(riderId, approved) {
      try {
        await request(`/api/riders/${riderId}`, { method: 'PATCH', body: { is_approved: approved }, roleScope: ROLE_SCOPE });
        toast('Rider status updated', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async togglePromo(promoId, active) {
      try {
        await request(`/api/promos/${promoId}`, { method: 'PATCH', body: { is_active: active }, roleScope: ROLE_SCOPE });
        toast('Promo updated', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async toggleUser(userId, active) {
      try {
        await request(`/api/admin/users/${userId}`, { method: 'PATCH', body: { is_active: active }, roleScope: ROLE_SCOPE });
        toast('Account updated', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async saveSettings(ev) {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      const body = Object.fromEntries(fd.entries());
      try {
        await request('/api/settings', { method: 'PATCH', body, roleScope: ROLE_SCOPE });
        toast('Platform settings saved & applied live!', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    openAddStoreModal,
    openAddRiderModal,
    openAddPromoModal,
    closeModal,
    async submitNewStore(ev) {
      ev.preventDefault();
      const body = Object.fromEntries(new FormData(ev.target).entries());
      body.owner_id = Number(body.owner_id);
      body.prep_time_mins = Number(body.prep_time_mins);
      body.commission_rate = Number(body.commission_rate);
      try {
        await request('/api/stores', { method: 'POST', body, roleScope: ROLE_SCOPE });
        closeModal();
        toast('New store added!', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async submitNewRider(ev) {
      ev.preventDefault();
      const body = Object.fromEntries(new FormData(ev.target).entries());
      try {
        await request('/api/riders', { method: 'POST', body, roleScope: ROLE_SCOPE });
        closeModal();
        toast('New rider onboarded!', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async submitNewPromo(ev) {
      ev.preventDefault();
      const body = Object.fromEntries(new FormData(ev.target).entries());
      try {
        await request('/api/promos', { method: 'POST', body, roleScope: ROLE_SCOPE });
        closeModal();
        toast('Promo created!', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
  };
})();

window.addEventListener('DOMContentLoaded', () => AdminApp.init());
