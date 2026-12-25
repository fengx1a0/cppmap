"""Build the standalone phone measurement page as a self-contained HTML file."""
import argparse
import base64
import hashlib
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"


def read(name):
    return (ROOT / name).read_text("utf-8").strip()


def inline(entry):
    css = re.compile(r'<link rel="stylesheet" href="(\./[\w-]+\.css)">')
    js = re.compile(r'<script src="((?:\./|\.\./\.\./)[\w-]+\.js)"></script>')
    raw = read(entry)
    base = Path(entry).parent
    scripts = [read(base / path) for path in js.findall(raw)]
    styles = [read(base / path) for path in css.findall(raw)]
    blocks = ["\n;\n".join(scripts)]
    if any('</script' in block.lower() for block in blocks) or any('</style' in x.lower() for x in styles):
        raise ValueError('Inline resource terminates its element')
    data = js.sub('', css.sub('', raw)).replace('</head>', '<style>\n' + '\n'.join(styles) + '\n</style>\n</head>')
    data = data.replace('</body>', ''.join(f'<script>{block}</script>\n' for block in blocks) + '</body>')
    if '<script src=' in data or '<link rel="stylesheet"' in data or not all(blocks) or not styles:
        raise ValueError('Page is not self-contained')
    allowed = ' '.join("'sha256-" + base64.b64encode(hashlib.sha256(script.encode()).digest()).decode() + "'"
                       for script in blocks)
    source = "'none'"
    csp = ("default-src 'none'; script-src " + allowed + "; "
           f"style-src 'unsafe-inline'; img-src data:; connect-src {source}; "
           f"worker-src {source}; child-src {source}; base-uri 'none'; form-action 'none'")
    if '<meta charset="utf-8">' not in data:
        raise ValueError('Missing charset for policy injection')
    return data.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n'
                        f'<meta http-equiv="Content-Security-Policy" content="{csp}">')


def build_check():
    check = inline('tools/field/index.html')
    target = DIST / 'check/index.html'
    target.parent.mkdir(exist_ok=True, parents=True)
    target.write_text(check + '\n', 'utf-8')
    print(f'check/  {target.stat().st_size:,} bytes')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--field', action='store_true', help='build the standalone phone measurement page')
    parser.parse_args()
    build_check()
