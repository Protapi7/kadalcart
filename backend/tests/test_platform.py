"""
End-to-end integration tests for the KadalCart Food & Grocery Delivery Platform.
Exercises the real KadalCartHandler HTTP pipeline, SQLite persistence,
role-based access control, full order lifecycle (Customer -> Hotel Owner ->
Delivery Rider OTP -> Admin), and static web app serving.
"""

import io
import json
import os
import sys
import tempfile
import unittest

# Use an isolated test database before importing backend modules
_TMP_DIR = tempfile.TemporaryDirectory()
os.environ["KADALCART_DB_PATH"] = os.path.join(_TMP_DIR.name, "test_kadalcart.db")

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND_DIR)

import db  # noqa: E402
import server  # noqa: E402


class _MockSocket:
    def makefile(self, *args, **kwargs):
        return io.BytesIO()


def invoke_handler(method: str, path: str, body=None, token: str = ""):
    """Invoke KadalCartHandler directly against in-memory streams."""
    raw_body = json.dumps(body).encode("utf-8") if body is not None else b""
    headers = [f"{method} {path} HTTP/1.1", "Host: localhost"]
    if token:
        headers.append(f"Authorization: Bearer {token}")
    if body is not None:
        headers.append("Content-Type: application/json")
        headers.append(f"Content-Length: {len(raw_body)}")
    raw_req = ("\r\n".join(headers) + "\r\n\r\n").encode("utf-8") + raw_body

    rfile = io.BytesIO(raw_req)
    wfile = io.BytesIO()

    handler = server.KadalCartHandler.__new__(server.KadalCartHandler)
    handler.rfile = rfile
    handler.wfile = wfile
    handler.client_address = ("127.0.0.1", 50000)
    handler.request = _MockSocket()
    handler.server = None
    handler.raw_requestline = handler.rfile.readline(65537)
    handler.parse_request()

    fn = getattr(handler, f"do_{method}")
    fn()

    raw_resp = wfile.getvalue()
    head_bytes, _, body_bytes = raw_resp.partition(b"\r\n\r\n")
    status_line = head_bytes.decode("utf-8", errors="replace").splitlines()[0]
    status_code = int(status_line.split()[1])
    text = body_bytes.decode("utf-8", errors="replace")
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        parsed = text
    return status_code, parsed


class KadalCartE2ETest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        db.init_db(force_reseed=True)

    @classmethod
    def tearDownClass(cls) -> None:
        _TMP_DIR.cleanup()

    def login(self, email: str, password: str) -> str:
        status, data = invoke_handler("POST", "/api/auth/login", {"email": email, "password": password})
        self.assertEqual(status, 200, data)
        return data["token"]

    def test_01_static_apps_served(self) -> None:
        for path in ("/", "/admin", "/customer", "/partner", "/rider", "/install", "/shared.js", "/styles.css", "/manifest.json"):
            status, body = invoke_handler("GET", path)
            self.assertEqual(status, 200, f"Failed serving {path}")
            self.assertTrue(len(str(body)) > 50)

    def test_02_catalog_food_grocery_and_lakshadweep_islands(self) -> None:
        status, isl = invoke_handler("GET", "/api/islands")
        self.assertEqual(status, 200)
        self.assertIn("Kavaratti", isl["islands"])
        self.assertIn("Agatti", isl["islands"])
        self.assertIn("Minicoy", isl["islands"])

        status, kavaratti = invoke_handler("GET", "/api/stores?type=food&island=Kavaratti")
        self.assertEqual(status, 200)
        self.assertTrue(all(s["island"] == "Kavaratti" for s in kavaratti["stores"]))

        status, food = invoke_handler("GET", "/api/stores?type=food")
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(food["stores"]), 4)

        status, grocery = invoke_handler("GET", "/api/stores?type=grocery")
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(grocery["stores"]), 2)

        status, veg = invoke_handler("GET", "/api/stores?type=food&veg=1")
        self.assertEqual(status, 200)
        self.assertTrue(all(s["is_pure_veg"] == 1 for s in veg["stores"]))

    def test_03_full_food_order_lifecycle_with_otp(self) -> None:
        cust_token = self.login("customer@kadalcart.app", "demo123")
        partner_token = self.login("hotel1@kadalcart.app", "demo123")
        rider_token = self.login("rider1@kadalcart.app", "demo123")

        # 1. Quote & Place Food Order with Promo KADAL50
        status, quote_res = invoke_handler(
            "POST",
            "/api/orders/quote",
            {
                "store_id": 1,
                "items": [{"menu_item_id": 1, "quantity": 1}],
                "promo_code": "KADAL50",
                "tip_amount": 20,
            },
            token=cust_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(quote_res["quote"]["discount"], 120.0)

        status, order_res = invoke_handler(
            "POST",
            "/api/orders",
            {
                "store_id": 1,
                "items": [{"menu_item_id": 1, "quantity": 1}],
                "promo_code": "KADAL50",
                "tip_amount": 20,
                "island": "Kavaratti",
                "delivery_address": "Lagoon View Road, Kavaratti",
                "payment_method": "UPI",
            },
            token=cust_token,
        )
        self.assertEqual(status, 201, order_res)
        order = order_res["order"]
        order_id = order["id"]
        otp = order["delivery_otp"]
        self.assertEqual(order["status"], "placed")

        # 2. Hotel owner confirms, prepares, marks ready_for_pickup
        for next_status in ("confirmed", "preparing", "ready_for_pickup"):
            st, res = invoke_handler(
                "POST",
                f"/api/orders/{order_id}/status",
                {"status": next_status},
                token=partner_token,
            )
            self.assertEqual(st, 200, res)
            self.assertEqual(res["order"]["status"], next_status)

        # 3. Rider claims order & marks picked_up
        st, claim_res = invoke_handler("POST", f"/api/orders/{order_id}/claim", {}, token=rider_token)
        self.assertEqual(st, 200, claim_res)
        self.assertEqual(claim_res["order"]["status"], "rider_assigned")

        st, pick_res = invoke_handler(
            "POST",
            f"/api/orders/{order_id}/status",
            {"status": "picked_up"},
            token=rider_token,
        )
        self.assertEqual(st, 200, pick_res)
        self.assertEqual(pick_res["order"]["status"], "picked_up")

        # 4. Wrong OTP rejected
        st, bad_otp = invoke_handler(
            "POST",
            f"/api/orders/{order_id}/status",
            {"status": "delivered", "otp": "0000"},
            token=rider_token,
        )
        self.assertEqual(st, 400, bad_otp)

        # 5. Correct OTP succeeds
        st, deliv_res = invoke_handler(
            "POST",
            f"/api/orders/{order_id}/status",
            {"status": "delivered", "otp": otp},
            token=rider_token,
        )
        self.assertEqual(st, 200, deliv_res)
        self.assertEqual(deliv_res["order"]["status"], "delivered")

        # 6. Customer rates delivered order
        st, rate_res = invoke_handler(
            "POST",
            f"/api/orders/{order_id}/rate",
            {"rating_store": 5, "rating_rider": 5},
            token=cust_token,
        )
        self.assertEqual(st, 200, rate_res)
        self.assertEqual(rate_res["order"]["rating_store"], 5)

    def test_04_grocery_stock_decrement_and_admin_full_control(self) -> None:
        cust_token = self.login("customer@kadalcart.app", "demo123")
        admin_token = self.login("admin@kadalcart.app", "admin123")

        _, detail_before = invoke_handler("GET", "/api/stores/5")
        milk_before = next(i for i in detail_before["items"] if i["id"] == 18)

        st, g_order = invoke_handler(
            "POST",
            "/api/orders",
            {
                "store_id": 5,
                "items": [{"menu_item_id": 18, "quantity": 3}],
                "promo_code": "",
                "island": "Kavaratti",
                "delivery_address": "Secretariat Road, Kavaratti",
                "payment_method": "COD",
            },
            token=cust_token,
        )
        self.assertEqual(st, 201, g_order)
        self.assertEqual(g_order["order"]["order_type"], "grocery")

        _, detail_after = invoke_handler("GET", "/api/stores/5")
        milk_after = next(i for i in detail_after["items"] if i["id"] == 18)
        self.assertEqual(milk_after["stock_qty"], milk_before["stock_qty"] - 3)

        # Admin updates surge_multiplier to 2.0 and verifies quote delivery fee doubles (30 * 2 = 60)
        st, _ = invoke_handler(
            "PATCH",
            "/api/settings",
            {"surge_multiplier": "2.0"},
            token=admin_token,
        )
        self.assertEqual(st, 200)
        st, q_surge = invoke_handler(
            "POST",
            "/api/orders/quote",
            {"store_id": 5, "items": [{"menu_item_id": 18, "quantity": 1}]},
            token=cust_token,
        )
        self.assertEqual(st, 200)
        self.assertEqual(q_surge["quote"]["delivery_fee"], 60.0)

        # Admin assigns rider & inspects KPIs
        g_id = g_order["order"]["id"]
        st, assigned = invoke_handler(
            "POST",
            f"/api/orders/{g_id}/assign-rider",
            {"rider_id": 2},
            token=admin_token,
        )
        self.assertEqual(st, 200)
        self.assertEqual(assigned["order"]["rider_id"], 2)

        st, ov_res = invoke_handler("GET", "/api/admin/overview", token=admin_token)
        self.assertEqual(st, 200)
        self.assertGreater(ov_res["kpis"]["gmv"], 0)
        self.assertGreater(ov_res["kpis"]["platform_revenue"], 0)

    def test_05_signup_signin_and_db_export(self) -> None:
        # 1. New customer sign up + sign in
        st, reg_c = invoke_handler(
            "POST",
            "/api/auth/register",
            {
                "name": "Zaid Koya",
                "email": "zaid@kadalcart.app",
                "phone": "+91-9447999001",
                "password": "mypassword123",
                "role": "customer",
                "island": "Kalpeni",
                "address": "Koomel Bay, Kalpeni",
            },
        )
        self.assertEqual(st, 201, reg_c)
        self.assertEqual(reg_c["user"]["island"], "Kalpeni")

        st, login_c = invoke_handler(
            "POST",
            "/api/auth/login",
            {"email": "zaid@kadalcart.app", "password": "mypassword123"},
        )
        self.assertEqual(st, 200, login_c)

        # 2. New hotel partner sign up auto-creates their island store
        st, reg_p = invoke_handler(
            "POST",
            "/api/auth/register",
            {
                "name": "Suhail Chef",
                "email": "kalpenihotel@kadalcart.app",
                "phone": "+91-9447999002",
                "password": "hotelpass",
                "role": "partner",
                "island": "Kalpeni",
                "store_name": "Koomel Reef Kitchen",
                "store_type": "food",
            },
        )
        self.assertEqual(st, 201, reg_p)
        st, kalpeni_stores = invoke_handler("GET", "/api/stores?island=Kalpeni")
        self.assertEqual(st, 200)
        self.assertTrue(any(s["name"] == "Koomel Reef Kitchen" for s in kalpeni_stores["stores"]))

        # 3. Admin export-db returns complete JSON snapshot
        admin_token = self.login("admin@kadalcart.app", "admin123")
        st, snap = invoke_handler("GET", "/api/admin/export-db", token=admin_token)
        self.assertEqual(st, 200)
        self.assertIn("Kavaratti", snap["islands"])
        self.assertTrue(any(u["email"] == "zaid@kadalcart.app" for u in snap["users"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
