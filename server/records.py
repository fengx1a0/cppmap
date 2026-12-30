"""Opt-in wish backups for one deployed event, behind a same-origin loopback proxy."""
import hashlib
import hmac
import json
import os
import re
import sqlite3
import threading
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


EVENT_ID = re.compile(r"[A-Z][A-Z0-9_-]{1,23}")
MAX_BYTES = 6 * 1024 * 1024
AUTH = re.compile(r"Bearer ([a-f0-9]{32})\.([a-f0-9]{64})")
STAMP = re.compile(r"[a-f0-9]{28}")


def load_catalog(directory=None, expected_event=None):
    # Resolve the release symlink once, before opening either file. Only the
    # legacy CP33 source tree may run without generated event metadata.
    root = Path(directory if directory is not None else Path(__file__).parent).resolve()
    marker = root / "event.txt"
    if directory is None and expected_event is None and not marker.exists():
        event = "CP33"
    else:
        event = marker.read_text("ascii").removesuffix("\n")
    if not EVENT_ID.fullmatch(event) or (expected_event is not None and event != expected_event):
        raise ValueError("Unexpected event ID in server catalog")
    ids = (root / "points.txt").read_text("utf-8").splitlines()
    points = frozenset(ids)
    if not points or any(not key.strip() for key in points) or len(points) != len(ids):
        raise ValueError("Invalid point list in server catalog")
    return event, points


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def unique_keys(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("duplicate key")
    return obj


def valid_stamp(value):
    return isinstance(value, str) and STAMP.fullmatch(value) and not value.startswith("ffffffffffff")


def valid_record(row):
    # The creation stamp identifies one lifetime of a favorite. A one-field
    # record is a deletion. Its stamp supersedes edits to the old lifetime.
    if not isinstance(row, list) or len(row) not in (1, 6) or not valid_stamp(row[0]):
        return False
    if len(row) == 1:
        return True
    stamp, position, done, note, done_at, note_at = row
    return (
        type(position) is int and 0 <= position <= 2**32 - 1
        and type(done) is bool
        and isinstance(note, str) and len(note) <= 60
        and all(v == "" or (valid_stamp(v) and v > stamp) for v in (done_at, note_at))
    )


def decode(body, points):
    data = json.loads(body.decode("utf-8"), object_pairs_hook=unique_keys)
    if (not isinstance(data, dict) or data.keys() != {"v", "records"}
            or type(data["v"]) is not int or data["v"] != 1
            or not isinstance(data["records"], dict)):
        raise ValueError("invalid envelope")
    rows = data["records"]
    for key, row in rows.items():
        if key not in points or not valid_record(row):
            raise ValueError("invalid record")
        if len(row) == 6:
            row[3].encode("utf-8")  # reject unpaired surrogates in escaped JSON
    return rows


def merge(saved, incoming):
    for key, row in incoming.items():
        old = saved.get(key)
        if old is None or row[0] > old[0]:
            saved[key] = row
        elif row[0] == old[0] and len(old) == len(row) == 6:
            for field in (2, 3):
                if row[field + 2] > old[field + 2]:
                    old[field] = row[field]
                    old[field + 2] = row[field + 2]


def sync(db_path, device, token, rows):
    digest = hashlib.sha256(token.encode("ascii")).digest()
    with closing(sqlite3.connect(db_path, timeout=5)) as db, db:
        # Check ownership, merge and register the first use atomically.
        db.execute("BEGIN IMMEDIATE")
        result = db.execute(
            "SELECT digest, records FROM devices WHERE device=?", (device,)
        ).fetchone()
        if result and not hmac.compare_digest(result[0], digest):
            return None
        saved = json.loads(result[1]) if result else {}
        merge(saved, rows)
        updated = encode(saved)
        if not result:
            db.execute("INSERT INTO devices VALUES (?, ?, ?)", (device, digest, updated))
        elif updated != result[1]:
            db.execute("UPDATE devices SET records=? WHERE device=?", (updated, device))
    return saved


class Handler(BaseHTTPRequestHandler):
    server_version = "CPMap"
    sys_version = ""
    timeout = 12

    def log_message(self, *args):
        pass

    def reply(self, status, data=None):
        body = encode(data or {"status": status}).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-CPMap-Event", self.server.event)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_error(self, code, message=None, explain=None):
        self.reply(code)

    def do_GET(self):
        if self.path == "/cpmap/api/health":
            return self.reply(200, {"ok": True})
        self.reply(404)

    def do_POST(self):
        # Old tabs can retry for days. Reject a different event before
        # looking at credentials or registering a device.
        if self.path != self.server.sync_path:
            return self.reply(404)
        if (self.headers.get_all("Origin") != [self.server.origin]
                or self.headers.get_all("Host") != [self.server.host]
                or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"):
            return self.reply(403)
        auth = self.headers.get_all("Authorization", [])
        match = AUTH.fullmatch(auth[0]) if len(auth) == 1 else None
        if not match:
            return self.reply(401)
        if (len(self.headers.get_all("Content-Type", [])) != 1
                or self.headers.get_content_type() != "application/json"
                or "Content-Encoding" in self.headers or "Transfer-Encoding" in self.headers):
            return self.reply(415)
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,10}", lengths[0]):
            return self.reply(411)
        size = int(lengths[0])
        if size > MAX_BYTES:
            return self.reply(413)
        try:
            body = self.rfile.read(size)
            if len(body) != size:
                return self.reply(400)
            rows = decode(body, self.server.points)
        except (ValueError, RecursionError):
            return self.reply(400)
        try:
            saved = sync(self.server.db_path, *match.groups(), rows)
        except (sqlite3.Error, ValueError):
            return self.reply(503)
        if saved is None:
            return self.reply(403)
        # A revised floor plan may temporarily omit a point. Keep its record
        # in the database for a rollback, and only return the active catalog.
        visible = {key: row for key, row in saved.items() if key in self.server.points}
        self.reply(200, {"v": 1, "records": visible})


class Server(ThreadingHTTPServer):
    def __init__(self, origin, db_path, port=19163, *, catalog_dir=None, expected_event=None):
        parsed = urlsplit(origin)
        loopback = parsed.hostname in {"localhost", "127.0.0.1", "::1"}
        if (not parsed.hostname or parsed.username is not None
                or origin != f"{parsed.scheme}://{parsed.netloc}"
                or not (parsed.scheme == "https" or (loopback and parsed.scheme == "http"))):
            raise ValueError("CPMAP_ORIGIN must be one HTTPS origin without a path")
        self.origin = origin
        self.host = parsed.netloc
        self.event, self.points = load_catalog(catalog_dir, expected_event)
        self.sync_path = "/cpmap/api/sync"
        self.db_path = Path(db_path)
        if self.event != "CP33":
            self.sync_path += "/" + self.event
            self.db_path = self.db_path.with_name(f"{self.db_path.stem}.{self.event}{self.db_path.suffix}")
        self.slots = threading.BoundedSemaphore(12)
        with closing(sqlite3.connect(self.db_path)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS devices ("
                       "device TEXT PRIMARY KEY, digest BLOB NOT NULL, records TEXT NOT NULL)")
        super().__init__(("127.0.0.1", port), Handler)

    def process_request(self, request, client_address):
        self.slots.acquire()
        super().process_request(request, client_address)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

    def handle_error(self, request, client_address):
        # Do not record client addresses, URLs or exceptions containing data.
        pass


if __name__ == "__main__":
    os.umask(0o077)
    path = Path(os.environ.get("CPMAP_DB", "/var/lib/cpmap/records.sqlite3"))
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with Server(os.environ["CPMAP_ORIGIN"], path,
                int(os.environ.get("CPMAP_PORT", "19163")),
                catalog_dir=os.environ.get("CPMAP_CATALOG"),
                expected_event=os.environ.get("CPMAP_EVENT")) as server:
        server.serve_forever()
