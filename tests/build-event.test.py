"""Check the files operators actually preview or deploy, using a fresh folder."""
import base64
import csv
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


class EventBuild(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.out = Path(tmp.name) / "release"

    def build(self, *args, success=True, root=ROOT):
        result = subprocess.run([sys.executable, "-B", "tools/build.py", "--out", self.out, *args],
                                cwd=root, capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, success, result.stdout + result.stderr)
        return result

    def test_build_switch_freezes_preview_and_preserves_previous_release_on_failure(self):
        self.build("--event", "demo26")
        page = (self.out / "index.html").read_bytes()
        self.assertIn(b'content="DEMO26"', page)
        self.assertNotIn("常服普票入口".encode(), page)
        self.assertIn("南H12".encode(), page)
        self.assertEqual((self.out / "server/event.txt").read_text().strip(), "DEMO26")
        self.assertIn("star-vip", (self.out / "server/points.txt").read_text().splitlines())
        self.assertIn(hashlib.sha256(page).hexdigest(), (self.out / "sw.js").read_text())
        self.build("--event", "", success=False)
        self.build("--field", "--event", "cp33", success=False)
        self.assertEqual((self.out / "index.html").read_bytes(), page)
        proc = subprocess.Popen([sys.executable, "-B", "tests/serve.py", "--root", self.out],
                                cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        try:
            url = proc.stdout.readline().decode().strip()
            self.assertTrue(url.startswith("http://127.0.0.1:"))
            self.build()
            self.assertEqual((self.out / "server/points.txt").read_text(), (ROOT / "server/points.txt").read_text())
            with urlopen(url, timeout=8) as response:
                self.assertEqual(response.read(), page)
            with urlopen(url+"api/health", timeout=8) as response:
                self.assertEqual(response.headers["X-CPMap-Event"], "DEMO26")
        finally:
            proc.stdin.close()
            proc.wait(timeout=8)
            proc.stdout.close()

    def test_fresh_template_and_csv_need_no_cp33_files(self):
        root = self.out.parent / "new"
        root.mkdir()
        for source in ROOT.iterdir():
            if source.suffix in {".js", ".css"} or source.name == "index.html":
                shutil.copyfile(source, root / source.name)
        shutil.copytree(ROOT / "tools", root / "tools", ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copytree(ROOT / "venues", root / "venues")
        # A CRLF working tree must generate hashes matching the HTML parser.
        for name in ("boot.js", "event.js", "access.js"):
            file = root / name
            file.write_bytes(file.read_text().replace("\n", "\r\n").encode())
        subprocess.run([sys.executable, "-B", "tools/new_event.py", "fresh27", "--name", "新场次",
                        "--date", "2027-02-01", "--halls", "1,7"], cwd=root, check=True, capture_output=True)
        event = root / "events/fresh27"
        with (event / "places.csv").open("a", encoding="utf-8", newline="") as out:
            csv.writer(out).writerow(["stand01", "booth", "手作工坊", 1, 115, 43, "001", 3, 2, "", "", "打卡"])
        self.build("--event", "fresh27", root=root)
        html = (self.out / "index.html").read_text()
        self.assertNotIn("{{brand}}", html)
        self.assertIn("手作工坊", html)
        scripts = re.findall(r"<script>(.*?)</script>", html, re.S)
        self.assertEqual(len(scripts), 2)
        for script in scripts:
            digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
            self.assertIn("'sha256-" + digest + "'", html)
        self.assertNotIn("h2", (self.out / "server/points.txt").read_text().splitlines())
        self.assertIn("stand01", (self.out / "server/points.txt").read_text().splitlines())
        (event / "ui.json").write_text(json.dumps({"commonPlaces": ["typo"]}))
        error = self.build("--event", "fresh27", root=root, success=False)
        self.assertIn("typo", error.stderr)
        self.assertEqual((self.out / "index.html").read_text(), html)


if __name__ == "__main__":
    unittest.main()
