"""Create a self-contained test page. Do not write the production build."""
from pathlib import Path
import base64
import gzip
import hashlib
import json
import runpy

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DIST = ROOT / "dist" / "walklab"


def build():
    version = json.loads((ROOT / 'package.json').read_text())['version']
    read = lambda path: path.read_text(encoding="utf-8").strip()
    files = ["floor", "map", "geo", "motion", "tracker", "direction"]
    scripts = [read(ROOT / (name + ".js")) for name in files]
    scripts.append("window.WalkBind = function(window){\n" + read(ROOT / "location.js") + "\n};")
    scripts.extend(read(HERE / (name + ".js")) for name in ("stats", "replay", "sensors", "plot", "lab"))
    script = "\n;\n".join(scripts).replace("__VERSION__", version)
    css = read(HERE / "lab.css")
    if "</script" in script.lower() or "</style" in css.lower():
        raise ValueError("Unsafe inline contents")
    digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
    policy = (f"default-src 'none'; script-src 'sha256-{digest}'; style-src 'unsafe-inline'; "
              "img-src data:; connect-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'")
    html = read(HERE / 'index.html').replace("__VERSION__", version)
    charset = '<meta charset="utf-8">'
    html = html.replace(charset, charset + f'\n<meta http-equiv="Content-Security-Policy" content="{policy}">')
    html = html.replace("</head>", f"<style>{css}</style>\n</head>")
    html = html.replace("</body>", f"<script>{script}</script>\n</body>")
    raw = (html + "\n").encode()
    zipped = gzip.compress(raw, compresslevel=9, mtime=0)
    DIST.mkdir(parents=True, exist_ok=True)
    (DIST / "index.html").write_bytes(raw)
    (DIST / "index.html.gz").write_bytes(zipped)
    # The venue-specific stationary check is exactly the existing standalone build.
    production = runpy.run_path(str(ROOT / 'tools' / 'build.py'))
    check = (production['inline']('tools/field/index.html', check=True) + "\n").encode()
    (DIST / 'check').mkdir(exist_ok=True)
    (DIST / 'check/index.html').write_bytes(check)
    (DIST / 'check/index.html.gz').write_bytes(gzip.compress(check, compresslevel=9, mtime=0))
    print(f'{hashlib.sha256(raw).hexdigest()[:16]}  {len(raw):,} bytes, {len(zipped):,} gzip')


if __name__ == "__main__":
    build()
