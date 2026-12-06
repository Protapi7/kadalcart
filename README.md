<p align="center">
  <img src="web/logo.png" alt="KadalCart Logo" width="240" />
</p>

# KadalCart — Lakshadweep Islands Food & Grocery Delivery Platform

**Live Public Apps (GitHub Pages):**
- **4-Screen Live Suite:** https://protapi7.github.io/kadalcart/
- **Customer App (Food & Grocery):** https://protapi7.github.io/kadalcart/customer.html
- **Hotel & Store Owner App:** https://protapi7.github.io/kadalcart/partner.html
- **Delivery Boy App:** https://protapi7.github.io/kadalcart/rider.html
- **Full Control Admin Software:** https://protapi7.github.io/kadalcart/admin.html
- **iOS IPA / Android APK / Mobile Install Hub:** https://protapi7.github.io/kadalcart/install.html

Serving **Kavaratti, Agatti, Minicoy, Amini, Kadmat, Andrott, Kalpeni, Kiltan, Chetlat, and Bitra** with:
1. **Backend API + SQLite Database + Real-Time SSE** (`backend/`)
2. **Full Control Super Admin Software** (`web/admin.html`)
3. **Interactive Web & PWA Apps (Customer, Hotel/Store Partner, Delivery Boy)** (`web/`)
4. **Android APK & iOS IPA Native Mobile Apps (React Native + Expo + EAS)** (`mobile/apps/`)

---

## Quick Start (Runs Immediately with Python 3.15)

Start the backend + web suite:
```powershell
& "C:\Users\ACER\AppData\Local\Python\pythoncore-3.15-64\python.exe" backend/server.py
```
Or run `.\start.ps1`!

Once running, open:
- **4-Screen Live Suite:** `http://localhost:8080/`
- **Customer App:** `http://localhost:8080/customer`
- **Hotel & Grocery Owner App:** `http://localhost:8080/partner`
- **Delivery Boy App:** `http://localhost:8080/rider`
- **Your Full Control Software:** `http://localhost:8080/admin`
- **Mobile Installer (iOS & Android):** `http://localhost:8080/install`

---

## Building Android `.apk` & iOS `.ipa` Installers

Each mobile app includes `app.json` and `eas.json` configured for Android (`com.kadalcart.*`) and iOS (`com.kadalcart.*`):
- `mobile/apps/customer-app`
- `mobile/apps/delivery-app`
- `mobile/apps/partner-app`

```bash
cd mobile/apps/customer-app
npm install
npx eas build -p android --profile preview   # Generates downloadable .apk
npx eas build -p ios --profile preview       # Generates internal/TestFlight .ipa
```

---

## Demo Accounts
- **Super Admin (You):** `admin@kadalcart.app` / `admin123`
- **Customer (Kavaratti):** `customer@kadalcart.app` / `demo123`
- **Hotel Owner (Coral Lagoon):** `hotel1@kadalcart.app` / `demo123` | **KadalMart Grocery:** `grocery@kadalcart.app` / `demo123`
- **Delivery Rider:** `rider1@kadalcart.app` / `demo123`
