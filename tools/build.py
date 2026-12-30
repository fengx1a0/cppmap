"""Build one selected NECC event, including its offline map and backup catalog."""
import argparse
import base64
import gzip
import hashlib
import html
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"


def read(name):
    return (ROOT / name).read_text("utf-8").strip()


def compile_event(slug):
    result = subprocess.run(
        ["node", "tools/check-event.cjs", "--compile", slug], cwd=ROOT,
        env={**os.environ, "CPMAP_PYTHON": sys.executable}, stdout=subprocess.PIPE,
    )
    if result.returncode:
        raise SystemExit(result.returncode)
    return json.loads(result.stdout)


def inline(entry, *, event=None):
    css = re.compile(r'<link rel="stylesheet" href="(\./[\w-]+\.css)">')
    js = re.compile(r'<script src="((?:\./|\.\./\.\./)[\w-]+\.js)"></script>')
    raw = read(entry)
    base = Path(entry).parent
    bound = {}
    if event:
        # Use a single substitution pass. Text that itself resembles a template
        # marker is still display data, and never becomes a second substitution.
        raw = re.sub(r"\{\{(brand|venue)\}\}", lambda m: html.escape(event[m[1]]), raw)
        meta = '<meta name="cpmap-event" content="' + event["id"] + '">'
        if event["demo"]:
            meta += '\n<meta name="cpmap-demo" content="true">'
        raw = raw.replace("<title>", meta + "\n<title>")
        bound = {"./boot.js": event["boot"], "./event.js": event["source"]}
    scripts = [bound[path] if path in bound else read(base / path) for path in js.findall(raw)]
    # The browser normalizes line endings before applying CSP hashes.
    scripts = [source.replace('\r\n', '\n').replace('\r', '\n') for source in scripts]
    styles = [read(base / path) for path in css.findall(raw)]
    # The fallback script must work if the map fails to parse. The independent
    # field measurement page has no event, location cache or backup endpoint.
    blocks = [scripts.pop(0)] if event else []
    blocks.append("\n;\n".join(scripts))
    if any('</script' in block.lower() for block in blocks) or any('</style' in x.lower() for x in styles):
        raise ValueError('Inline resource terminates its element')
    data = js.sub('', css.sub('', raw)).replace('</head>', '<style>\n' + '\n'.join(styles) + '\n</style>\n</head>')
    data = data.replace('</body>', ''.join(f'<script>{block}</script>\n' for block in blocks) + '</body>')
    if '<script src=' in data or '<link rel="stylesheet"' in data or not all(blocks) or not styles:
        raise ValueError('Map is not self-contained')
    allowed = ' '.join("'sha256-" + base64.b64encode(hashlib.sha256(script.encode()).digest()).decode() + "'"
                       for script in blocks)
    source = "'self'" if event else "'none'"
    csp = ("default-src 'none'; script-src " + allowed + "; "
           f"style-src 'unsafe-inline'; img-src data:; connect-src {source}; "
           f"worker-src {source}; child-src {source}; base-uri 'none'; form-action 'none'")
    if '<meta charset="utf-8">' not in data:
        raise ValueError('Missing charset for policy injection')
    return data.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n'
                        f'<meta http-equiv="Content-Security-Policy" content="{csp}">')


def artifacts(event):
    check = inline('tools/field/index.html')
    files = {'check/index.html': (check + '\n').encode()}
    if event:
        data = inline('index.html', event=event)
        worker = read('cache-key.js') + '\n' + read('sw.js').replace('__EVENT_ID__', event["id"])
        release = hashlib.sha256((data + worker).encode()).hexdigest()[:16]
        data = data.replace('<title>', f'<meta name="cpmap-release" content="{release}">\n<title>')
        doc = (data + '\n').encode()
        worker = worker.replace('__RELEASE__', release).replace('__DOCUMENT_SHA256__', hashlib.sha256(doc).hexdigest())
        files.update({
            'index.html': doc, 'sw.js': (worker + '\n').encode(),
            'server/points.txt': ('\n'.join(event["ids"]) + '\n').encode(),
            'server/event.txt': (event["id"] + '\n').encode(),
        })
        stats = event["stats"]
        print(f'{event["id"]} · {len(stats["halls"])} 馆 · {stats["points"]} 个地点 · {stats["stamps"]} 个集章点')
        for notice in stats["warnings"]:
            print("请复核 ·", notice, file=sys.stderr)
        print(f'{release}  {len(doc):,} bytes, {len(gzip.compress(doc, compresslevel=9, mtime=0)):,} gzip')
    return files


def build(out, event):
    out = out.resolve()
    if out == ROOT or out in ROOT.parents or (out / "package.json").is_file():
        raise SystemExit('请将 --out 指向独立的构建目录。')
    files = artifacts(event)
    out.mkdir(parents=True, exist_ok=True)
    # Complete validation and serialization before replacing a working preview.
    with TemporaryDirectory(dir=out) as stage:
        for name, data in files.items():
            target = Path(stage) / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        for name in files:
            dest = out / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            (Path(stage) / name).replace(dest)
    print(f'check/  {len(files["check/index.html"]):,} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument('--field', action='store_true', help='only build the standalone phone measurement page')
    selection.add_argument('--event', default='cp33', help='folder name in events/ (default cp33)')
    parser.add_argument('--out', type=Path, default=DIST, help='output directory')
    parser.add_argument('--preview', action='store_true', help='serve this build on loopback')
    parser.add_argument('--port', type=int, default=8787, help='loopback preview port')
    args = parser.parse_args()
    build(args.out, None if args.field else compile_event(args.event))
    if args.preview:
        sys.stdout.flush()
        os.execv(sys.executable, [sys.executable, '-B', str(ROOT / 'tests/serve.py'), '--preview',
                                 '--root', str(args.out.resolve()), '--port', str(args.port)])
