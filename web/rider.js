const RiderApp = (() => {
  const ROLE_SCOPE = 'rider';
  const { request, ensureDemoSession, switchDemoAccount, openAuthModal, connectEvents, fmtMoney, fmtStatus, fmtTime, toast, esc } = window.KadalAPI;

  let state = {
    user: null,
    rider: null,
    riders: [],
    myOrders: [],
    availableOrders: [],
  };

  async function init() {
    const [me, demo] = await Promise.all([
      ensureDemoSession(ROLE_SCOPE, 'rider'),
      request('/api/demo-accounts'),
    ]);
    state.user = me.user;
    state.rider = me.rider;
    state.riders = (demo.accounts || []).filter((a) => a.role === 'rider');
    renderAccountSelector();
    await refreshAll();

    connectEvents((ev) => {
      if (['order_created', 'order_updated', 'rider_updated'].includes(ev.type)) {
        refreshAll();
      }
    });
  }

  function renderAccountSelector() {
    const sel = document.getElementById('rider-account-sel');
    sel.innerHTML = state.riders
      .map((r) => `<option value="${r.id}" ${r.id === state.user?.id ? 'selected' : ''}>${esc(r.avatar)} ${esc(r.name)}</option>`)
      .join('');
  }

  async function switchRider(uid) {
    const me = await switchDemoAccount(ROLE_SCOPE, Number(uid));
    state.user = me.user;
    state.rider = me.rider;
    await refreshAll();
    toast(`Switched to ${me.user.name}`, 'success');
  }

  async function refreshAll() {
    const [meRes, ordRes] = await Promise.all([
      request('/api/auth/me', { roleScope: ROLE_SCOPE }),
      request('/api/orders', { roleScope: ROLE_SCOPE }),
    ]);
    state.user = meRes.user;
    state.rider = meRes.rider;
    state.myOrders = ordRes.orders || [];
    state.availableOrders = ordRes.available_orders || [];

    const dutyBtn = document.getElementById('duty-btn');
    if (state.rider) {
      dutyBtn.textContent = state.rider.is_online ? '🟢 ON DUTY' : '🔴 OFFLINE';
      dutyBtn.className = `btn btn-sm ${state.rider.is_online ? 'btn-green' : 'btn-danger'}`;
    }
    render();
  }

  function render() {
    const r = state.rider || {};
    const activeTrips = state.myOrders.filter((o) => !['delivered', 'cancelled'].includes(o.status));
    const completedTrips = state.myOrders.filter((o) => o.status === 'delivered');

    document.getElementById('rider-content').innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:16px;">
        <div class="card" style="padding:14px;"><div style="font-size:11px;color:#94a3b8;">TODAY'S EARNINGS</div><div style="font-size:22px;font-weight:800;color:#34d399;">${fmtMoney(r.earnings_today)}</div></div>
        <div class="card" style="padding:14px;"><div style="font-size:11px;color:#94a3b8;">TOTAL LIFETIME</div><div style="font-size:22px;font-weight:800;">${fmtMoney(r.earnings_total)}</div></div>
        <div class="card" style="padding:14px;"><div style="font-size:11px;color:#94a3b8;">TRIPS & RATING</div><div style="font-size:22px;font-weight:800;">${r.total_deliveries || 0} · ⭐${r.rating || 4.8}</div></div>
      </div>

      ${activeTrips.length ? `
        <div class="card" style="padding:16px;margin-bottom:16px;border:1.5px solid #fc8019;">
          <h3 style="margin:0 0 12px;color:#fb923c;">🚀 Active Delivery Assignment</h3>
          ${activeTrips.map((o) => `
            <div style="background:#0f172a;border-radius:12px;padding:14px;margin-bottom:10px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <strong>${esc(o.order_code)} · ${esc(o.store?.image_emoji)} ${esc(o.store?.name)}</strong>
                <span class="badge badge-${esc(o.status)}">${esc(fmtStatus(o.status))}</span>
              </div>
              <div style="font-size:13px;color:#cbd5e1;margin-bottom:6px;">
                <div><strong>Pickup:</strong> ${esc(o.store?.address)} (${esc(o.store?.area)})</div>
                <div><strong>Dropoff:</strong> ${esc(o.customer?.name)} (${esc(o.customer?.phone)}) — ${esc(o.delivery_address)}</div>
                <div style="color:#34d399;margin-top:4px;"><strong>Your Payout:</strong> ${fmtMoney(o.rider_payout)} (incl. ${fmtMoney(o.tip_amount)} tip)</div>
              </div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px;">
                ${o.status !== 'picked_up' ? `
                  <button class="btn btn-primary btn-sm" onclick="RiderApp.markPickedUp(${o.id})">📦 Confirm Picked Up from Store</button>
                ` : `
                  <input id="otp-${o.id}" class="input" style="width:150px;" maxlength="4" placeholder="Customer 4-digit OTP" />
                  <button class="btn btn-green btn-sm" onclick="RiderApp.markDelivered(${o.id})">✅ Verify OTP & Deliver</button>
                `}
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div class="card" style="padding:16px;margin-bottom:16px;">
        <h3 style="margin:0 0 12px;">📡 Available Nearby Orders (${state.availableOrders.length})</h3>
        ${!r.is_online ? '<div style="color:#f87171;font-size:13px;">You are currently OFFLINE. Switch ON DUTY above to claim new deliveries.</div>' : (
          state.availableOrders.length === 0 ? '<div style="color:#94a3b8;font-size:13px;">No unassigned orders ready yet. When a Hotel/Store accepts an order, it appears here!</div>' :
          state.availableOrders.map((o) => `
            <div style="background:#0f172a;border-radius:12px;padding:14px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
              <div>
                <strong>${esc(o.order_code)} · ${esc(o.store?.image_emoji)} ${esc(o.store?.name)}</strong>
                <div style="font-size:12px;color:#94a3b8;">📍 ${esc(o.store?.area)} → ${esc(o.delivery_address)}</div>
                <div style="font-size:12px;color:#34d399;font-weight:700;">Earn ${fmtMoney(o.rider_payout)} · ${o.items.length} items</div>
              </div>
              <button class="btn btn-green btn-sm" onclick="RiderApp.claimOrder(${o.id})">Accept Delivery →</button>
            </div>
          `).join('')
        )}
      </div>

      <div class="card" style="padding:16px;">
        <h3 style="margin:0 0 10px;">📜 Recent Completed Trips (${completedTrips.length})</h3>
        ${completedTrips.slice(0, 6).map((o) => `
          <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid #334155;font-size:13px;">
            <span>${esc(o.order_code)} · ${esc(o.store?.name)} · ${fmtTime(o.updated_at)}</span>
            <strong style="color:#34d399;">+${fmtMoney(o.rider_payout)}</strong>
          </div>
        `).join('') || '<div style="color:#94a3b8;font-size:13px;">No completed trips yet.</div>'}
      </div>
    `;
  }

  return {
    init,
    switchRider,
    openAuth() {
      openAuthModal({
        roleScope: ROLE_SCOPE,
        defaultRole: 'rider',
        onSuccess: async (me) => {
          state.user = me.user;
          state.rider = me.rider;
          const demo = await request('/api/demo-accounts');
          state.riders = (demo.accounts || []).filter((a) => a.role === 'rider');
          renderAccountSelector();
          await refreshAll();
        },
      });
    },
    async toggleDuty() {
      if (!state.rider) return;
      await request(`/api/riders/${state.rider.id}`, {
        method: 'PATCH',
        body: { is_online: !state.rider.is_online },
        roleScope: ROLE_SCOPE,
      });
      toast(`You are now ${!state.rider.is_online ? 'ON DUTY' : 'OFFLINE'}`, 'success');
      await refreshAll();
    },
    async claimOrder(orderId) {
      try {
        await request(`/api/orders/${orderId}/claim`, { method: 'POST', roleScope: ROLE_SCOPE });
        toast('Delivery accepted! Head to pickup location.', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async markPickedUp(orderId) {
      try {
        await request(`/api/orders/${orderId}/status`, {
          method: 'POST',
          body: { status: 'picked_up', note: 'Rider picked up order' },
          roleScope: ROLE_SCOPE,
        });
        toast('Marked Picked Up! Ask customer for 4-digit OTP at doorstep.', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
    async markDelivered(orderId) {
      const otp = (document.getElementById(`otp-${orderId}`)?.value || '').trim();
      if (!otp) { toast('Enter customer 4-digit Delivery OTP', 'error'); return; }
      try {
        await request(`/api/orders/${orderId}/status`, {
          method: 'POST',
          body: { status: 'delivered', otp, note: `Delivered with OTP ${otp}` },
          roleScope: ROLE_SCOPE,
        });
        toast('Delivery completed & earnings credited!', 'success');
        await refreshAll();
      } catch (e) { toast(e.message, 'error'); }
    },
  };
})();

window.addEventListener('DOMContentLoaded', () => RiderApp.init());
