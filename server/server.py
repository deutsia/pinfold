"""Keeps shared Pinfold collections. They arrive encrypted, and the key is in the part of the link that browsers and the
app never send, so nothing here can be read. No accounts, no log of requests. Python's own library only."""
import os, re, sqlite3, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DATA = os.environ.get('DATA', '/data')
SITE = os.environ.get('SITE', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'site'))
HOST = os.environ.get('HOST', '127.0.0.1')
PORT = int(os.environ.get('PORT', '8791'))
MAX_BODY = 4 << 20
MAX_TOTAL = int(os.environ.get('MAX_TOTAL_MB', '5000')) << 20
KEEP_DAYS = 365                      # since somebody last opened it
UPLOADS, WINDOW = 30, 3600           # per address and hour
MAX_BUSY = 32
# Uploads have places of their own, so that slow ones never keep anybody from opening a collection or the website.
MAX_UPLOADING, PER_ADDRESS = 16, 2
# For a whole upload, however steadily it moves. The app gives up after 300 seconds.
UPLOAD_SECONDS = int(os.environ.get('UPLOAD_SECONDS', '320'))

SHARE = re.compile(r'/s/([A-Za-z0-9_-]{22})')
BODY = re.compile(rb'[A-Za-z0-9_-]{40,}')
KINDS = {'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
         '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2'}


def site_files():
    """Address, file and kind of everything on the website. Nothing that is not listed here is ever given out."""
    found = {}
    for folder, _, names in os.walk(SITE):
        for name in names:
            path, kind = os.path.join(folder, name), KINDS.get(os.path.splitext(name)[1])
            if kind:
                found['/' + os.path.relpath(path, SITE).removesuffix('index.html')] = (path, kind)
    return found


FILES = site_files()

lock = threading.Lock()
busy = threading.BoundedSemaphore(MAX_BUSY)
uploading = threading.BoundedSemaphore(MAX_UPLOADING)
uploads = {}
running = {}                         # uploads going on now, by address
today = lambda: int(time.time() // 86400)


def open_store():
    db = sqlite3.connect(os.path.join(DATA, 'shares.db'), check_same_thread=False, isolation_level=None)
    db.execute('PRAGMA journal_mode=WAL')
    db.execute('PRAGMA secure_delete=ON')
    db.execute('CREATE TABLE IF NOT EXISTS share (id TEXT PRIMARY KEY, body BLOB NOT NULL, used INTEGER NOT NULL)')
    return db


def may_upload(who):
    """Counted in memory only, and forgotten after an hour."""
    now = time.monotonic()
    with lock:
        for key in [k for k, times in uploads.items() if now - times[-1] > WINDOW]:
            del uploads[key]
        times = [t for t in uploads.get(who, []) if now - t <= WINDOW]
        if len(times) >= UPLOADS:
            return False
        uploads[who] = times + [now]
        return True


def start_upload(who):
    with lock:
        if running.get(who, 0) >= PER_ADDRESS:
            return False
        running[who] = running.get(who, 0) + 1
        return True


def end_upload(who):
    with lock:
        running[who] -= 1
        if not running[who]:
            del running[who]


def store(key, body):
    with lock:
        if db.execute('UPDATE share SET used=? WHERE id=?', (today(), key)).rowcount:
            return 200                # The same collection was shared before. What is there is never replaced.
        if db.execute('SELECT COALESCE(SUM(LENGTH(body)), 0) FROM share').fetchone()[0] + len(body) > MAX_TOTAL:
            return 507
        db.execute('INSERT INTO share VALUES (?, ?, ?)', (key, body, today()))
        return 201


def load(key):
    with lock:
        row = db.execute('SELECT body, used FROM share WHERE id=?', (key,)).fetchone()
        if row and row[1] != today():
            db.execute('UPDATE share SET used=? WHERE id=?', (today(), key))
        return row and row[0]


def clean():
    while True:
        with lock:
            db.execute('DELETE FROM share WHERE used < ?', (today() - KEEP_DAYS,))
        time.sleep(86400)


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    timeout = 20
    server_version, sys_version = 'pinfold', ''

    def log_message(self, *args):
        pass

    def reply(self, status, body=b'', kind='text/plain; charset=utf-8', cache='no-store'):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', cache)
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        if self.path.startswith('/s/'):
            self.send_header('X-Robots-Tag', 'noindex')
        if status >= 400:
            self.close_connection = True
            self.send_header('Connection', 'close')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def guarded(self, places, work):
        if not places.acquire(blocking=False):
            return self.reply(503)
        try:
            work()
        finally:
            places.release()

    def do_GET(self):
        self.guarded(busy, self.get)

    do_HEAD = do_GET

    def do_PUT(self):
        self.guarded(uploading, self.put)

    def get(self):
        path = self.path.split('?', 1)[0]
        if path in FILES:
            path, kind = FILES[path]
            with open(path, 'rb') as f:
                return self.reply(200, f.read(), kind, 'public, max-age=300, no-transform')
        if path == '/health':
            with lock:
                db.execute('SELECT 1 FROM share LIMIT 1').fetchone()
            return self.reply(200, b'ok')
        found = SHARE.fullmatch(path)
        body = found and load(found[1])
        return self.reply(200, body) if body else self.reply(404)

    def put(self):
        found = SHARE.fullmatch(self.path)
        length = self.headers.get('Content-Length', '')
        if not found:
            return self.reply(404)
        if not re.fullmatch(r'\d{1,9}', length):
            return self.reply(411)
        if int(length) > MAX_BODY:
            return self.reply(413)
        # Set by Cloudflare. The port must be reachable for the tunnel only, or anybody could write it.
        who = self.headers.get('CF-Connecting-IP') or self.client_address[0]
        if not start_upload(who):
            return self.reply(429)
        try:
            if not may_upload(who):
                return self.reply(429)
            body = self.read_body(int(length))
        finally:
            end_upload(who)
        if body is None:
            return self.reply(408)
        if len(body) != int(length) or not BODY.fullmatch(body):
            return self.reply(400)
        self.reply(store(found[1], body))

    def read_body(self, length):
        """None when it takes too long. `timeout` is only for each single read."""
        end = time.monotonic() + UPLOAD_SECONDS
        body = bytearray()
        while len(body) < length:
            part = self.rfile.read1(min(length - len(body), 1 << 16))
            if not part:
                break
            if time.monotonic() > end:
                return None
            body += part
        return bytes(body)


if __name__ == '__main__':
    os.umask(0o077)
    db = open_store()
    threading.Thread(target=clean, daemon=True).start()
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
