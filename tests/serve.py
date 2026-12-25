"""A disposable copy of the production entry points for browser tests."""
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from server.records import Handler, Server


class Site(Handler):
    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if path != '/cpmap/check/':
            return super().do_GET()
        data = (ROOT / 'dist/check/index.html').read_bytes()
        self.send_response(200)
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


with TemporaryDirectory() as tmp:
    with Server('http://127.0.0.1', Path(tmp) / 'test.sqlite3', port=0) as httpd:
        httpd.RequestHandlerClass = Site
        httpd.host = '127.0.0.1:' + str(httpd.server_port)
        httpd.origin = 'http://' + httpd.host
        print(httpd.origin + '/cpmap/', flush=True)
        # Read once per short interval so the process can clean up on EOF.
        import threading
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        sys.stdin.read()
        httpd.shutdown()
