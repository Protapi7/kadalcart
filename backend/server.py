"""
KadalCart Platform Backend Server (REST API + Real-Time SSE + Web App Hosting).
Pure Python standard library implementation for instant zero-dependency startup.
"""

from datetime import datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
import os
import queue
import random
import re
import sqlite3
import sys
import threading
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from auth import create_token, verify_token  # noqa: E402
from db import LAKSHADWEEP_ISLANDS, _DB_LOCK, get_conn, hash_password, init_db  # noqa: E402

WEB_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")


class EventBus:
    """Thread-safe Server-Sent Events pub/sub broker."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._subscribers: List[queue.Queue] = []

    def subscribe(self) -> queue.Queue:
        q: queue.Queue = queue.Queue(maxsize=100)
        with self._lock:
            self._subscribers.append(q)
        return q

    def unsubscribe(self, q: queue.Queue) -> None:
        with self._lock:
            if q in self._subscribers:
                self._subscribers.remove(q)

    def publish(self, event_type: str, data: Dict[str, Any]) -> None:
        payload = {"type": event_type, "data": data, "ts": datetime.now().isoformat(timespec="seconds")}
        with self._lock:
            dead: List[queue.Queue] = []
            for q in self._subscribers:
                try:
                    q.put_nowait(payload)
                except queue.Full:
                    dead.append(q)
            for q in dead:
                self._subscribers.remove(q)


EVENT_BUS = EventBus()


def now_iso() -> str:
    return datetime.now().isoformat(timespec="seconds")


def row_to_dict(row: Optional[sqlite3.Row]) -> Optional[Dict[str, Any]]:
    return dict(row) if row is not None else None


def rows_to_list(rows: List[sqlite3.Row]) -> List[Dict[str, Any]]:
    return [dict(r) for r in rows]


def get_settings_map(conn: sqlite3.Connection) -> Dict[str, str]:
    rows = conn.execute("SELECT key, value FROM platform_settings").fetchall()
    return {r["key"]: r["value"] for r in rows}


def calculate_quote(
    conn: sqlite3.Connection,
    store_id: int,
    items_input: List[Dict[str, Any]],
    promo_code: str = "",
    tip_amount: float = 0.0,
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    store = row_to_dict(conn.execute("SELECT * FROM stores WHERE id = ?", (store_id,)).fetchone())
    if not store:
        return None, "Store not found"
    if not store["is_approved"]:
        return None, "Store is not approved"
    if not store["is_open"]:
        return None, f"{store['name']} is currently closed"

    if not items_input:
        return None, "Cart cannot be empty"

    resolved_items: List[Dict[str, Any]] = []
    subtotal = 0.0
    for entry in items_input:
        item_id = int(entry.get("menu_item_id") or entry.get("id") or 0)
        qty = int(entry.get("quantity") or 0)
        if qty <= 0:
            return None, "Item quantity must be at least 1"
        item = row_to_dict(
            conn.execute(
                "SELECT * FROM menu_items WHERE id = ? AND store_id = ?",
                (item_id, store_id),
            ).fetchone()
        )
        if not item:
            return None, f"Item {item_id} does not belong to this store"
        if not item["in_stock"] or item["stock_qty"] < qty:
            return None, f"{item['name']} is out of stock or has insufficient quantity"
        line_total = round(float(item["price"]) * qty, 2)
        subtotal += line_total
        resolved_items.append(
            {
                "menu_item_id": item["id"],
                "item_name": item["name"],
                "unit_price": float(item["price"]),
                "quantity": qty,
                "is_veg": int(item["is_veg"]),
                "line_total": line_total,
            }
        )

    subtotal = round(subtotal, 2)
    settings = get_settings_map(conn)
    base_delivery = float(settings.get("base_delivery_fee", "30"))
    free_threshold = float(settings.get("free_delivery_threshold", "499"))
    platform_fee = float(settings.get("platform_fee", "5"))
    gst_percent = float(settings.get("gst_percent", "5"))
    surge = float(settings.get("surge_multiplier", "1.0"))
    rider_base = float(settings.get("rider_base_payout", "40"))

    delivery_fee = 0.0 if subtotal >= free_threshold else round(base_delivery * surge, 2)
    tax_amount = round(subtotal * (gst_percent / 100.0), 2)
    tip = max(0.0, round(float(tip_amount or 0), 2))

    discount = 0.0
    applied_promo = ""
    promo_message = ""
    clean_code = (promo_code or "").strip().upper()
    if clean_code:
        promo = row_to_dict(
            conn.execute(
                "SELECT * FROM promos WHERE UPPER(code) = ? AND is_active = 1",
                (clean_code,),
            ).fetchone()
        )
        if not promo:
            return None, f"Promo code '{clean_code}' is invalid or inactive"
        if promo["applicable_type"] != "all" and promo["applicable_type"] != store["store_type"]:
            return None, f"Promo '{clean_code}' is only valid on {promo['applicable_type']} orders"
        if subtotal < float(promo["min_order"]):
            return None, f"Minimum order of ₹{int(promo['min_order'])} required for '{clean_code}'"

        if promo["discount_type"] == "percent":
            raw_disc = subtotal * (float(promo["discount_value"]) / 100.0)
            discount = min(raw_disc, float(promo["max_discount"]))
        else:
            discount = min(float(promo["discount_value"]), subtotal)
        discount = round(discount, 2)
        applied_promo = promo["code"]
        promo_message = f"Saved ₹{discount:.0f} with {promo['code']}"

    total_amount = round(max(0.0, subtotal - discount + delivery_fee + platform_fee + tax_amount + tip), 2)
    commission_rate = float(store["commission_rate"])
    commission_amount = round(subtotal * commission_rate, 2)
    store_payout = round(max(0.0, subtotal - commission_amount), 2)
    rider_payout = round(rider_base * surge + tip, 2)

    return {
        "store": store,
        "items": resolved_items,
        "subtotal": subtotal,
        "discount": discount,
        "promo_code": applied_promo,
        "promo_message": promo_message,
        "delivery_fee": delivery_fee,
        "platform_fee": platform_fee,
        "tax_amount": tax_amount,
        "tip_amount": tip,
        "total_amount": total_amount,
        "commission_amount": commission_amount,
        "store_payout": store_payout,
        "rider_payout": rider_payout,
        "surge_multiplier": surge,
    }, None


def hydrate_order(conn: sqlite3.Connection, order_row: sqlite3.Row) -> Dict[str, Any]:
    order = dict(order_row)
    order["items"] = rows_to_list(
        conn.execute("SELECT * FROM order_items WHERE order_id = ?", (order["id"],)).fetchall()
    )
    order["events"] = rows_to_list(
        conn.execute(
            "SELECT * FROM order_events WHERE order_id = ? ORDER BY id ASC",
            (order["id"],),
        ).fetchall()
    )
    store = row_to_dict(
        conn.execute(
            "SELECT id, name, store_type, area, island, address, image_emoji, prep_time_mins FROM stores WHERE id = ?",
            (order["store_id"],),
        ).fetchone()
    )
    customer = row_to_dict(
        conn.execute(
            "SELECT id, name, phone, avatar FROM users WHERE id = ?",
            (order["customer_id"],),
        ).fetchone()
    )
    rider = None
    if order["rider_id"]:
        rider = row_to_dict(
            conn.execute(
                """
                SELECT r.id, r.user_id, r.vehicle_type, r.vehicle_number, r.zone, r.rating,
                       u.name, u.phone, u.avatar
                FROM riders r JOIN users u ON r.user_id = u.id
                WHERE r.id = ?
                """,
                (order["rider_id"],),
            ).fetchone()
        )
    order["store"] = store
    order["customer"] = customer
    order["rider"] = rider
    return order


class KadalCartHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        # Suppress noisy default HTTP logs unless debugging
        if os.environ.get("KADALCART_VERBOSE") == "1":
            super().log_message(format, *args)

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def _send_json(self, data: Any, status: int = 200) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_error_json(self, message: str, status: int = 400) -> None:
        self._send_json({"error": message}, status=status)

    def _read_json_body(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        if not raw.strip():
            return {}
        return json.loads(raw)

    def _current_user(self, conn: sqlite3.Connection) -> Optional[Dict[str, Any]]:
        auth_header = self.headers.get("Authorization", "")
        token = ""
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()
        if not token:
            parsed = urlparse(self.path)
            qs = parse_qs(parsed.query)
            token = qs.get("token", [""])[0]
        claims = verify_token(token)
        if not claims:
            return None
        user = row_to_dict(
            conn.execute(
                "SELECT id, name, email, phone, role, avatar, address, island, wallet_balance, is_active FROM users WHERE id = ?",
                (claims["uid"],),
            ).fetchone()
        )
        if not user or not user["is_active"]:
            return None
        return user

    def _require_user(self, conn: sqlite3.Connection, roles: Optional[List[str]] = None) -> Optional[Dict[str, Any]]:
        user = self._current_user(conn)
        if not user:
            self._send_error_json("Authentication required", 401)
            return None
        if roles and user["role"] not in roles:
            self._send_error_json(f"Requires role: {', '.join(roles)}", 403)
            return None
        return user

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path == "/api/events":
            self._handle_sse()
            return

        if path.startswith("/api/"):
            conn = get_conn()
            try:
                self._route_get_api(conn, path, qs)
            except Exception as exc:
                self._send_error_json(f"Server error: {exc}", 500)
            finally:
                conn.close()
            return

        self._serve_static(path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        conn = get_conn()
        try:
            body = self._read_json_body()
            self._route_post_api(conn, path, body)
        except json.JSONDecodeError:
            self._send_error_json("Invalid JSON body", 400)
        except Exception as exc:
            self._send_error_json(f"Server error: {exc}", 500)
        finally:
            conn.close()

    def do_PATCH(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        conn = get_conn()
        try:
            body = self._read_json_body()
            self._route_patch_api(conn, path, body)
        except json.JSONDecodeError:
            self._send_error_json("Invalid JSON body", 400)
        except Exception as exc:
            self._send_error_json(f"Server error: {exc}", 500)
        finally:
            conn.close()

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        conn = get_conn()
        try:
            m = re.fullmatch(r"/api/items/(\d+)", path)
            if m:
                user = self._require_user(conn, ["partner", "admin"])
                if not user:
                    return
                item_id = int(m.group(1))
                item = row_to_dict(
                    conn.execute(
                        """
                        SELECT m.*, s.owner_id FROM menu_items m
                        JOIN stores s ON m.store_id = s.id
                        WHERE m.id = ?
                        """,
                        (item_id,),
                    ).fetchone()
                )
                if not item:
                    self._send_error_json("Item not found", 404)
                    return
                if user["role"] == "partner" and item["owner_id"] != user["id"]:
                    self._send_error_json("Not authorized for this store", 403)
                    return
                with _DB_LOCK:
                    conn.execute("DELETE FROM menu_items WHERE id = ?", (item_id,))
                    conn.commit()
                EVENT_BUS.publish("catalog_updated", {"store_id": item["store_id"]})
                self._send_json({"deleted": True, "id": item_id})
                return
            self._send_error_json("Endpoint not found", 404)
        finally:
            conn.close()

    def _handle_sse(self) -> None:
        self.send_response(200)
        self._send_cors_headers()
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        q = EVENT_BUS.subscribe()
        try:
            hello = json.dumps({"type": "connected", "ts": now_iso()})
            self.wfile.write(f"data: {hello}\n\n".encode("utf-8"))
            self.wfile.flush()
            while True:
                try:
                    event = q.get(timeout=15)
                    msg = json.dumps(event, ensure_ascii=False)
                    self.wfile.write(f"data: {msg}\n\n".encode("utf-8"))
                    self.wfile.flush()
                except queue.Empty:
                    self.wfile.write(b": heartbeat\n\n")
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            EVENT_BUS.unsubscribe(q)

    def _serve_static(self, path: str) -> None:
        routes = {
            "/": "index.html",
            "/admin": "admin.html",
            "/customer": "customer.html",
            "/partner": "partner.html",
            "/rider": "rider.html",
            "/install": "install.html",
        }
        rel = routes.get(path, path.lstrip("/"))
        safe_path = os.path.normpath(os.path.join(WEB_DIR, rel))
        if not safe_path.startswith(os.path.normpath(WEB_DIR)) or not os.path.isfile(safe_path):
            self.send_error(404, "File not found")
            return

        ctype, _ = mimetypes.guess_type(safe_path)
        with open(safe_path, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", f"{ctype or 'application/octet-stream'}; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # ---------------- GET API ROUTES ----------------
    def _route_get_api(self, conn: sqlite3.Connection, path: str, qs: Dict[str, List[str]]) -> None:
        if path == "/api/health":
            self._send_json({"ok": True, "service": "kadalcart-api", "time": now_iso()})
            return

        if path == "/api/auth/me":
            user = self._require_user(conn)
            if not user:
                return
            extra: Dict[str, Any] = {}
            if user["role"] == "rider":
                extra["rider"] = row_to_dict(conn.execute("SELECT * FROM riders WHERE user_id = ?", (user["id"],)).fetchone())
            elif user["role"] == "partner":
                extra["stores"] = rows_to_list(conn.execute("SELECT * FROM stores WHERE owner_id = ?", (user["id"],)).fetchall())
            self._send_json({"user": user, **extra})
            return

        if path == "/api/demo-accounts":
            users = rows_to_list(
                conn.execute(
                    "SELECT id, name, email, role, avatar, address, island FROM users WHERE is_active = 1 ORDER BY role, id"
                ).fetchall()
            )
            self._send_json({"accounts": users})
            return

        if path == "/api/settings":
            self._send_json({"settings": get_settings_map(conn)})
            return

        if path == "/api/islands":
            self._send_json({"islands": LAKSHADWEEP_ISLANDS})
            return

        if path == "/api/stores":
            store_type = qs.get("type", [""])[0]
            island = qs.get("island", [""])[0].strip()
            search = qs.get("search", [""])[0].strip().lower()
            veg_only = qs.get("veg", ["0"])[0] == "1"
            include_all = qs.get("include_all", ["0"])[0] == "1"
            owner_id = qs.get("owner_id", [""])[0]

            clauses = []
            params: List[Any] = []
            if not include_all:
                clauses.append("is_approved = 1")
            if store_type in ("food", "grocery"):
                clauses.append("store_type = ?")
                params.append(store_type)
            if island and island.lower() != "all":
                clauses.append("LOWER(island) = ?")
                params.append(island.lower())
            if veg_only:
                clauses.append("is_pure_veg = 1")
            if owner_id:
                clauses.append("owner_id = ?")
                params.append(int(owner_id))
            if search:
                clauses.append("(LOWER(name) LIKE ? OR LOWER(cuisine_or_category) LIKE ? OR LOWER(area) LIKE ? OR LOWER(island) LIKE ?)")
                like = f"%{search}%"
                params.extend([like, like, like, like])

            where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
            stores = rows_to_list(
                conn.execute(f"SELECT * FROM stores {where} ORDER BY is_featured DESC, rating DESC", params).fetchall()
            )
            for s in stores:
                s["item_count"] = conn.execute(
                    "SELECT COUNT(*) FROM menu_items WHERE store_id = ? AND in_stock = 1", (s["id"],)
                ).fetchone()[0]
            self._send_json({"stores": stores})
            return

        m = re.fullmatch(r"/api/stores/(\d+)", path)
        if m:
            store_id = int(m.group(1))
            store = row_to_dict(conn.execute("SELECT * FROM stores WHERE id = ?", (store_id,)).fetchone())
            if not store:
                self._send_error_json("Store not found", 404)
                return
            items = rows_to_list(
                conn.execute("SELECT * FROM menu_items WHERE store_id = ? ORDER BY is_bestseller DESC, category, id", (store_id,)).fetchall()
            )
            self._send_json({"store": store, "items": items})
            return

        if path == "/api/promos":
            include_all = qs.get("include_all", ["0"])[0] == "1"
            sql = "SELECT * FROM promos ORDER BY id DESC" if include_all else "SELECT * FROM promos WHERE is_active = 1 ORDER BY id DESC"
            self._send_json({"promos": rows_to_list(conn.execute(sql).fetchall())})
            return

        if path == "/api/orders":
            user = self._require_user(conn)
            if not user:
                return
            role = user["role"]
            if role == "customer":
                rows = conn.execute("SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC", (user["id"],)).fetchall()
            elif role == "partner":
                rows = conn.execute(
                    """
                    SELECT o.* FROM orders o
                    JOIN stores s ON o.store_id = s.id
                    WHERE s.owner_id = ?
                    ORDER BY o.id DESC
                    """,
                    (user["id"],),
                ).fetchall()
            elif role == "rider":
                rider = row_to_dict(conn.execute("SELECT * FROM riders WHERE user_id = ?", (user["id"],)).fetchone())
                if not rider:
                    self._send_json({"orders": [], "available_orders": []})
                    return
                my_rows = conn.execute(
                    "SELECT * FROM orders WHERE rider_id = ? ORDER BY id DESC",
                    (rider["id"],),
                ).fetchall()
                avail_rows = conn.execute(
                    """
                    SELECT * FROM orders
                    WHERE rider_id IS NULL
                      AND status IN ('confirmed', 'preparing', 'ready_for_pickup')
                    ORDER BY id ASC
                    """
                ).fetchall()
                self._send_json(
                    {
                        "orders": [hydrate_order(conn, r) for r in my_rows],
                        "available_orders": [hydrate_order(conn, r) for r in avail_rows],
                    }
                )
                return
            else:  # admin
                status_filter = qs.get("status", [""])[0]
                if status_filter:
                    rows = conn.execute("SELECT * FROM orders WHERE status = ? ORDER BY id DESC", (status_filter,)).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM orders ORDER BY id DESC").fetchall()

            self._send_json({"orders": [hydrate_order(conn, r) for r in rows]})
            return

        m = re.fullmatch(r"/api/orders/(\d+)", path)
        if m:
            user = self._require_user(conn)
            if not user:
                return
            order_id = int(m.group(1))
            row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
            if not row:
                self._send_error_json("Order not found", 404)
                return
            order = hydrate_order(conn, row)
            if user["role"] == "customer" and order["customer_id"] != user["id"]:
                self._send_error_json("Forbidden", 403)
                return
            self._send_json({"order": order})
            return

        if path == "/api/riders":
            user = self._require_user(conn, ["admin", "partner", "rider"])
            if not user:
                return
            riders = rows_to_list(
                conn.execute(
                    """
                    SELECT r.*, u.name, u.email, u.phone, u.avatar, u.is_active
                    FROM riders r JOIN users u ON r.user_id = u.id
                    ORDER BY r.is_online DESC, r.id ASC
                    """
                ).fetchall()
            )
            self._send_json({"riders": riders})
            return

        if path == "/api/admin/overview":
            user = self._require_user(conn, ["admin"])
            if not user:
                return
            self._send_json(self._build_admin_overview(conn))
            return

        if path == "/api/admin/users":
            user = self._require_user(conn, ["admin"])
            if not user:
                return
            users = rows_to_list(
                conn.execute(
                    "SELECT id, name, email, phone, role, avatar, address, island, wallet_balance, is_active, created_at FROM users ORDER BY id DESC"
                ).fetchall()
            )
            self._send_json({"users": users})
            return

        if path == "/api/admin/export-db":
            user = self._require_user(conn, ["admin"])
            if not user:
                return
            orders_full = [hydrate_order(conn, r) for r in conn.execute("SELECT * FROM orders ORDER BY id ASC").fetchall()]
            snapshot = {
                "islands": LAKSHADWEEP_ISLANDS,
                "users": rows_to_list(conn.execute("SELECT id, name, email, phone, role, avatar, address, island, wallet_balance, is_active, created_at FROM users ORDER BY id ASC").fetchall()),
                "riders": rows_to_list(conn.execute("SELECT * FROM riders ORDER BY id ASC").fetchall()),
                "stores": rows_to_list(conn.execute("SELECT * FROM stores ORDER BY id ASC").fetchall()),
                "items": rows_to_list(conn.execute("SELECT * FROM menu_items ORDER BY id ASC").fetchall()),
                "promos": rows_to_list(conn.execute("SELECT * FROM promos ORDER BY id ASC").fetchall()),
                "settings": get_settings_map(conn),
                "orders": orders_full,
            }
            self._send_json(snapshot)
            return

        self._send_error_json("API endpoint not found", 404)

    # ---------------- POST API ROUTES ----------------
    def _route_post_api(self, conn: sqlite3.Connection, path: str, body: Dict[str, Any]) -> None:
        if path == "/api/auth/login":
            email = (body.get("email") or "").strip().lower()
            password = body.get("password") or ""
            user = row_to_dict(conn.execute("SELECT * FROM users WHERE LOWER(email) = ?", (email,)).fetchone())
            if not user or user["password_hash"] != hash_password(password):
                self._send_error_json("Invalid email or password", 401)
                return
            if not user["is_active"]:
                self._send_error_json("Account is suspended", 403)
                return
            token = create_token(user)
            user_safe = {k: v for k, v in user.items() if k != "password_hash"}
            self._send_json({"token": token, "user": user_safe})
            return

        if path == "/api/auth/demo-login":
            user_id = body.get("user_id")
            role = body.get("role")
            if user_id:
                user = row_to_dict(conn.execute("SELECT * FROM users WHERE id = ?", (int(user_id),)).fetchone())
            elif role:
                user = row_to_dict(conn.execute("SELECT * FROM users WHERE role = ? ORDER BY id LIMIT 1", (role,)).fetchone())
            else:
                user = None
            if not user:
                self._send_error_json("Demo user not found", 404)
                return
            token = create_token(user)
            user_safe = {k: v for k, v in user.items() if k != "password_hash"}
            self._send_json({"token": token, "user": user_safe})
            return

        if path == "/api/auth/register":
            name = (body.get("name") or "").strip()
            email = (body.get("email") or "").strip().lower()
            phone = (body.get("phone") or "+91-9447000000").strip()
            password = body.get("password") or "demo123"
            role = body.get("role") or "customer"
            island = (body.get("island") or "Kavaratti").strip()
            if role not in ("customer", "partner", "rider"):
                self._send_error_json("Invalid role for registration", 400)
                return
            if not name or not email:
                self._send_error_json("Name and email are required", 400)
                return
            with _DB_LOCK:
                existing = conn.execute("SELECT id FROM users WHERE LOWER(email) = ?", (email,)).fetchone()
                if existing:
                    self._send_error_json("Email already registered", 409)
                    return
                ts = now_iso()
                avatar = {"customer": "🧑", "partner": "🏪", "rider": "🛵"}[role]
                cur = conn.execute(
                    """
                    INSERT INTO users (name, email, phone, password_hash, role, avatar, address, island, wallet_balance, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (name, email, phone, hash_password(password), role, avatar, body.get("address", f"{island} Island"), island, 500.0 if role == "customer" else 0.0, ts),
                )
                uid = cur.lastrowid
                if role == "rider":
                    conn.execute(
                        """
                        INSERT INTO riders (user_id, vehicle_type, vehicle_number, zone, is_online, is_available, is_approved)
                        VALUES (?, ?, ?, ?, 1, 1, 1)
                        """,
                        (uid, body.get("vehicle_type", "E-Scooter"), body.get("vehicle_number", f"LD-01-KC-{1000+uid}"), body.get("zone") or island),
                    )
                elif role == "partner" and (body.get("store_name") or "").strip():
                    stype = body.get("store_type") if body.get("store_type") in ("food", "grocery") else "food"
                    conn.execute(
                        """
                        INSERT INTO stores (
                            owner_id, name, store_type, cuisine_or_category, description, address, area, island,
                            prep_time_mins, cost_for_two, is_pure_veg, is_open, is_featured, is_approved,
                            commission_rate, banner_color, image_emoji, offer_tag, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 1, 1, ?, ?, ?, ?, ?)
                        """,
                        (
                            uid,
                            body.get("store_name").strip(),
                            stype,
                            body.get("cuisine_or_category", "Island Cuisine" if stype == "food" else "Island Essentials"),
                            body.get("description", f"Serving {island} Island"),
                            body.get("address", f"Main Jetty Road, {island}"),
                            body.get("area", island),
                            island,
                            20 if stype == "food" else 12,
                            350,
                            0.16 if stype == "food" else 0.12,
                            "#0B3B66" if stype == "food" else "#00A8B5",
                            "🍽️" if stype == "food" else "🛒",
                            "NEW ISLAND PARTNER",
                            ts,
                        ),
                    )
                conn.commit()
                user = row_to_dict(conn.execute("SELECT id, name, email, phone, role, avatar, address, island, wallet_balance, is_active FROM users WHERE id = ?", (uid,)).fetchone())
            token = create_token(user)
            EVENT_BUS.publish("catalog_updated", {"user_id": uid})
            self._send_json({"token": token, "user": user}, 201)
            return

        if path == "/api/promos/validate":
            code = (body.get("code") or "").strip().upper()
            subtotal = float(body.get("subtotal") or 0)
            store_type = body.get("store_type") or "all"
            promo = row_to_dict(conn.execute("SELECT * FROM promos WHERE UPPER(code) = ? AND is_active = 1", (code,)).fetchone())
            if not promo:
                self._send_error_json("Invalid or expired promo code", 404)
                return
            if promo["applicable_type"] != "all" and store_type != "all" and promo["applicable_type"] != store_type:
                self._send_error_json(f"Code only valid for {promo['applicable_type']} orders", 400)
                return
            if subtotal < float(promo["min_order"]):
                self._send_error_json(f"Add items worth ₹{int(promo['min_order'] - subtotal)} more to apply {promo['code']}", 400)
                return
            disc = (
                min(subtotal * (float(promo["discount_value"]) / 100.0), float(promo["max_discount"]))
                if promo["discount_type"] == "percent"
                else min(float(promo["discount_value"]), subtotal)
            )
            self._send_json({"valid": True, "promo": promo, "discount": round(disc, 2)})
            return

        if path == "/api/orders/quote":
            store_id = int(body.get("store_id") or 0)
            items_in = body.get("items") or []
            promo_code = body.get("promo_code") or ""
            tip = float(body.get("tip_amount") or 0)
            quote, err = calculate_quote(conn, store_id, items_in, promo_code, tip)
            if err:
                self._send_error_json(err, 400)
                return
            self._send_json({"quote": quote})
            return

        if path == "/api/orders":
            user = self._require_user(conn, ["customer", "admin"])
            if not user:
                return
            settings = get_settings_map(conn)
            if settings.get("maintenance_mode") == "true" and user["role"] != "admin":
                self._send_error_json("Platform is currently in maintenance mode", 503)
                return

            store_id = int(body.get("store_id") or 0)
            items_in = body.get("items") or []
            promo_code = body.get("promo_code") or ""
            tip = float(body.get("tip_amount") or 0)
            delivery_address = (body.get("delivery_address") or user.get("address") or "").strip()
            if not delivery_address:
                self._send_error_json("Delivery address is required", 400)
                return
            payment_method = body.get("payment_method") or "UPI"
            customer_note = (body.get("customer_note") or "").strip()

            with _DB_LOCK:
                quote, err = calculate_quote(conn, store_id, items_in, promo_code, tip)
                if err or not quote:
                    self._send_error_json(err or "Invalid order", 400)
                    return

                ts = now_iso()
                otp = f"{random.randint(1000, 9999)}"
                next_num = conn.execute("SELECT COALESCE(MAX(id), 0) + 1001 FROM orders").fetchone()[0]
                order_code = f"KC-{next_num}"

                rider_id = None
                initial_status = "placed"
                if settings.get("auto_assign_riders") == "true":
                    avail_rider = conn.execute(
                        "SELECT id FROM riders WHERE is_online = 1 AND is_available = 1 AND is_approved = 1 ORDER BY total_deliveries ASC LIMIT 1"
                    ).fetchone()
                    if avail_rider:
                        rider_id = avail_rider["id"]

                cur = conn.execute(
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
                        order_code,
                        user["id"],
                        store_id,
                        rider_id,
                        quote["store"]["store_type"],
                        initial_status,
                        delivery_address,
                        body.get("island") or quote["store"].get("island") or "Kavaratti",
                        payment_method,
                        "pending" if payment_method == "COD" else "paid",
                        quote["subtotal"],
                        quote["discount"],
                        quote["promo_code"],
                        quote["delivery_fee"],
                        quote["platform_fee"],
                        quote["tax_amount"],
                        quote["tip_amount"],
                        quote["total_amount"],
                        quote["commission_amount"],
                        quote["store_payout"],
                        quote["rider_payout"],
                        otp,
                        customer_note,
                        ts,
                        ts,
                    ),
                )
                order_id = cur.lastrowid

                for item in quote["items"]:
                    conn.execute(
                        "INSERT INTO order_items (order_id, menu_item_id, item_name, unit_price, quantity, is_veg) VALUES (?, ?, ?, ?, ?, ?)",
                        (order_id, item["menu_item_id"], item["item_name"], item["unit_price"], item["quantity"], item["is_veg"]),
                    )
                    conn.execute(
                        "UPDATE menu_items SET stock_qty = MAX(0, stock_qty - ?), in_stock = CASE WHEN stock_qty - ? <= 0 THEN 0 ELSE in_stock END WHERE id = ?",
                        (item["quantity"], item["quantity"], item["menu_item_id"]),
                    )

                conn.execute(
                    "INSERT INTO order_events (order_id, status, actor_role, note, created_at) VALUES (?, ?, ?, ?, ?)",
                    (order_id, "placed", user["role"], f"Order {order_code} placed via {payment_method}", ts),
                )
                conn.commit()
                order = hydrate_order(conn, conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone())

            EVENT_BUS.publish("order_created", {"order_id": order["id"], "order_code": order["order_code"], "store_id": store_id})
            self._send_json({"order": order}, 201)
            return

        # Order status transition
        m = re.fullmatch(r"/api/orders/(\d+)/status", path)
        if m:
            user = self._require_user(conn)
            if not user:
                return
            order_id = int(m.group(1))
            new_status = (body.get("status") or "").strip()
            note = (body.get("note") or "").strip()
            otp_input = (body.get("otp") or "").strip()
            self._transition_order_status(conn, user, order_id, new_status, note, otp_input)
            return

        # Rider claims order
        m = re.fullmatch(r"/api/orders/(\d+)/claim", path)
        if m:
            user = self._require_user(conn, ["rider"])
            if not user:
                return
            order_id = int(m.group(1))
            with _DB_LOCK:
                rider = row_to_dict(conn.execute("SELECT * FROM riders WHERE user_id = ?", (user["id"],)).fetchone())
                if not rider or not rider["is_approved"]:
                    self._send_error_json("Rider not approved", 403)
                    return
                if not rider["is_online"]:
                    self._send_error_json("Go online first to accept deliveries", 400)
                    return
                order = row_to_dict(conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone())
                if not order:
                    self._send_error_json("Order not found", 404)
                    return
                if order["rider_id"] is not None:
                    self._send_error_json("Order already claimed by another rider", 409)
                    return
                if order["status"] in ("delivered", "cancelled"):
                    self._send_error_json("Order is already closed", 400)
                    return
                ts = now_iso()
                next_status = "rider_assigned" if order["status"] in ("confirmed", "preparing", "ready_for_pickup") else order["status"]
                conn.execute(
                    "UPDATE orders SET rider_id = ?, status = ?, updated_at = ? WHERE id = ?",
                    (rider["id"], next_status, ts, order_id),
                )
                conn.execute(
                    "UPDATE riders SET is_available = 0 WHERE id = ?",
                    (rider["id"],),
                )
                conn.execute(
                    "INSERT INTO order_events (order_id, status, actor_role, note, created_at) VALUES (?, ?, ?, ?, ?)",
                    (order_id, next_status, "rider", f"{user['name']} accepted delivery", ts),
                )
                conn.commit()
                hydrated = hydrate_order(conn, conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone())
            EVENT_BUS.publish("order_updated", {"order_id": order_id, "status": hydrated["status"]})
            self._send_json({"order": hydrated})
            return

        # Admin assigns rider manually
        m = re.fullmatch(r"/api/orders/(\d+)/assign-rider", path)
        if m:
            user = self._require_user(conn, ["admin"])
            if not user:
                return
            order_id = int(m.group(1))
            rider_id = int(body.get("rider_id") or 0)
            with _DB_LOCK:
                order = row_to_dict(conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone())
                rider = row_to_dict(
                    conn.execute(
                        "SELECT r.*, u.name FROM riders r JOIN users u ON r.user_id = u.id WHERE r.id = ?",
                        (rider_id,),
                    ).fetchone()
                )
                if not order or not rider:
                    self._send_error_json("Order or rider not found", 404)
                    return
                ts = now_iso()
                next_status = "rider_assigned" if order["status"] in ("placed", "confirmed", "preparing", "ready_for_pickup") else order["status"]
                conn.execute(
                    "UPDATE orders SET rider_id = ?, status = ?, updated_at = ? WHERE id = ?",
                    (rider_id, next_status, ts, order_id),
                )
                conn.execute(
                    "INSERT INTO order_events (order_id, status, actor_role, note, created_at) VALUES (?, ?, ?, ?, ?)",
                    (order_id, next_status, "admin", f"Admin assigned rider {rider['name']}", ts),
                )
                conn.commit()
                hydrated = hydrate_order(conn, conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone())
            EVENT_BUS.publish("order_updated", {"order_id": order_id, "status": hydrated["status"]})
            self._send_json({"order": hydrated})
            return

        # Rate delivered order
        m = re.fullmatch(r"/api/orders/(\d+)/rate", path)
        if m:
            user = self._require_user(conn, ["customer"])
            if not user:
                return
            order_id = int(m.group(1))
            r_store = max(1, min(5, int(body.get("rating_store") or 5)))
            r_rider = max(1, min(5, int(body.get("rating_rider") or 5)))
            with _DB_LOCK:
                order = row_to_dict(conn.execute("SELECT * FROM orders WHERE id = ? AND customer_id = ?", (order_id, user["id"])).fetchone())
                if not order:
                    self._send_error_json("Order not found", 404)
                    return
                if order["status"] != "delivered":
                    self._send_error_json("You can only rate delivered orders", 400)
                    return
                conn.execute(
                    "UPDATE orders SET rating_store = ?, rating_rider = ? WHERE id = ?",
                    (r_store, r_rider, order_id),
                )
                conn.execute(
                    "UPDATE stores SET rating = ROUND((rating * rating_count + ?) / (rating_count + 1), 2), rating_count = rating_count + 1 WHERE id = ?",
                    (r_store, order["store_id"]),
                )
                conn.commit()
                hydrated = hydrate_order(conn, conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone())
            self._send_json({"order": hydrated})
            return

        # Create store (Admin or Partner)
        if path == "/api/stores":
            user = self._require_user(conn, ["admin", "partner"])
            if not user:
                return
            owner_id = int(body.get("owner_id") or user["id"]) if user["role"] == "admin" else user["id"]
            name = (body.get("name") or "").strip()
            store_type = body.get("store_type") or "food"
            if not name or store_type not in ("food", "grocery"):
                self._send_error_json("Valid name and store_type (food/grocery) required", 400)
                return
            with _DB_LOCK:
                cur = conn.execute(
                    """
                    INSERT INTO stores (
                        owner_id, name, store_type, cuisine_or_category, description, address, area, island,
                        prep_time_mins, cost_for_two, is_pure_veg, is_open, is_featured, is_approved,
                        commission_rate, banner_color, image_emoji, offer_tag, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?, ?, ?, ?, ?)
                    """,
                    (
                        owner_id,
                        name,
                        store_type,
                        body.get("cuisine_or_category", "Island Cuisine" if store_type == "food" else "Island Essentials"),
                        body.get("description", ""),
                        body.get("address", "Main Jetty Road"),
                        body.get("area", "Central"),
                        body.get("island", "Kavaratti"),
                        int(body.get("prep_time_mins") or (22 if store_type == "food" else 12)),
                        int(body.get("cost_for_two") or 350),
                        1 if body.get("is_pure_veg") else 0,
                        1 if body.get("is_featured") else 0,
                        float(body.get("commission_rate") or (0.16 if store_type == "food" else 0.12)),
                        body.get("banner_color", "#0B3B66" if store_type == "food" else "#00A8B5"),
                        body.get("image_emoji", "🍽️" if store_type == "food" else "🛒"),
                        body.get("offer_tag", "NEW ISLAND PARTNER"),
                        now_iso(),
                    ),
                )
                conn.commit()
                store = row_to_dict(conn.execute("SELECT * FROM stores WHERE id = ?", (cur.lastrowid,)).fetchone())
            EVENT_BUS.publish("catalog_updated", {"store_id": store["id"]})
            self._send_json({"store": store}, 201)
            return

        # Add menu/grocery item to store
        m = re.fullmatch(r"/api/stores/(\d+)/items", path)
        if m:
            user = self._require_user(conn, ["admin", "partner"])
            if not user:
                return
            store_id = int(m.group(1))
            store = row_to_dict(conn.execute("SELECT * FROM stores WHERE id = ?", (store_id,)).fetchone())
            if not store:
                self._send_error_json("Store not found", 404)
                return
            if user["role"] == "partner" and store["owner_id"] != user["id"]:
                self._send_error_json("Not authorized for this store", 403)
                return
            name = (body.get("name") or "").strip()
            price = float(body.get("price") or 0)
            if not name or price <= 0:
                self._send_error_json("Item name and positive price required", 400)
                return
            with _DB_LOCK:
                cur = conn.execute(
                    """
                    INSERT INTO menu_items (
                        store_id, name, category, description, price, original_price, unit,
                        is_veg, is_bestseller, in_stock, stock_qty, image_emoji
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        store_id,
                        name,
                        body.get("category", "Specials"),
                        body.get("description", ""),
                        price,
                        float(body["original_price"]) if body.get("original_price") else None,
                        body.get("unit", "1 serving"),
                        1 if body.get("is_veg", True) else 0,
                        1 if body.get("is_bestseller") else 0,
                        1 if body.get("in_stock", True) else 0,
                        int(body.get("stock_qty") or 50),
                        body.get("image_emoji", "🍲" if store["store_type"] == "food" else "🛍️"),
                    ),
                )
                conn.commit()
                item = row_to_dict(conn.execute("SELECT * FROM menu_items WHERE id = ?", (cur.lastrowid,)).fetchone())
            EVENT_BUS.publish("catalog_updated", {"store_id": store_id})
            self._send_json({"item": item}, 201)
            return

        if path == "/api/promos":
            user = self._require_user(conn, ["admin"])
            if not user:
                return
            code = (body.get("code") or "").strip().upper()
            title = (body.get("title") or "").strip()
            if not code or not title:
                self._send_error_json("Code and title are required", 400)
                return
            with _DB_LOCK:
                cur = conn.execute(
                    """
                    INSERT INTO promos (code, title, discount_type, discount_value, min_order, max_discount, applicable_type, is_active)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
                    """,
                    (
                        code,
                        title,
                        body.get("discount_type", "flat"),
                        float(body.get("discount_value") or 50),
                        float(body.get("min_order") or 199),
                        float(body.get("max_discount") or 100),
                        body.get("applicable_type", "all"),
                    ),
                )
                conn.commit()
                promo = row_to_dict(conn.execute("SELECT * FROM promos WHERE id = ?", (cur.lastrowid,)).fetchone())
            self._send_json({"promo": promo}, 201)
            return

        if path == "/api/riders":
            user = self._require_user(conn, ["admin"])
            if not user:
                return
            name = (body.get("name") or "").strip()
            email = (body.get("email") or "").strip().lower()
            phone = (body.get("phone") or "+91-9700000000").strip()
            if not name or not email:
                self._send_error_json("Rider name and email required", 400)
                return
            with _DB_LOCK:
                if conn.execute("SELECT id FROM users WHERE LOWER(email) = ?", (email,)).fetchone():
                    self._send_error_json("Email already exists", 409)
                    return
                cur = conn.execute(
                    "INSERT INTO users (name, email, phone, password_hash, role, avatar, address, island, created_at) VALUES (?, ?, ?, ?, 'rider', '🛵', ?, ?, ?)",
                    (name, email, phone, hash_password(body.get("password") or "demo123"), body.get("zone", "Kavaratti"), body.get("zone", "Kavaratti"), now_iso()),
                )
                uid = cur.lastrowid
                rcur = conn.execute(
                    "INSERT INTO riders (user_id, vehicle_type, vehicle_number, zone, is_online, is_available, is_approved) VALUES (?, ?, ?, ?, 1, 1, 1)",
                    (uid, body.get("vehicle_type", "E-Scooter"), body.get("vehicle_number", f"LD-01-KC-{2000+uid}"), body.get("zone", "Kavaratti")),
                )
                conn.commit()
                rider = row_to_dict(
                    conn.execute(
                        "SELECT r.*, u.name, u.email, u.phone, u.avatar FROM riders r JOIN users u ON r.user_id = u.id WHERE r.id = ?",
                        (rcur.lastrowid,),
                    ).fetchone()
                )
            EVENT_BUS.publish("rider_updated", {"rider_id": rider["id"]})
            self._send_json({"rider": rider}, 201)
            return

        self._send_error_json("API endpoint not found", 404)

    # ---------------- PATCH API ROUTES ----------------
    def _route_patch_api(self, conn: sqlite3.Connection, path: str, body: Dict[str, Any]) -> None:
        m = re.fullmatch(r"/api/stores/(\d+)", path)
        if m:
            user = self._require_user(conn, ["admin", "partner"])
            if not user:
                return
            store_id = int(m.group(1))
            store = row_to_dict(conn.execute("SELECT * FROM stores WHERE id = ?", (store_id,)).fetchone())
            if not store:
                self._send_error_json("Store not found", 404)
                return
            if user["role"] == "partner" and store["owner_id"] != user["id"]:
                self._send_error_json("Not authorized for this store", 403)
                return

            allowed = ["is_open", "prep_time_mins", "offer_tag", "description"]
            if user["role"] == "admin":
                allowed.extend(["is_approved", "is_featured", "commission_rate", "name", "area", "island"])
            updates = []
            vals: List[Any] = []
            for field in allowed:
                if field in body:
                    updates.append(f"{field} = ?")
                    val = body[field]
                    if field in ("is_open", "is_approved", "is_featured"):
                        val = 1 if val else 0
                    vals.append(val)
            if not updates:
                self._send_error_json("No valid fields to update", 400)
                return
            vals.append(store_id)
            with _DB_LOCK:
                conn.execute(f"UPDATE stores SET {', '.join(updates)} WHERE id = ?", vals)
                conn.commit()
                updated = row_to_dict(conn.execute("SELECT * FROM stores WHERE id = ?", (store_id,)).fetchone())
            EVENT_BUS.publish("catalog_updated", {"store_id": store_id})
            self._send_json({"store": updated})
            return

        m = re.fullmatch(r"/api/items/(\d+)", path)
        if m:
            user = self._require_user(conn, ["admin", "partner"])
            if not user:
                return
            item_id = int(m.group(1))
            item = row_to_dict(
                conn.execute(
                    "SELECT m.*, s.owner_id FROM menu_items m JOIN stores s ON m.store_id = s.id WHERE m.id = ?",
                    (item_id,),
                ).fetchone()
            )
            if not item:
                self._send_error_json("Item not found", 404)
                return
            if user["role"] == "partner" and item["owner_id"] != user["id"]:
                self._send_error_json("Not authorized for this store", 403)
                return

            allowed = ["name", "category", "description", "price", "original_price", "unit", "is_veg", "is_bestseller", "in_stock", "stock_qty"]
            updates = []
            vals: List[Any] = []
            for field in allowed:
                if field in body:
                    updates.append(f"{field} = ?")
                    val = body[field]
                    if field in ("is_veg", "is_bestseller", "in_stock"):
                        val = 1 if val else 0
                    vals.append(val)
            if not updates:
                self._send_error_json("No valid fields to update", 400)
                return
            vals.append(item_id)
            with _DB_LOCK:
                conn.execute(f"UPDATE menu_items SET {', '.join(updates)} WHERE id = ?", vals)
                conn.commit()
                updated = row_to_dict(conn.execute("SELECT * FROM menu_items WHERE id = ?", (item_id,)).fetchone())
            EVENT_BUS.publish("catalog_updated", {"store_id": item["store_id"]})
            self._send_json({"item": updated})
            return

        m = re.fullmatch(r"/api/riders/(\d+)", path)
        if m:
            user = self._require_user(conn, ["admin", "rider"])
            if not user:
                return
            rider_id = int(m.group(1))
            rider = row_to_dict(conn.execute("SELECT * FROM riders WHERE id = ?", (rider_id,)).fetchone())
            if not rider:
                self._send_error_json("Rider not found", 404)
                return
            if user["role"] == "rider" and rider["user_id"] != user["id"]:
                self._send_error_json("Forbidden", 403)
                return
            allowed = ["is_online", "is_available", "zone"]
            if user["role"] == "admin":
                allowed.extend(["is_approved", "vehicle_type", "vehicle_number"])
            updates = []
            vals: List[Any] = []
            for field in allowed:
                if field in body:
                    updates.append(f"{field} = ?")
                    val = body[field]
                    if field in ("is_online", "is_available", "is_approved"):
                        val = 1 if val else 0
                    vals.append(val)
            if not updates:
                self._send_error_json("No valid fields to update", 400)
                return
            vals.append(rider_id)
            with _DB_LOCK:
                conn.execute(f"UPDATE riders SET {', '.join(updates)} WHERE id = ?", vals)
                conn.commit()
                updated = row_to_dict(
                    conn.execute(
                        "SELECT r.*, u.name, u.email, u.phone, u.avatar FROM riders r JOIN users u ON r.user_id = u.id WHERE r.id = ?",
                        (rider_id,),
                    ).fetchone()
                )
            EVENT_BUS.publish("rider_updated", {"rider_id": rider_id})
            self._send_json({"rider": updated})
            return

        m = re.fullmatch(r"/api/promos/(\d+)", path)
        if m:
            user = self._require_user(conn, ["admin"])
            if not user:
                return
            promo_id = int(m.group(1))
            with _DB_LOCK:
                conn.execute("UPDATE promos SET is_active = ? WHERE id = ?", (1 if body.get("is_active") else 0, promo_id))
                conn.commit()
                promo = row_to_dict(conn.execute("SELECT * FROM promos WHERE id = ?", (promo_id,)).fetchone())
            self._send_json({"promo": promo})
            return

        m = re.fullmatch(r"/api/admin/users/(\d+)", path)
        if m:
            user = self._require_user(conn, ["admin"])
            if not user:
                return
            uid = int(m.group(1))
            with _DB_LOCK:
                conn.execute("UPDATE users SET is_active = ? WHERE id = ?", (1 if body.get("is_active") else 0, uid))
                conn.commit()
                target = row_to_dict(conn.execute("SELECT id, name, email, role, is_active FROM users WHERE id = ?", (uid,)).fetchone())
            self._send_json({"user": target})
            return

        if path == "/api/settings":
            user = self._require_user(conn, ["admin"])
            if not user:
                return
            with _DB_LOCK:
                for k, v in body.items():
                    conn.execute(
                        "INSERT INTO platform_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (str(k), str(v)),
                    )
                conn.commit()
            settings = get_settings_map(conn)
            EVENT_BUS.publish("settings_updated", settings)
            self._send_json({"settings": settings})
            return

        self._send_error_json("API endpoint not found", 404)

    # ---------------- ORDER STATE MACHINE ----------------
    def _transition_order_status(
        self,
        conn: sqlite3.Connection,
        user: Dict[str, Any],
        order_id: int,
        new_status: str,
        note: str,
        otp_input: str,
    ) -> None:
        valid_statuses = {
            "placed",
            "confirmed",
            "preparing",
            "ready_for_pickup",
            "rider_assigned",
            "picked_up",
            "delivered",
            "cancelled",
        }
        if new_status not in valid_statuses:
            self._send_error_json("Invalid status", 400)
            return

        with _DB_LOCK:
            order = row_to_dict(conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone())
            if not order:
                self._send_error_json("Order not found", 404)
                return
            store = row_to_dict(conn.execute("SELECT * FROM stores WHERE id = ?", (order["store_id"],)).fetchone())

            role = user["role"]
            if role == "customer":
                if order["customer_id"] != user["id"]:
                    self._send_error_json("Forbidden", 403)
                    return
                if new_status != "cancelled" or order["status"] not in ("placed", "confirmed"):
                    self._send_error_json("Customers can only cancel before preparation starts", 400)
                    return
            elif role == "partner":
                if store["owner_id"] != user["id"]:
                    self._send_error_json("Not authorized for this store", 403)
                    return
                if new_status not in ("confirmed", "preparing", "ready_for_pickup", "cancelled"):
                    self._send_error_json("Partners can set confirmed, preparing, ready_for_pickup, or cancelled", 400)
                    return
            elif role == "rider":
                rider = row_to_dict(conn.execute("SELECT * FROM riders WHERE user_id = ?", (user["id"],)).fetchone())
                if not rider or order["rider_id"] != rider["id"]:
                    self._send_error_json("You are not assigned to this order", 403)
                    return
                if new_status not in ("picked_up", "delivered"):
                    self._send_error_json("Riders can set picked_up or delivered", 400)
                    return
                if new_status == "delivered" and otp_input != order["delivery_otp"]:
                    self._send_error_json("Invalid 4-digit customer Delivery OTP", 400)
                    return

            ts = now_iso()
            cancel_reason = note if new_status == "cancelled" else order["cancel_reason"]
            payment_status = "refunded" if new_status == "cancelled" and order["payment_status"] == "paid" else ("paid" if new_status == "delivered" else order["payment_status"])

            conn.execute(
                "UPDATE orders SET status = ?, cancel_reason = ?, payment_status = ?, updated_at = ? WHERE id = ?",
                (new_status, cancel_reason, payment_status, ts, order_id),
            )

            # Settle rider earnings & availability on delivery
            if new_status == "delivered" and order["rider_id"]:
                conn.execute(
                    """
                    UPDATE riders
                    SET is_available = 1,
                        total_deliveries = total_deliveries + 1,
                        earnings_today = ROUND(earnings_today + ?, 2),
                        earnings_total = ROUND(earnings_total + ?, 2)
                    WHERE id = ?
                    """,
                    (order["rider_payout"], order["rider_payout"], order["rider_id"]),
                )
            elif new_status == "cancelled" and order["rider_id"]:
                conn.execute("UPDATE riders SET is_available = 1 WHERE id = ?", (order["rider_id"],))

            event_note = note or f"Status updated to {new_status.replace('_', ' ')} by {user['name']}"
            conn.execute(
                "INSERT INTO order_events (order_id, status, actor_role, note, created_at) VALUES (?, ?, ?, ?, ?)",
                (order_id, new_status, role, event_note, ts),
            )
            conn.commit()
            hydrated = hydrate_order(conn, conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone())

        EVENT_BUS.publish("order_updated", {"order_id": order_id, "status": new_status, "order_code": hydrated["order_code"]})
        self._send_json({"order": hydrated})

    # ---------------- ADMIN OVERVIEW ----------------
    def _build_admin_overview(self, conn: sqlite3.Connection) -> Dict[str, Any]:
        orders = rows_to_list(conn.execute("SELECT * FROM orders").fetchall())
        active_statuses = {"placed", "confirmed", "preparing", "ready_for_pickup", "rider_assigned", "picked_up"}
        delivered_orders = [o for o in orders if o["status"] == "delivered"]
        non_cancelled = [o for o in orders if o["status"] != "cancelled"]

        gmv = round(sum(float(o["total_amount"]) for o in non_cancelled), 2)
        commission_rev = round(sum(float(o["commission_amount"]) + float(o["platform_fee"]) for o in delivered_orders), 2)
        food_gmv = round(sum(float(o["total_amount"]) for o in non_cancelled if o["order_type"] == "food"), 2)
        grocery_gmv = round(sum(float(o["total_amount"]) for o in non_cancelled if o["order_type"] == "grocery"), 2)

        status_counts: Dict[str, int] = {}
        for o in orders:
            status_counts[o["status"]] = status_counts.get(o["status"], 0) + 1

        stores = rows_to_list(conn.execute("SELECT * FROM stores ORDER BY id ASC").fetchall())
        riders = rows_to_list(
            conn.execute(
                "SELECT r.*, u.name, u.phone FROM riders r JOIN users u ON r.user_id = u.id"
            ).fetchall()
        )
        settlements = []
        for s in stores:
            s_orders = [o for o in delivered_orders if o["store_id"] == s["id"]]
            settlements.append(
                {
                    "store_id": s["id"],
                    "store_name": s["name"],
                    "store_type": s["store_type"],
                    "delivered_count": len(s_orders),
                    "gross_sales": round(sum(float(o["subtotal"]) for o in s_orders), 2),
                    "commission_earned": round(sum(float(o["commission_amount"]) for o in s_orders), 2),
                    "net_store_payout": round(sum(float(o["store_payout"]) for o in s_orders), 2),
                }
            )

        return {
            "kpis": {
                "total_orders": len(orders),
                "active_orders": sum(1 for o in orders if o["status"] in active_statuses),
                "delivered_orders": len(delivered_orders),
                "cancelled_orders": status_counts.get("cancelled", 0),
                "gmv": gmv,
                "platform_revenue": commission_rev,
                "food_gmv": food_gmv,
                "grocery_gmv": grocery_gmv,
                "open_stores": sum(1 for s in stores if s["is_open"] and s["is_approved"]),
                "total_stores": len(stores),
                "online_riders": sum(1 for r in riders if r["is_online"] and r["is_approved"]),
                "total_riders": len(riders),
                "total_customers": conn.execute("SELECT COUNT(*) FROM users WHERE role = 'customer'").fetchone()[0],
            },
            "status_counts": status_counts,
            "settlements": settlements,
        }


def run_server(host: str = "0.0.0.0", port: int = 8080) -> None:
    init_db()
    server = ThreadingHTTPServer((host, port), KadalCartHandler)
    print(f"KadalCart Platform running at http://localhost:{port}")
    print(f"  Hub / 4-App Live Suite : http://localhost:{port}/")
    print(f"  Customer App           : http://localhost:{port}/customer")
    print(f"  Delivery Rider App     : http://localhost:{port}/rider")
    print(f"  Hotel & Store Owner App: http://localhost:{port}/partner")
    print(f"  Full Control Admin     : http://localhost:{port}/admin")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down KadalCart server...")
        server.server_close()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8080"))
    run_server(port=port)
