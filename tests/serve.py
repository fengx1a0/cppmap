"""Run the full map and its API on loopback with a temporary database."""
import argparse
import sys
import threading
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from server.records import Handler, Server


class Site(Handler):
    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if path in ('/', '/cpmap'):
            self.send_response(302)
            self.send_header('Location', '/cpmap/')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        if path not in ('/cpmap/', '/cpmap/index.html', '/cpmap/sw.js', '/cpmap/check/'):
            return super().do_GET()
        resource = 'sw.js' if path.endswith('sw.js') else 'index.html'
        if path == '/cpmap/check/':
            resource = 'check/index.html'
        data = (ROOT / 'dist' / resource).read_bytes()
        self.send_response(200)
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('Content-Type', 'text/javascript' if resource == 'sw.js' else 'text/html')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--preview', action='store_true', help='serve until interrupted, even when stdin is closed')
parser.add_argument('--port', type=int, help='default: 8787 for preview, random for automation')
args = parser.parse_args()
port = args.port if args.port is not None else (8787 if args.preview else 0)
with TemporaryDirectory() as tmp:
    with Server('http://127.0.0.1', Path(tmp) / 'test.sqlite3', port=port) as httpd:
        httpd.RequestHandlerClass = Site
        httpd.host = '127.0.0.1:' + str(httpd.server_port)
        httpd.origin = 'http://' + httpd.host
        print(httpd.origin + '/cpmap/', flush=True)
        if args.preview:
            try:
                httpd.serve_forever()
            except KeyboardInterrupt:
                pass
        else:
            # Test runners signal cleanup by closing the control pipe.
            threading.Thread(target=httpd.serve_forever, daemon=True).start()
            sys.stdin.read()
            httpd.shutdown()
