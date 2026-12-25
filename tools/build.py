"""Build a one-request map, with versioned offline navigation on HTTPS."""
import argparse
import base64
import gzip
import hashlib
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"


def read(name):
    return (ROOT / name).read_text("utf-8").strip()


def inline(entry, *, check=False):
    css = re.compile(r'<link rel="stylesheet" href="(\./[\w-]+\.css)">')
    js = re.compile(r'<script src="((?:\./|\.\./\.\./)[\w-]+\.js)"></script>')
    raw = read(entry)
    base = Path(entry).parent
    scripts = [read(base / path) for path in js.findall(raw)]
    styles = [read(base / path) for path in css.findall(raw)]
    # Keep the main page's startup fallback in a separate script. The
    # self-test has no storage, backup, map worker or external resources.
    blocks = [] if check else [scripts.pop(0)]
    blocks.append("\n;\n".join(scripts))
    if any('</script' in block.lower() for block in blocks) or any('</style' in x.lower() for x in styles):
        raise ValueError('Inline resource terminates its element')
    data = js.sub('', css.sub('', raw)).replace('</head>', '<style>\n' + '\n'.join(styles) + '\n</style>\n</head>')
    data = data.replace('</body>', ''.join(f'<script>{block}</script>\n' for block in blocks) + '</body>')
    if '<script src=' in data or '<link rel="stylesheet"' in data or not all(blocks) or not styles:
        raise ValueError('Map is not self-contained')
    allowed = ' '.join("'sha256-" + base64.b64encode(hashlib.sha256(script.encode()).digest()).decode() + "'"
                       for script in blocks)
    source = "'none'" if check else "'self'"
    csp = ("default-src 'none'; script-src " + allowed + "; "
           f"style-src 'unsafe-inline'; img-src data:; connect-src {source}; "
           f"worker-src {source}; child-src {source}; base-uri 'none'; form-action 'none'")
    if '<meta charset="utf-8">' not in data:
        raise ValueError('Missing charset for policy injection')
    return data.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n'
                        f'<meta http-equiv="Content-Security-Policy" content="{csp}">')


def build_check():
    check = inline('tools/field/index.html', check=True)
    target = DIST / 'check/index.html'
    target.parent.mkdir(exist_ok=True, parents=True)
    target.write_text(check + '\n', 'utf-8')
    print(f'check/  {target.stat().st_size:,} bytes')


def build():
    data = inline('index.html')
    worker = read('sw.js')
    release = hashlib.sha256((data + worker).encode()).hexdigest()[:16]
    data = data.replace('<title>', f'<meta name="cpmap-release" content="{release}">\n<title>')
    doc = (data + '\n').encode()
    worker = worker.replace('__RELEASE__', release).replace('__DOCUMENT_SHA256__', hashlib.sha256(doc).hexdigest())
    DIST.mkdir(exist_ok=True)
    (DIST / 'index.html').write_bytes(doc)
    (DIST / 'sw.js').write_text(worker + '\n', 'utf-8')
    print(f'{release}  {len(doc):,} bytes, {len(gzip.compress(doc, compresslevel=9, mtime=0)):,} gzip')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--field', action='store_true', help='only build the standalone phone measurement page')
    if not parser.parse_args().field:
        build()
    build_check()
