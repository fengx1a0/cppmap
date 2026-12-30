"""Loopback-only tests. Nothing contacts a deployed service."""
import http.client
import json
import sqlite3
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))
import records

ORIGIN = "https://map.example"
DEVICE = "2" * 32
TOKEN = "a" * 64
AUTH = "Bearer " + DEVICE + "." + TOKEN
A, B = "壹Q01", "WC-1.1-0-2"
S1, S2, S3, S4 = (f"{x:028x}" for x in range(1, 5))
ROW = [S1, 0, False, "集合", "", ""]


class ApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.db = Path(temp.name) / "test.sqlite3"
        cls.server = records.Server(ORIGIN, cls.db, 0)
        cls.addClassCleanup(cls.server.server_close)
        cls.addClassCleanup(cls.server.shutdown)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    def setUp(self):
        with sqlite3.connect(self.db) as db:
            db.execute("DELETE FROM devices")
        db.close()

    @contextmanager
    def release(self, event, points):
        with tempfile.TemporaryDirectory() as folder:
            catalog = Path(folder)
            (catalog / "event.txt").write_text(event + "\n", "ascii")
            (catalog / "points.txt").write_text("\n".join(points) + "\n", "utf-8")
            with records.Server(ORIGIN, self.db, 0, catalog_dir=catalog, expected_event=event) as server:
                worker = threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True)
                worker.start()
                try:
                    yield server
                finally:
                    server.shutdown()
                    worker.join()

    def request(self, rows=None, headers=None, path="/cpmap/api/sync", method="POST", body=None, server=None):
        options = {"Host": "map.example", "Origin": ORIGIN, "Authorization": AUTH,
                   "Content-Type": "application/json"}
        options.update(headers or {})
        if body is None:
            body = records.encode({"v": 1, "records": rows or {}}).encode()
        server = server or self.server
        client = http.client.HTTPConnection(*server.server_address, timeout=10)
        try:
            client.request(method, path, body=body, headers=options)
            response = client.getresponse()
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            self.assertEqual(response.getheader("X-CPMap-Event"), server.event)
            self.assertIsNone(response.getheader("Access-Control-Allow-Origin"))
            return response.status, json.loads(response.read())
        finally:
            client.close()

    def test_health_and_transport(self):
        self.assertEqual(self.server.event, "CP33")
        self.assertEqual(self.server.server_address[0], "127.0.0.1")
        self.assertEqual(self.request(path="/cpmap/api/health", method="GET"), (200, {"ok": True}))
        self.assertEqual(self.request(method="GET")[0], 404)
        self.assertEqual(self.request(path="/cpmap/api/sync?token=x")[0], 404)
        for origin in ("http://map.example", "https://map.example/", "https://map.example/x", ""):
            with self.assertRaises(ValueError):
                records.Server(origin, self.db, 0)
        with records.Server("http://127.0.0.1:3333", self.db, 0):
            pass

    def test_event_switch_isolates_overlapping_points_uid_and_delayed_writes(self):
        self.assertEqual(self.request({A: ROW})[0], 200)
        sync = "/cpmap/api/sync"
        route = sync + "/FAIR_2-A"
        for path in (route, sync + "/CP33"):
            self.assertEqual(self.request({A: [S4]}, path=path)[0], 404)

        shared = [S2, 0, True, "新展会", "", ""]
        updates = {A: shared, "NEW": ROW}
        with self.release("FAIR_2-A", [A, "NEW"]) as fair:
            self.assertEqual(fair.db_path, self.db.with_name("test.FAIR_2-A.sqlite3"))
            self.assertEqual(self.request(server=fair, path="/cpmap/api/health", method="GET"),
                             (200, {"ok": True}))
            for path in (sync, sync + "/CP33", route.lower(), route + "/", route + "?x=1", sync + "/OTHER"):
                self.assertEqual(self.request({A: [S4]}, server=fair, path=path)[0], 404)
            self.assertEqual(self.request({A: ROW, B: ROW}, server=fair, path=route)[0], 400)
            with sqlite3.connect(fair.db_path) as db:
                self.assertEqual(db.execute("SELECT count(*) FROM devices").fetchone()[0], 0)
            db.close()
            self.assertEqual(self.request(server=fair, path=route)[1]["records"], {})
            self.assertEqual(self.request(updates, server=fair, path=route)[1]["records"], updates)

        with self.release("OTHER", [A, "NEW"]) as other:
            self.assertEqual(self.request({A: [S4]}, server=other, path=route)[0], 404)
            self.assertEqual(self.request(server=other, path=sync + "/OTHER")[1]["records"], {})
        with self.release("CP33", [A, B]) as legacy:
            self.assertEqual(legacy.db_path, self.db)
            self.assertEqual(self.request(server=legacy)[1]["records"], {A: ROW})
        with self.release("FAIR_2-A", [A]) as reduced:
            self.assertEqual(self.request(server=reduced, path=route)[1]["records"], {A: shared})
            self.assertEqual(self.request({"NEW": [S4]}, server=reduced, path=route)[0], 400)
        with self.release("FAIR_2-A", [A, "NEW"]) as restored:
            self.assertEqual(self.request(server=restored, path=route)[1]["records"], updates)

    def test_invalid_catalog_fails_before_opening_a_database(self):
        with tempfile.TemporaryDirectory() as folder:
            catalog = Path(folder)
            path = catalog / "unused.sqlite3"
            (catalog / "points.txt").write_text(A + "\n", "utf-8")
            with self.assertRaises(FileNotFoundError):
                records.Server(ORIGIN, path, 0, catalog_dir=catalog)
            for event in ("", "X", "bad", "2FAIR", "A/../CP33", "A?", "AA\nBB", "A" * 25):
                (catalog / "event.txt").write_text(event + "\n", "ascii")
                with self.assertRaises(ValueError):
                    records.Server(ORIGIN, path, 0, catalog_dir=catalog)
            (catalog / "event.txt").write_text("FAIR\n", "ascii")
            with self.assertRaises(ValueError):
                records.Server(ORIGIN, path, 0, catalog_dir=catalog, expected_event="CP33")
            for text in ("", "a\n\nb\n", "a\n \n", "a\na\n"):
                (catalog / "points.txt").write_text(text, "utf-8")
                with self.assertRaises(ValueError):
                    records.Server(ORIGIN, path, 0, catalog_dir=catalog)
            self.assertEqual(list(catalog.glob("*.sqlite3")), [])

    def test_isolation_and_auth(self):
        self.assertEqual(self.request({A: ROW}), (200, {"v": 1, "records": {A: ROW}}))
        for headers, code in [
            ({"Origin": ""}, 403), ({"Origin": "https://another.example"}, 403),
            ({"Host": "elsewhere.example"}, 403), ({"Sec-Fetch-Site": "cross-site"}, 403),
            ({"Authorization": ""}, 401), ({"Authorization": "Bearer " + DEVICE}, 401),
            ({"Authorization": AUTH.replace(TOKEN, "b" * 64)}, 403),
        ]:
            self.assertEqual(self.request({A: [S4]}, headers)[0], code)
        self.assertEqual(self.request(headers={"Authorization": AUTH.replace(DEVICE, "3" * 32)})[1]["records"], {})
        self.assertEqual(self.request()[1]["records"], {A: ROW})
        self.assertNotIn(TOKEN.encode(), self.db.read_bytes())

    def test_first_use_binds_one_token_and_empty_sync_never_erases_data(self):
        credentials = [AUTH, AUTH.replace(TOKEN, "b" * 64)]
        rows = [{A: ROW}, {B: [S2, 0, True, "另一份清单", "", ""]}]

        def register(i):
            return self.request(rows[i], {"Authorization": credentials[i]})[0]

        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(register, range(2)))
        self.assertCountEqual(statuses, [200, 403])
        winner = statuses.index(200)
        valid = {"Authorization": credentials[winner]}
        foreign = {"Authorization": credentials[1 - winner]}
        self.assertEqual(self.request({}, foreign)[0], 403)
        self.assertEqual(self.request({A: [S4], B: [S4]}, foreign)[0], 403)
        for _ in range(2):
            self.assertEqual(self.request({}, valid), (200, {"v": 1, "records": rows[winner]}))
        with sqlite3.connect(self.db) as db:
            saved = db.execute("SELECT device, records FROM devices").fetchall()
        db.close()
        self.assertEqual(saved, [(DEVICE, records.encode(rows[winner]))])

    def test_validation_is_atomic(self):
        for bad in [
            {"me": ROW}, {"cpp:CP32|X": ROW}, {"unknown": ROW}, {"__proto__": ROW},
            {A: [S1, 0, False, "买" * 61, "", ""]}, {A: [""]}, {A: [S1, -1, False, "", "", ""]},
            {A: [S1, 0, 1, "x", "", ""]}, {A: [S1, 0, False, "x", S1, ""]},
            {A: [S1, 0, False, "", "", "", {"products": []}]},
        ]:
            self.assertEqual(self.request({B: ROW, **bad})[0], 400)
        for text in [b"{}", b"[]", b"{", b"\xff", b'{"v":true,"records":{}}',
                     b'{"v":1,"records":{},"extra":1}', b'{"v":1,"records":{},"records":{}}']:
            self.assertEqual(self.request(body=text)[0], 400)
        self.assertEqual(self.request(headers={"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(self.request(headers={"Content-Encoding": "gzip"})[0], 415)
        self.assertEqual(self.request(headers={"Content-Length": str(records.MAX_BYTES + 1)})[0], 413)
        self.assertEqual(self.request()[1]["records"], {})

    def test_field_merge_delete_and_readd(self):
        self.request({A: ROW})
        patches = [{A: [S1, 0, True, "集合", S2, ""]}, {A: [S1, 0, False, "买本", "", S3]}, {B: ROW}]
        with ThreadPoolExecutor(max_workers=3) as pool:
            for status, _ in pool.map(self.request, patches):
                self.assertEqual(status, 200)
        self.assertEqual(self.request()[1]["records"], {A: [S1, 0, True, "买本", S2, S3], B: ROW})
        self.request({A: [S3]})
        self.assertEqual(self.request({A: [S1, 0, False, "旧页", "", S4]})[1]["records"][A], [S3])
        self.assertEqual(self.request({A: [S4, 0, False, "", "", ""]})[1]["records"][A][0], S4)

    def test_maximum_catalog(self):
        rows = {key: [S1, i, True, "🎏" * 60, S2, S3] for i, key in enumerate(self.server.points)}
        self.assertEqual(len(rows), 11586)
        self.assertEqual(self.request(rows), (200, {"v": 1, "records": rows}))


if __name__ == "__main__":
    unittest.main()
