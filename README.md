<p align="center">
  <img src="web/logo.png" alt="KadalCart Logo" width="240" />
</p>

# KadalCart — Swiggy + Zomato + Instamart Food & Grocery Delivery Platform

**Live Public Demo (GitHub Pages):**
- **4-Screen Live Suite:** https://protapi7.github.io/kadalcart/
- **Customer App (Food & Grocery):** https://protapi7.github.io/kadalcart/customer.html
- **Hotel & Store Owner App:** https://protapi7.github.io/kadalcart/partner.html
- **Delivery Boy App:** https://protapi7.github.io/kadalcart/rider.html
- **Full Control Admin Software:** https://protapi7.github.io/kadalcart/admin.html

A complete, multi-role Food & Grocery Delivery ecosystem built with:
1. **Backend API + SQLite Database + Real-Time SSE** (`backend/`)
2. **Full Control Super Admin Software** (`web/admin.html`)
3. **Interactive Web Apps (Customer, Hotel/Store Partner, Delivery Boy)** (`web/`)
4. **Android & iOS Native Mobile Apps (React Native + Expo)** (`mobile/apps/`)

---

## Quick Start (Runs Immediately with Python 3.15)

Start the backend + web suite:
```powershell
& "C:\Users\ACER\AppData\Local\Python\pythoncore-3.15-64\python.exe" backend/server.py
```
Or run `.\start.ps1`!

Once running, open:
- **4-Screen Live Suite (All Apps Side-by-Side):** `http://localhost:8080/`
- **Customer App (Food + Instamart Grocery):** `http://localhost:8080/customer`
- **Hotel & Grocery Owner App (Partner):** `http://localhost:8080/partner`
- **Delivery Boy App (Rider):** `http://localhost:8080/rider`
- **Your Full Control Software (Super Admin):** `http://localhost:8080/admin`

---

## Running the Android & iOS Mobile Apps (React Native + Expo)

Each mobile app is configured with Android (`package`) and iOS (`bundleIdentifier`) in `app.json`:
- `mobile/apps/customer-app` (`com.kadalcart.customer`)
- `mobile/apps/delivery-app` (`com.kadalcart.delivery`)
- `mobile/apps/partner-app` (`com.kadalcart.partner`)

Install Node.js LTS (v20+), then inside any app folder:
```bash
npm install
npx expo start        # Scan QR with Expo Go on Android or iOS
npx expo run:android  # Build native Android APK/dev build
npx expo run:ios      # Build native iOS app (macOS/EAS)
```
> Note: Android Emulator uses `http://10.0.2.2:8080` automatically; for a physical phone on Wi-Fi, point `DEFAULT_API` in `App.tsx` to your PC's local LAN IP.

---

## Demo Accounts
- **Super Admin (You):** `admin@kadalcart.app` / `admin123`
- **Customer:** `customer@kadalcart.app` / `demo123`
- **Hotel / Store Owner:** `hotel1@kadalcart.app` / `demo123` | Grocery Hub: `grocery@kadalcart.app` / `demo123`
- **Delivery Rider:** `rider1@kadalcart.app` / `demo123`
