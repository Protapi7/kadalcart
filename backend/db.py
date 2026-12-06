"""
SQLite database schema, connection helper, and realistic seed data
for KadalCart (Food & Grocery Delivery Platform).
"""

import hashlib
import json
import os
import sqlite3
import threading
from datetime import datetime, timedelta

DB_PATH = os.environ.get(
    "KADALCART_DB_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "kadalcart.db"),
)

_DB_LOCK = threading.RLock()


def hash_password(password: str) -> str:
    salt = "kadalcart_v1_salt"
    return hashlib.sha256(f"{salt}:{password}".encode("utf-8")).hexdigest()


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db(force_reseed: bool = False) -> None:
    with _DB_LOCK:
        if force_reseed and os.path.exists(DB_PATH):
            os.remove(DB_PATH)

        conn = get_conn()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    email TEXT UNIQUE NOT NULL,
                    phone TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    role TEXT NOT NULL CHECK(role IN ('customer', 'partner', 'rider', 'admin')),
                    avatar TEXT DEFAULT '',
                    address TEXT DEFAULT '',
                    wallet_balance REAL DEFAULT 0,
                    is_active INTEGER DEFAULT 1,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS stores (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    owner_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    store_type TEXT NOT NULL CHECK(store_type IN ('food', 'grocery')),
                    cuisine_or_category TEXT NOT NULL,
                    description TEXT DEFAULT '',
                    address TEXT NOT NULL,
                    area TEXT NOT NULL,
                    rating REAL DEFAULT 4.4,
                    rating_count INTEGER DEFAULT 120,
                    prep_time_mins INTEGER DEFAULT 25,
                    cost_for_two INTEGER DEFAULT 400,
                    is_pure_veg INTEGER DEFAULT 0,
                    is_open INTEGER DEFAULT 1,
                    is_featured INTEGER DEFAULT 0,
                    is_approved INTEGER DEFAULT 1,
                    commission_rate REAL DEFAULT 0.18,
                    banner_color TEXT DEFAULT '#FC8019',
                    image_emoji TEXT DEFAULT '🍽️',
                    offer_tag TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(owner_id) REFERENCES users(id)
                );

                CREATE TABLE IF NOT EXISTS menu_items (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    store_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    category TEXT NOT NULL,
                    description TEXT DEFAULT '',
                    price REAL NOT NULL,
                    original_price REAL,
                    unit TEXT DEFAULT '1 serving',
                    is_veg INTEGER DEFAULT 1,
                    is_bestseller INTEGER DEFAULT 0,
                    in_stock INTEGER DEFAULT 1,
                    stock_qty INTEGER DEFAULT 100,
                    image_emoji TEXT DEFAULT '🍲',
                    FOREIGN KEY(store_id) REFERENCES stores(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS riders (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER UNIQUE NOT NULL,
                    vehicle_type TEXT NOT NULL DEFAULT 'Bike',
                    vehicle_number TEXT NOT NULL,
                    zone TEXT NOT NULL DEFAULT 'Central',
                    is_online INTEGER DEFAULT 1,
                    is_available INTEGER DEFAULT 1,
                    is_approved INTEGER DEFAULT 1,
                    rating REAL DEFAULT 4.8,
                    total_deliveries INTEGER DEFAULT 0,
                    earnings_today REAL DEFAULT 0,
                    earnings_total REAL DEFAULT 0,
                    current_lat REAL DEFAULT 12.9716,
                    current_lng REAL DEFAULT 77.5946,
                    FOREIGN KEY(user_id) REFERENCES users(id)
                );

                CREATE TABLE IF NOT EXISTS promos (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    code TEXT UNIQUE NOT NULL,
                    title TEXT NOT NULL,
                    discount_type TEXT NOT NULL CHECK(discount_type IN ('percent', 'flat')),
                    discount_value REAL NOT NULL,
                    min_order REAL DEFAULT 149,
                    max_discount REAL DEFAULT 150,
                    applicable_type TEXT DEFAULT 'all' CHECK(applicable_type IN ('all', 'food', 'grocery')),
                    is_active INTEGER DEFAULT 1
                );

                CREATE TABLE IF NOT EXISTS orders (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    order_code TEXT UNIQUE NOT NULL,
                    customer_id INTEGER NOT NULL,
                    store_id INTEGER NOT NULL,
                    rider_id INTEGER,
                    order_type TEXT NOT NULL CHECK(order_type IN ('food', 'grocery')),
                    status TEXT NOT NULL CHECK(status IN (
                        'placed', 'confirmed', 'preparing', 'ready_for_pickup',
                        'rider_assigned', 'picked_up', 'delivered', 'cancelled'
                    )),
                    delivery_address TEXT NOT NULL,
                    payment_method TEXT NOT NULL DEFAULT 'UPI',
                    payment_status TEXT NOT NULL DEFAULT 'paid',
                    subtotal REAL NOT NULL,
                    discount REAL DEFAULT 0,
                    promo_code TEXT DEFAULT '',
                    delivery_fee REAL NOT NULL,
                    platform_fee REAL NOT NULL,
                    tax_amount REAL NOT NULL,
                    tip_amount REAL DEFAULT 0,
                    total_amount REAL NOT NULL,
                    commission_amount REAL NOT NULL,
                    store_payout REAL NOT NULL,
                    rider_payout REAL NOT NULL,
                    delivery_otp TEXT NOT NULL,
                    customer_note TEXT DEFAULT '',
                    cancel_reason TEXT DEFAULT '',
                    rating_store INTEGER,
                    rating_rider INTEGER,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY(customer_id) REFERENCES users(id),
                    FOREIGN KEY(store_id) REFERENCES stores(id),
                    FOREIGN KEY(rider_id) REFERENCES riders(id)
                );

                CREATE TABLE IF NOT EXISTS order_items (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    order_id INTEGER NOT NULL,
                    menu_item_id INTEGER NOT NULL,
                    item_name TEXT NOT NULL,
                    unit_price REAL NOT NULL,
                    quantity INTEGER NOT NULL,
                    is_veg INTEGER DEFAULT 1,
                    FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS order_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    order_id INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    actor_role TEXT NOT NULL,
                    note TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS platform_settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                """
            )

            existing = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
            if existing == 0:
                _seed_data(conn)
            conn.commit()
        finally:
            conn.close()


def _seed_data(conn: sqlite3.Connection) -> None:
    now = datetime.now()
    now_iso = now.isoformat(timespec="seconds")

    # Users: 1 Admin, 2 Customers, 4 Partners (Hotels/Grocery Owners), 3 Riders
    users = [
        ("Super Admin", "admin@kadalcart.app", "+91-9000000001", hash_password("admin123"), "admin", "👑", "HQ Command Center, MG Road", 0),
        ("Aarav Sharma", "customer@kadalcart.app", "+91-9876543210", hash_password("demo123"), "customer", "🧑", "Flat 402, Skyview Residency, Indiranagar", 850),
        ("Priya Nair", "priya@kadalcart.app", "+91-9876501234", hash_password("demo123"), "customer", "👩", "12B, Palm Grove Apartments, Koramangala", 420),
        ("Chef Vikram (Spice Route)", "hotel1@kadalcart.app", "+91-9811111111", hash_password("demo123"), "partner", "👨‍🍳", "100 Feet Road, Indiranagar", 0),
        ("Marco Rossi (Napoli Crust)", "hotel2@kadalcart.app", "+91-9822222222", hash_password("demo123"), "partner", "🍕", "Church Street, Central", 0),
        ("Meera Iyer (Udupi Sagar)", "hotel3@kadalcart.app", "+91-9833333333", hash_password("demo123"), "partner", "🍛", "Jayanagar 4th Block", 0),
        ("KadalMart Hub Manager", "grocery@kadalcart.app", "+91-9844444444", hash_password("demo123"), "partner", "🛒", "Domlur Dark Store #04", 0),
        ("Rohan Verma", "rider1@kadalcart.app", "+91-9711111111", hash_password("demo123"), "rider", "🛵", "Indiranagar Hub", 0),
        ("Karthik Raj", "rider2@kadalcart.app", "+91-9722222222", hash_password("demo123"), "rider", "🏍️", "Koramangala Hub", 0),
        ("Imran Khan", "rider3@kadalcart.app", "+91-9733333333", hash_password("demo123"), "rider", "🚲", "MG Road Hub", 0),
    ]
    conn.executemany(
        """
        INSERT INTO users (name, email, phone, password_hash, role, avatar, address, wallet_balance, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [(*u, now_iso) for u in users],
    )

    # Riders (user_ids 8, 9, 10)
    riders = [
        (8, "Electric Scooter", "KA-01-EV-4821", "Indiranagar", 1, 1, 1, 4.9, 148, 360.0, 24800.0),
        (9, "Motorbike", "KA-05-MJ-9012", "Koramangala", 1, 1, 1, 4.8, 214, 490.0, 38120.0),
        (10, "E-Bike", "KA-03-EB-1190", "Central", 0, 1, 1, 4.7, 89, 0.0, 12450.0),
    ]
    conn.executemany(
        """
        INSERT INTO riders (user_id, vehicle_type, vehicle_number, zone, is_online, is_available, is_approved, rating, total_deliveries, earnings_today, earnings_total)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        riders,
    )

    # Stores (Food Restaurants + Grocery Dark Stores)
    stores = [
        (4, "Royal Spice Route", "food", "Biryani, North Indian, Kebabs", "Authentic dum biryanis & tandoor platters", "100 Feet Road, Indiranagar", "Indiranagar", 4.6, 1840, 28, 600, 0, 1, 1, 1, 0.20, "#FC8019", "🍛", "50% OFF up to ₹100"),
        (5, "Napoli Woodfire Crust", "food", "Pizza, Pasta, Italian, Desserts", "48-hour fermented Neapolitan sourdough pizzas", "Church Street, MG Road", "Central", 4.7, 960, 25, 750, 0, 1, 1, 1, 0.22, "#E23744", "🍕", "FREE Delivery + ₹75 OFF"),
        (6, "Udupi Heritage Sagar", "food", "South Indian, Dosa, Filter Coffee", "Pure vegetarian crispy dosas & idli vadas", "4th Block, Jayanagar", "Jayanagar", 4.8, 3200, 18, 250, 1, 1, 1, 1, 0.16, "#1BA672", "🥘", "Items at ₹99"),
        (4, "Wok & Flame Street", "food", "Chinese, Momos, Noodles, Bowls", "Smoky wok-tossed noodles & dimsums", "80 Feet Road, Koramangala", "Koramangala", 4.4, 710, 22, 450, 0, 1, 0, 1, 0.18, "#D97706", "🍜", "20% OFF above ₹299"),
        (7, "KadalMart Instamart Express", "grocery", "Fruits, Vegetables, Dairy, Snacks, Staples", "Groceries & daily essentials delivered in 12 mins", "Domlur Dark Store #04", "Indiranagar", 4.8, 5420, 12, 300, 1, 1, 1, 1, 0.12, "#0C831F", "🛒", "12-MIN DELIVERY"),
        (7, "FreshBasket Organic Mart", "grocery", "Organic Produce, Bakery, Beverages, Care", "Farm-fresh organic greens, artisan breads & cold-pressed juices", "Koramangala 6th Block", "Koramangala", 4.6, 1280, 15, 400, 1, 1, 1, 1, 0.14, "#15803D", "🥦", "FLAT ₹50 OFF on Fresh"),
    ]
    conn.executemany(
        """
        INSERT INTO stores (owner_id, name, store_type, cuisine_or_category, description, address, area, rating, rating_count, prep_time_mins, cost_for_two, is_pure_veg, is_open, is_featured, is_approved, commission_rate, banner_color, image_emoji, offer_tag, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [(*s, now_iso) for s in stores],
    )

    # Menu & Grocery Items
    items = [
        # Store 1: Royal Spice Route
        (1, "Hyderabadi Chicken Dum Biryani", "Biryani", "Slow-cooked aromatic basmati rice with marinated chicken & saffron", 329, 369, "500g Bowl", 0, 1, 1, 45, "🍛"),
        (1, "Subz Nizami Veg Biryani", "Biryani", "Fragrant saffron basmati layered with spiced seasonal veggies & paneer", 269, 299, "500g Bowl", 1, 1, 1, 60, "🍚"),
        (1, "Paneer Tikka Butter Masala", "Main Course", "Char-grilled cottage cheese cubes in rich velvety makhani gravy", 289, None, "350g", 1, 1, 1, 40, "🧈"),
        (1, "Garlic Butter Naan (2 Pcs)", "Breads", "Tandoor-baked leavened flatbread brushed with roasted garlic butter", 99, None, "2 Pcs", 1, 0, 1, 100, "🫓"),
        (1, "Tandoori Chicken Half", "Starters", "Smoky yogurt-marinated half chicken roasted in clay oven", 319, 350, "4 Pcs", 0, 0, 1, 30, "🍗"),
        (1, "Gulab Jamun (2 Pcs)", "Desserts", "Warm khoya dumplings soaked in cardamom rose syrup", 89, None, "2 Pcs", 1, 0, 1, 80, "🍮"),

        # Store 2: Napoli Woodfire Crust
        (2, "Classic Margherita Woodfire Pizza", "Pizzas", "San Marzano tomato sauce, fresh buffalo mozzarella & sweet basil", 349, 399, "10-inch", 1, 1, 1, 35, "🍕"),
        (2, "Smoky Pepperoni & Hot Honey", "Pizzas", "Crispy pork pepperoni, aged mozzarella & chili-infused wild honey", 459, 499, "10-inch", 0, 1, 1, 25, "🍕"),
        (2, "Truffle Mushroom Alfredo Pasta", "Pasta", "Fettuccine tossed in roasted garlic cream & truffle oil", 339, None, "400g", 1, 0, 1, 30, "🍝"),
        (2, "Cheesy Garlic Breadsticks", "Sides", "Pull-apart herb dough with molten cheddar & marinara dip", 179, None, "6 Pcs", 1, 1, 1, 50, "🥖"),
        (2, "Classic Tiramisu Jar", "Desserts", "Espresso-soaked savoiardi layered with mascarpone cream", 219, None, "180g", 1, 0, 1, 20, "🍰"),

        # Store 3: Udupi Heritage Sagar
        (3, "Ghee Podi Masala Dosa", "Dosas", "Golden crispy crepe roasted in pure ghee with spicy milagai podi", 139, 159, "1 Dosa + 3 Chutneys", 1, 1, 1, 90, "🥞"),
        (3, "Button Idli & Medu Vada Combo", "Breakfast", "4 fluffy steamed idlis + 2 crispy vadas with hot sambar", 119, None, "1 Plate", 1, 1, 1, 120, "🍥"),
        (3, "Kesar Rava Kesari Bath", "Sweets", "Traditional roasted semolina pudding with cashews & saffron", 79, None, "150g", 1, 0, 1, 60, "🍮"),
        (3, "Madras Filter Kaapi", "Beverages", "Authentic brass-davara decoction coffee with frothy milk", 59, None, "150ml", 1, 1, 1, 150, "☕"),

        # Store 4: Wok & Flame Street
        (4, "Schezwan Hakka Noodles", "Noodles", "Wok-seared noodles with crunchy peppers, cabbage & spicy schezwan", 219, None, "450g", 1, 1, 1, 50, "🍜"),
        (4, "Steamed Chicken Dimsums (6 Pcs)", "Momos", "Juicy minced chicken dumplings served with roasted chili oil", 189, 210, "6 Pcs", 0, 1, 1, 40, "🥟"),
        (4, "Crispy Honey Chilli Potato", "Starters", "Wok-tossed crispy fries glazed with honey, sesame & spring onion", 199, None, "300g", 1, 0, 1, 45, "🍟"),

        # Store 5: KadalMart Instamart Express (Grocery)
        (5, "Farm Fresh A2 Cow Milk", "Dairy & Bread", "Pasteurized farm-fresh A2 full cream milk pouch", 68, 72, "1 Litre", 1, 1, 1, 200, "🥛"),
        (5, "Organic Red Tomatoes", "Fresh Vegetables", "Handpicked juicy vine-ripened red tomatoes", 42, 55, "500g", 1, 1, 1, 180, "🍅"),
        (5, "Hass Avocados (Imported)", "Fresh Fruits", "Creamy ready-to-eat ripe Hass avocados", 189, 240, "2 Pcs", 1, 1, 1, 65, "🥑"),
        (5, "Whole Wheat Brown Bread", "Dairy & Bread", "100% whole grain high-fiber freshly baked loaf", 52, 55, "400g", 1, 0, 1, 90, "🍞"),
        (5, "Classic Salted Potato Chips", "Snacks & Munchies", "Crispy thin-cut kettle cooked salted chips", 45, 50, "90g Pack", 1, 1, 1, 150, "🥔"),
        (5, "Cold Brew Black Coffee Can", "Beverages", "Zero sugar slow-steeped Arabica cold brew", 95, 110, "250ml", 1, 0, 1, 80, "🥫"),
        (5, "India Gate Basmati Rice", "Staples & Grains", "Aged extra-long grain aromatic basmati rice", 195, 220, "1 Kg", 1, 1, 1, 110, "🌾"),
        (5, "Extra Virgin Olive Oil", "Cooking Oils", "Cold-pressed Spanish extra virgin olive oil", 649, 750, "500ml", 1, 0, 1, 40, "🫒"),

        # Store 6: FreshBasket Organic Mart (Grocery)
        (6, "Hydroponic Baby Spinach", "Fresh Vegetables", "Pesticide-free crisp baby spinach leaves, washed & packed", 75, 90, "200g", 1, 1, 1, 70, "🥬"),
        (6, "Alphonso Mango Pack", "Fresh Fruits", "Naturally ripened Ratnagiri Alphonso mangoes", 349, 420, "1 Kg (4 Pcs)", 1, 1, 1, 45, "🥭"),
        (6, "Greek Yogurt Blueberry", "Dairy & Bread", "High-protein creamy probiotic Greek yogurt", 85, 95, "150g", 1, 1, 1, 85, "🫐"),
        (6, "Sourdough Multigrain Loaf", "Bakery", "Artisan stone-baked seeded sourdough bread", 135, 150, "350g", 1, 0, 1, 30, "🥖"),
        (6, "Cold-Pressed Valencia Orange Juice", "Beverages", "100% pure fruit juice with no added sugar", 120, 140, "300ml", 1, 1, 1, 55, "🍊"),
    ]
    conn.executemany(
        """
        INSERT INTO menu_items (store_id, name, category, description, price, original_price, unit, is_veg, is_bestseller, in_stock, stock_qty, image_emoji)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        items,
    )

    # Promo Codes
    promos = [
        ("SWIGGYIT", "50% OFF up to ₹120 on Food", "percent", 50, 199, 120, "food", 1),
        ("ZOMATO100", "Flat ₹100 OFF above ₹399", "flat", 100, 399, 100, "all", 1),
        ("INSTA50", "Flat ₹50 OFF on Groceries", "flat", 50, 249, 50, "grocery", 1),
        ("WELCOME40", "40% OFF up to ₹100 (All Orders)", "percent", 40, 149, 100, "all", 1),
    ]
    conn.executemany(
        """
        INSERT INTO promos (code, title, discount_type, discount_value, min_order, max_discount, applicable_type, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        promos,
    )

    # Platform Settings (Full Control knobs for the Owner!)
    settings = [
        ("platform_name", "KadalCart"),
        ("base_delivery_fee", "35"),
        ("free_delivery_threshold", "499"),
        ("platform_fee", "6"),
        ("gst_percent", "5"),
        ("surge_multiplier", "1.0"),
        ("rider_base_payout", "40"),
        ("auto_assign_riders", "false"),
        ("maintenance_mode", "false"),
        ("support_phone", "+91-1800-ZEST-99"),
    ]
    conn.executemany(
        "INSERT INTO platform_settings (key, value) VALUES (?, ?)",
        settings,
    )

    # Seed 2 realistic historical/active orders so dashboards look alive immediately
    t1 = (now - timedelta(minutes=42)).isoformat(timespec="seconds")
    t2 = (now - timedelta(minutes=11)).isoformat(timespec="seconds")

    # Order 1: Delivered Food Order
    conn.execute(
        """
        INSERT INTO orders (
            order_code, customer_id, store_id, rider_id, order_type, status,
            delivery_address, payment_method, payment_status, subtotal, discount,
            promo_code, delivery_fee, platform_fee, tax_amount, tip_amount,
            total_amount, commission_amount, store_payout, rider_payout,
            delivery_otp, customer_note, rating_store, rating_rider, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "KC-1001", 2, 1, 1, "food", "delivered",
            "Flat 402, Skyview Residency, Indiranagar", "UPI", "paid",
            618.0, 120.0, "SWIGGYIT", 0.0, 6.0, 30.9, 20.0,
            554.9, 123.6, 494.4, 60.0,
            "4829", "Please send extra raita", 5, 5, t1, now_iso,
        ),
    )
    conn.executemany(
        "INSERT INTO order_items (order_id, menu_item_id, item_name, unit_price, quantity, is_veg) VALUES (?, ?, ?, ?, ?, ?)",
        [
            (1, 1, "Hyderabadi Chicken Dum Biryani", 329.0, 1, 0),
            (1, 3, "Paneer Tikka Butter Masala", 289.0, 1, 1),
        ],
    )
    conn.executemany(
        "INSERT INTO order_events (order_id, status, actor_role, note, created_at) VALUES (?, ?, ?, ?, ?)",
        [
            (1, "placed", "customer", "Order placed via UPI", t1),
            (1, "confirmed", "partner", "Restaurant accepted order", t1),
            (1, "preparing", "partner", "Kitchen started preparing", t1),
            (1, "ready_for_pickup", "partner", "Packed and ready at counter", t1),
            (1, "rider_assigned", "rider", "Rohan Verma accepted delivery", t1),
            (1, "picked_up", "rider", "Order picked up from Royal Spice Route", t1),
            (1, "delivered", "rider", "Delivered with OTP 4829", now_iso),
        ],
    )

    # Order 2: Active Grocery Order waiting for partner/rider progression
    conn.execute(
        """
        INSERT INTO orders (
            order_code, customer_id, store_id, rider_id, order_type, status,
            delivery_address, payment_method, payment_status, subtotal, discount,
            promo_code, delivery_fee, platform_fee, tax_amount, tip_amount,
            total_amount, commission_amount, store_payout, rider_payout,
            delivery_otp, customer_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "KC-1002", 3, 5, None, "grocery", "placed",
            "12B, Palm Grove Apartments, Koramangala", "UPI", "paid",
            299.0, 50.0, "INSTA50", 35.0, 6.0, 14.95, 10.0,
            314.95, 35.88, 263.12, 50.0,
            "7391", "Leave at security gate if no answer", t2, t2,
        ),
    )
    conn.executemany(
        "INSERT INTO order_items (order_id, menu_item_id, item_name, unit_price, quantity, is_veg) VALUES (?, ?, ?, ?, ?, ?)",
        [
            (2, 19, "Farm Fresh A2 Cow Milk", 68.0, 1, 1),
            (2, 20, "Organic Red Tomatoes", 42.0, 1, 1),
            (2, 21, "Hass Avocados (Imported)", 189.0, 1, 1),
        ],
    )
    conn.execute(
        "INSERT INTO order_events (order_id, status, actor_role, note, created_at) VALUES (?, ?, ?, ?, ?)",
        (2, "placed", "customer", "Instamart order placed via UPI", t2),
    )
