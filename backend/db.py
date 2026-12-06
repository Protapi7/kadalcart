"""
SQLite database schema, connection helper, and Lakshadweep Island seed data
for KadalCart (Food & Grocery Delivery Platform).
"""

import hashlib
import os
import sqlite3
import threading
from datetime import datetime, timedelta

DB_PATH = os.environ.get(
    "KADALCART_DB_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "kadalcart.db"),
)

_DB_LOCK = threading.RLock()

LAKSHADWEEP_ISLANDS = [
    "Kavaratti",
    "Agatti",
    "Minicoy",
    "Amini",
    "Kadmat",
    "Andrott",
    "Kalpeni",
    "Kiltan",
    "Chetlat",
    "Bitra",
]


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
                    island TEXT DEFAULT 'Kavaratti',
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
                    island TEXT NOT NULL DEFAULT 'Kavaratti',
                    rating REAL DEFAULT 4.5,
                    rating_count INTEGER DEFAULT 120,
                    prep_time_mins INTEGER DEFAULT 20,
                    cost_for_two INTEGER DEFAULT 350,
                    is_pure_veg INTEGER DEFAULT 0,
                    is_open INTEGER DEFAULT 1,
                    is_featured INTEGER DEFAULT 0,
                    is_approved INTEGER DEFAULT 1,
                    commission_rate REAL DEFAULT 0.15,
                    banner_color TEXT DEFAULT '#0B3B66',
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
                    vehicle_type TEXT NOT NULL DEFAULT 'E-Scooter',
                    vehicle_number TEXT NOT NULL,
                    zone TEXT NOT NULL DEFAULT 'Kavaratti',
                    is_online INTEGER DEFAULT 1,
                    is_available INTEGER DEFAULT 1,
                    is_approved INTEGER DEFAULT 1,
                    rating REAL DEFAULT 4.8,
                    total_deliveries INTEGER DEFAULT 0,
                    earnings_today REAL DEFAULT 0,
                    earnings_total REAL DEFAULT 0,
                    current_lat REAL DEFAULT 10.5669,
                    current_lng REAL DEFAULT 72.6420,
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
                    island TEXT NOT NULL DEFAULT 'Kavaratti',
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

    # Users: 1 Admin, 2 Customers, 4 Partners (Island Hotels/Grocery Owners), 3 Riders
    users = [
        ("KadalCart Admin", "admin@kadalcart.app", "+91-9447000001", hash_password("admin123"), "admin", "👑", "Main Jetty HQ, Kavaratti", "Kavaratti", 0),
        ("Ameen Koya", "customer@kadalcart.app", "+91-9447123456", hash_password("demo123"), "customer", "🧑", "Lagoon View Road, Near Secretariat, Kavaratti", "Kavaratti", 850),
        ("Fathima Beevi", "fathima@kadalcart.app", "+91-9447654321", hash_password("demo123"), "customer", "👩", "Eastern Jetty Colony, Agatti Island", "Agatti", 420),
        ("Chef Hameed (Coral Lagoon)", "hotel1@kadalcart.app", "+91-9447111111", hash_password("demo123"), "partner", "👨‍🍳", "Lagoon Beach Road, Kavaratti", "Kavaratti", 0),
        ("Ibrahim Reef Grill", "hotel2@kadalcart.app", "+91-9447222222", hash_password("demo123"), "partner", "🐟", "Airport Road, Agatti Island", "Agatti", 0),
        ("Amina Kitchen (Minicoy)", "hotel3@kadalcart.app", "+91-9447333333", hash_password("demo123"), "partner", "🍛", "Bada Village, Minicoy Island", "Minicoy", 0),
        ("KadalMart Island Hub", "grocery@kadalcart.app", "+91-9447444444", hash_password("demo123"), "partner", "🛒", "Central Market Hub, Kavaratti", "Kavaratti", 0),
        ("Salman Ali", "rider1@kadalcart.app", "+91-9447555111", hash_password("demo123"), "rider", "🛵", "Kavaratti Jetty Hub", "Kavaratti", 0),
        ("Niyas P.", "rider2@kadalcart.app", "+91-9447555222", hash_password("demo123"), "rider", "🏍️", "Agatti Hub", "Agatti", 0),
        ("Rashid M.", "rider3@kadalcart.app", "+91-9447555333", hash_password("demo123"), "rider", "🚲", "Kadmat & Minicoy Hub", "Minicoy", 0),
    ]
    conn.executemany(
        """
        INSERT INTO users (name, email, phone, password_hash, role, avatar, address, island, wallet_balance, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [(*u, now_iso) for u in users],
    )

    # Riders (LD = Lakshadweep RTO registration)
    riders = [
        (8, "Electric Scooter", "LD-01-EV-1042", "Kavaratti", 1, 1, 1, 4.9, 148, 360.0, 24800.0),
        (9, "Motorbike", "LD-02-MJ-2089", "Agatti", 1, 1, 1, 4.8, 214, 490.0, 38120.0),
        (10, "Cargo E-Bike", "LD-03-EB-3110", "Minicoy", 1, 1, 1, 4.7, 89, 180.0, 12450.0),
    ]
    conn.executemany(
        """
        INSERT INTO riders (user_id, vehicle_type, vehicle_number, zone, is_online, is_available, is_approved, rating, total_deliveries, earnings_today, earnings_total)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        riders,
    )

    # Lakshadweep Island Hotels, Restaurants & Grocery Stores
    stores = [
        (4, "Coral Lagoon Kitchen", "food", "Lakshadweep Tuna, Biryani, Malabar Parotta", "Authentic island tuna curries, dum biryani & coastal grills", "Lagoon Beach Road, Kavaratti", "Secretariat & Jetty", "Kavaratti", 4.8, 1840, 22, 450, 0, 1, 1, 1, 0.16, "#0B3B66", "🍛", "50% OFF up to ₹120"),
        (5, "Agatti Reef & Grill", "food", "Grilled Reef Fish, Pizza, Seafood Platters", "Fresh catch grilled over coconut husk & woodfire pizzas", "Airport Approach Road, Agatti", "Airport & Eastern Jetty", "Agatti", 4.7, 960, 25, 600, 0, 1, 1, 1, 0.18, "#008B9A", "🐟", "FREE Delivery + ₹100 OFF"),
        (6, "Minicoy Spice Harbour", "food", "Mas Riha, Appam, Dosa, Island Chai", "Traditional Minicoy flavours, crispy dosas & morning snacks", "Bada Village Road, Minicoy", "Bada & Lighthouse", "Minicoy", 4.8, 1420, 18, 280, 0, 1, 1, 1, 0.15, "#0B3B66", "🥘", "Combos at ₹99"),
        (4, "Kadmat Palm Café & Veg", "food", "South Indian, Pure Veg Meals, Fresh Juices", "Pure vegetarian island meals, dosas & cold tropical shakes", "North Jetty Road, Kadmat", "Kadmat Beach", "Kadmat", 4.6, 610, 20, 250, 1, 1, 0, 1, 0.14, "#0C831F", "🥥", "20% OFF above ₹249"),
        (7, "KadalMart Island Express", "grocery", "Fruits, Vegetables, Dairy, Rice, Water", "Island groceries & essentials delivered in 12 mins", "Central Market Hub, Kavaratti", "Kavaratti Central", "Kavaratti", 4.9, 5420, 12, 300, 1, 1, 1, 1, 0.12, "#00A8B5", "🛒", "12-MIN ISLAND DELIVERY"),
        (7, "Agatti & Amini Fresh Mart", "grocery", "Fresh Produce, Bakery, Beverages, Care", "Fresh coconuts, farm produce, bread & daily household needs", "Jetty Bazaar, Agatti", "Agatti & Amini", "Agatti", 4.7, 1280, 15, 350, 1, 1, 1, 1, 0.12, "#0C831F", "🥦", "FLAT ₹50 OFF on Fresh"),
    ]
    conn.executemany(
        """
        INSERT INTO stores (owner_id, name, store_type, cuisine_or_category, description, address, area, island, rating, rating_count, prep_time_mins, cost_for_two, is_pure_veg, is_open, is_featured, is_approved, commission_rate, banner_color, image_emoji, offer_tag, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [(*s, now_iso) for s in stores],
    )

    # Menu & Grocery Items
    items = [
        # Store 1: Coral Lagoon Kitchen (Kavaratti)
        (1, "Kavaratti Tuna Dum Biryani", "Biryani", "Fragrant spiced basmati rice layered with Lakshadweep yellowfin tuna", 289, 329, "500g Bowl", 0, 1, 1, 45, "🍛"),
        (1, "Mus Kavaab & Malabar Parotta", "Island Specials", "Traditional smoked tuna kavaab served with 2 flaky parottas", 249, 279, "1 Combo", 0, 1, 1, 60, "🐟"),
        (1, "Paneer Coconut Korma", "Main Course", "Soft cottage cheese simmered in roasted coconut & curry leaf gravy", 239, None, "350g", 1, 1, 1, 40, "🥥"),
        (1, "Malabar Chicken Dum Biryani", "Biryani", "Slow-cooked aromatic kaima rice with tender spiced chicken", 269, 299, "500g Bowl", 0, 1, 1, 50, "🍗"),
        (1, "Elaneer Payasam (Tender Coconut)", "Desserts", "Chilled tender coconut pudding topped with cashews", 99, None, "200ml", 1, 0, 1, 80, "🍮"),

        # Store 2: Agatti Reef & Grill (Agatti)
        (2, "Char-Grilled Reef Snapper", "Seafood Grill", "Whole marinated reef snapper grilled with garlic butter & lime", 389, 439, "1 Full Fish", 0, 1, 1, 30, "🐟"),
        (2, "Coastal Margherita Woodfire Pizza", "Pizzas", "San Marzano tomato sauce, mozzarella & fresh garden basil", 329, 369, "10-inch", 1, 1, 1, 35, "🍕"),
        (2, "Lagoon Masala Crab Roast", "Seafood Grill", "Fresh island crab tossed in roasted black pepper & shallots", 449, 499, "400g", 0, 1, 1, 20, "🦀"),
        (2, "Cheesy Garlic Breadsticks", "Sides", "Warm herb breadsticks with molten cheese & marinara", 159, None, "6 Pcs", 1, 0, 1, 50, "🥖"),

        # Store 3: Minicoy Spice Harbour (Minicoy)
        (3, "Minicoy Mas Riha & Appam", "Island Specials", "Authentic tuna coconut curry with 3 soft lacy appams", 199, 229, "1 Combo", 0, 1, 1, 70, "🥘"),
        (3, "Ghee Podi Masala Dosa", "Dosas", "Crispy golden dosa with spiced podi & coconut chutney", 129, 149, "1 Dosa", 1, 1, 1, 90, "🥞"),
        (3, "Button Idli & Sambar Combo", "Breakfast", "4 fluffy steamed idlis with hot sambar & chutney", 99, None, "1 Plate", 1, 1, 1, 120, "🍥"),
        (3, "Sulaimani Spiced Island Tea", "Beverages", "Aromatic black tea brewed with cardamom & fresh lime", 45, None, "150ml", 1, 1, 1, 150, "☕"),

        # Store 4: Kadmat Palm Café & Veg (Kadmat)
        (4, "Veg Fried Rice & Manchurian", "Meals", "Wok-tossed veggie rice with crispy veg balls", 199, None, "450g", 1, 1, 1, 50, "🍚"),
        (4, "Fresh Tender Coconut Shake", "Beverages", "Chilled tender coconut blended with natural malai", 89, 110, "300ml", 1, 1, 1, 60, "🥥"),
        (4, "Paneer Tikka Roll", "Snacks", "Char-grilled paneer wrapped in soft flaky flatbread", 149, None, "1 Roll", 1, 0, 1, 45, "🌯"),

        # Store 5: KadalMart Island Express (Kavaratti Grocery)
        (5, "Fresh Tender Coconuts (Pack of 3)", "Fresh Fruits", "Chilled sweet Lakshadweep tender coconuts ready to sip", 110, 135, "3 Pcs", 1, 1, 1, 200, "🥥"),
        (5, "Farm Fresh A2 Cow Milk", "Dairy & Bread", "Pasteurized full cream milk pouch", 68, 72, "1 Litre", 1, 1, 1, 180, "🥛"),
        (5, "Organic Red Tomatoes", "Fresh Vegetables", "Handpicked juicy vine-ripened red tomatoes", 45, 55, "500g", 1, 1, 1, 160, "🍅"),
        (5, "Whole Wheat Brown Bread", "Dairy & Bread", "100% whole grain high-fiber freshly baked loaf", 52, 55, "400g", 1, 0, 1, 90, "🍞"),
        (5, "Mineral Drinking Water (20L Can)", "Beverages", "Sealed purified drinking water dispenser can", 80, 95, "20 Litre", 1, 1, 1, 140, "💧"),
        (5, "Basmati & Kaima Rice Pack", "Staples & Grains", "Premium aged aromatic rice for daily cooking", 195, 220, "1 Kg", 1, 1, 1, 110, "🌾"),
        (5, "Cold-Pressed Virgin Coconut Oil", "Cooking Oils", "Pure Lakshadweep cold-pressed virgin coconut oil", 285, 320, "500ml", 1, 1, 1, 75, "🫒"),

        # Store 6: Agatti & Amini Fresh Mart (Agatti Grocery)
        (6, "Fresh Green Spinach & Coriander", "Fresh Vegetables", "Crisp island-packed leafy greens", 55, 70, "250g", 1, 1, 1, 70, "🥬"),
        (6, "Ripe Alphonso Mango Pack", "Fresh Fruits", "Naturally ripened sweet mangoes", 320, 380, "1 Kg", 1, 1, 1, 45, "🥭"),
        (6, "Crispy Banana Chips (Coconut Oil)", "Snacks & Munchies", "Golden thin-sliced banana chips fried in pure coconut oil", 95, 110, "200g", 1, 1, 1, 85, "🍌"),
        (6, "Fresh Bakery Buns (6 Pcs)", "Bakery", "Soft morning-baked sweet milk buns", 60, 70, "6 Pcs", 1, 0, 1, 55, "🥖"),
    ]
    conn.executemany(
        """
        INSERT INTO menu_items (store_id, name, category, description, price, original_price, unit, is_veg, is_bestseller, in_stock, stock_qty, image_emoji)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        items,
    )

    # KadalCart Island Promo Codes
    promos = [
        ("KADAL50", "50% OFF up to ₹120 on Island Food", "percent", 50, 199, 120, "food", 1),
        ("ISLAND100", "Flat ₹100 OFF above ₹399", "flat", 100, 399, 100, "all", 1),
        ("LAGOON50", "Flat ₹50 OFF on Island Groceries", "flat", 50, 249, 50, "grocery", 1),
        ("WELCOME40", "40% OFF up to ₹100 (All Islands)", "percent", 40, 149, 100, "all", 1),
    ]
    conn.executemany(
        """
        INSERT INTO promos (code, title, discount_type, discount_value, min_order, max_discount, applicable_type, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        promos,
    )

    # Platform Settings (Full Control knobs for the Owner)
    settings = [
        ("platform_name", "KadalCart"),
        ("default_island", "Kavaratti"),
        ("base_delivery_fee", "30"),
        ("free_delivery_threshold", "499"),
        ("platform_fee", "5"),
        ("gst_percent", "5"),
        ("surge_multiplier", "1.0"),
        ("rider_base_payout", "40"),
        ("auto_assign_riders", "false"),
        ("maintenance_mode", "false"),
        ("support_phone", "+91-4896-KADAL-1"),
    ]
    conn.executemany(
        "INSERT INTO platform_settings (key, value) VALUES (?, ?)",
        settings,
    )

    # Seed 2 realistic island orders
    t1 = (now - timedelta(minutes=38)).isoformat(timespec="seconds")
    t2 = (now - timedelta(minutes=9)).isoformat(timespec="seconds")

    conn.execute(
        """
        INSERT INTO orders (
            order_code, customer_id, store_id, rider_id, order_type, status,
            delivery_address, island, payment_method, payment_status, subtotal, discount,
            promo_code, delivery_fee, platform_fee, tax_amount, tip_amount,
            total_amount, commission_amount, store_payout, rider_payout,
            delivery_otp, customer_note, rating_store, rating_rider, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "KC-1001", 2, 1, 1, "food", "delivered",
            "Lagoon View Road, Near Secretariat, Kavaratti", "Kavaratti", "UPI", "paid",
            538.0, 120.0, "KADAL50", 0.0, 5.0, 26.9, 20.0,
            469.9, 86.08, 451.92, 60.0,
            "4829", "Near Secretariat gate", 5, 5, t1, now_iso,
        ),
    )
    conn.executemany(
        "INSERT INTO order_items (order_id, menu_item_id, item_name, unit_price, quantity, is_veg) VALUES (?, ?, ?, ?, ?, ?)",
        [
            (1, 1, "Kavaratti Tuna Dum Biryani", 289.0, 1, 0),
            (1, 2, "Mus Kavaab & Malabar Parotta", 249.0, 1, 0),
        ],
    )
    conn.executemany(
        "INSERT INTO order_events (order_id, status, actor_role, note, created_at) VALUES (?, ?, ?, ?, ?)",
        [
            (1, "placed", "customer", "Order placed via UPI", t1),
            (1, "confirmed", "partner", "Coral Lagoon Kitchen accepted", t1),
            (1, "preparing", "partner", "Preparing fresh island meal", t1),
            (1, "ready_for_pickup", "partner", "Packed at counter", t1),
            (1, "rider_assigned", "rider", "Salman Ali accepted delivery", t1),
            (1, "picked_up", "rider", "Picked up from Coral Lagoon Kitchen", t1),
            (1, "delivered", "rider", "Delivered with OTP 4829", now_iso),
        ],
    )

    conn.execute(
        """
        INSERT INTO orders (
            order_code, customer_id, store_id, rider_id, order_type, status,
            delivery_address, island, payment_method, payment_status, subtotal, discount,
            promo_code, delivery_fee, platform_fee, tax_amount, tip_amount,
            total_amount, commission_amount, store_payout, rider_payout,
            delivery_otp, customer_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "KC-1002", 3, 6, None, "grocery", "placed",
            "Eastern Jetty Colony, Agatti Island", "Agatti", "UPI", "paid",
            375.0, 50.0, "LAGOON50", 30.0, 5.0, 18.75, 10.0,
            388.75, 45.0, 330.0, 50.0,
            "7391", "Call on arrival near Jetty", t2, t2,
        ),
    )
    conn.executemany(
        "INSERT INTO order_items (order_id, menu_item_id, item_name, unit_price, quantity, is_veg) VALUES (?, ?, ?, ?, ?, ?)",
        [
            (2, 24, "Fresh Green Spinach & Coriander", 55.0, 1, 1),
            (2, 25, "Ripe Alphonso Mango Pack", 320.0, 1, 1),
        ],
    )
    conn.execute(
        "INSERT INTO order_events (order_id, status, actor_role, note, created_at) VALUES (?, ?, ?, ?, ?)",
        (2, "placed", "customer", "Island grocery order placed via UPI", t2),
    )
