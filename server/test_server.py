import base64, hashlib, http.client, os, re, socket, subprocess, sys, tempfile, time, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); ID = 'A' * 22

class Server(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        cls.p = subprocess.Popen([sys.executable, '-I', HERE + '/server.py'], env={'DATA': cls.dir.name, 'PORT': str(cls.PORT), **cls.ENV})
        for _ in range(50):
            try: cls.ask('GET', '/health'); break
            except OSError: time.sleep(.1)
    @classmethod
    def tearDownClass(cls): cls.p.terminate(); cls.p.wait(); cls.dir.cleanup()
    @classmethod
    def ask(cls, method, path, body=None, who='1.1.1.1', **head):
        c = http.client.HTTPConnection('127.0.0.1', cls.PORT, timeout=10)
        c.request(method, path, body, {'CF-Connecting-IP': who, **head}); r = c.getresponse(); return r.status, r.read()

class Test(Server):
    PORT, ENV = 18791, {'MAX_TOTAL_MB': '9', 'SHARE_SECONDS': '3'}

    def test_keeps_and_never_replaces(self):
        self.assertEqual(self.ask('PUT', '/s/' + ID, 'x' * 100)[0], 201)
        self.assertEqual(self.ask('PUT', '/s/' + ID, 'y' * 100)[0], 200)
        self.assertEqual(self.ask('GET', '/s/' + ID), (200, b'x' * 100))
        self.assertEqual(self.ask('GET', '/s/' + 'B' * 22)[0], 404)
    def test_refuses(self):
        for path, body, status in [('/s/short', 'x' * 100, 404), ('/s/../etc', 'x' * 100, 404), ('/s/' + 'C' * 22, 'x' * 5, 400), ('/s/' + 'C' * 22, '<b>' * 50, 400)]:
            self.assertEqual(self.ask('PUT', path, body, who='2.2.2.2')[0], status, path)
        self.assertEqual(self.ask('PUT', '/s/' + 'C' * 22, None, who='2.2.2.2', **{'Content-Length': str(5 << 20)})[0], 413)
        for path in ['/server.py', '/../server.py', '/shares.db', '/s/', '/site/index.html', '/index.html', '/de', '/de/../../server.py', '/fonts/']: self.assertEqual(self.ask('GET', path)[0], 404, path)
    def test_limits(self):
        self.assertEqual([self.ask('PUT', '/s/' + f'{i:022}', 'x' * 50, who='3.3.3.3')[0] for i in range(32)], [201] * 30 + [429] * 2)
        big = 'z' * (4 << 20)
        self.assertEqual([self.ask('PUT', '/s/' + f'{i:021}b', big, who='4.4.4.4')[0] for i in range(3)], [201, 201, 507])
    def test_slow_uploads_do_not_block_others(self):
        slow = []
        def upload(who, n):
            s = socket.create_connection(('127.0.0.1', self.PORT), timeout=10); slow.append(s)
            s.sendall(f'PUT /s/{n:021}c HTTP/1.1\r\nHost: x\r\nCF-Connecting-IP: {who}\r\nContent-Length: 4000\r\n\r\nA'.encode())
        try:
            for n in range(2): upload('5.5.5.5', n)
            time.sleep(.3)
            self.assertEqual(self.ask('PUT', '/s/' + 'D' * 22, 'x' * 50, who='5.5.5.5')[0], 429)
            self.assertEqual(self.ask('PUT', '/s/' + 'D' * 22, 'x' * 50, who='6.6.6.6')[0], 201)
            for n in range(2, 40): upload(f'7.7.7.{n // 2}', n)
            time.sleep(.3)
            self.assertEqual(self.ask('PUT', '/s/' + 'E' * 22, 'x' * 50, who='6.6.6.6')[0], 503)
            for path in ['/', '/health', '/s/' + 'D' * 22]: self.assertEqual(self.ask('GET', path)[0], 200, path)
            # One byte now and then does not keep the place.
            for _ in range(8):
                time.sleep(.5)
                try: slow[0].sendall(b'A')
                except OSError: break
            self.assertIn(b' 408 ', slow[0].recv(100))
            # An end without a break, so that the server has nothing to complain about.
            for s in slow[1:]: s.shutdown(socket.SHUT_WR)
            time.sleep(.3)
            self.assertEqual(self.ask('PUT', '/s/' + 'E' * 22, 'x' * 50, who='5.5.5.5')[0], 201)
        finally:
            for s in slow: s.close()
    def test_page(self):
        self.assertIn(b'Open in Pinfold', self.ask('GET', '/')[1]); self.assertIn(b'preview', self.ask('GET', '/.well-known/assetlinks.json')[1])
        self.assertEqual(self.ask('HEAD', '/'), (200, b''))
        # Only the page's own script may run: the key is in the address, and Cloudflare likes to add scripts.
        page = self.ask('GET', '/')[1]
        script = base64.b64encode(hashlib.sha256(re.search(rb'<script>(.*?)</script>', page, re.S)[1]).digest())
        self.assertIn(b"script-src 'sha256-" + script + b"'", page)
    def test_website(self):
        languages = [d for d in os.listdir(HERE + '/site') if len(d) == 2]
        self.assertEqual(len(languages), 18)
        for path in ['/'] + [f'/{l}/' for l in languages]:
            status, page = self.ask('GET', path)
            self.assertEqual(status, 200, path)
            for link in set(re.findall(rb'(?:src|href)="(/[^"]*)"', page)): self.assertEqual(self.ask('GET', link.decode())[0], 200, (path, link))
            if path != '/': self.assertNotIn(b'<script', page)

class Fair(Server):
    PORT, ENV = 18792, {'MAX_DAY_MB': '9', 'SHARE_SECONDS': '8', 'STALL_SECONDS': '2'}
    BIG = 'z' * (4 << 20)

    def reader(self, key, who):
        s = socket.socket(); s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 65536); s.connect(('127.0.0.1', self.PORT)); s.settimeout(10)
        s.sendall(f'GET /s/{key} HTTP/1.1\r\nHost: x\r\nCF-Connecting-IP: {who}\r\n\r\n'.encode())
        return s
    def read(self, s, rate, seconds):
        n, end = 0, time.monotonic() + seconds
        try:
            while n < 4 << 20 and (part := s.recv(16384)):
                n += len(part)
                if time.monotonic() < end: time.sleep(len(part) / rate)
            return n
        except OSError: return n
    def test_one_address_cannot_fill_the_store(self):
        put = lambda n, who, body='x' * 500: self.ask('PUT', '/s/' + f'{n:021}d', body, who=who)[0]
        # One IPv6 connection changes its address as it likes, but not the first half.
        self.assertEqual([put(n, f'2001:db8:0:1::{n + 1:x}', self.BIG) for n in range(3)], [201, 201, 429])
        self.assertEqual(put(9, '2001:db8:0:2::1'), 201)
        # Sharing the same once more takes no room.
        self.assertEqual([put(n, '8.8.8.8', self.BIG) for n in (0, 1, 0, 1)], [200] * 4)
        self.assertEqual([put(n, who, self.BIG) for n, who in [(4, '9.9.9.9'), (5, '::ffff:9.9.9.9'), (6, '9.9.9.9'), (6, '9.9.9.8')]], [201, 201, 429, 201])
    def test_slow_downloads(self):
        key = 'S' * 22
        self.assertEqual(self.ask('PUT', '/s/' + key, self.BIG, who='10.0.0.1')[0], 201)
        with self.reader(key, '10.0.0.2') as s: self.assertGreaterEqual(self.read(s, 600_000, 8), 4 << 20)
        with self.reader(key, '10.0.0.2') as s: self.assertLess(self.read(s, 100_000, 11), 4 << 20)
        slow = [self.reader(key, '2001:db8:0:3::%x' % n) for n in range(4)]
        try:
            time.sleep(.3)
            self.assertEqual(self.ask('GET', '/s/' + key, who='2001:db8:0:3::9')[0], 429)
            self.assertEqual(self.ask('GET', '/s/' + key, who='10.0.0.3')[0], 200)
            for n in range(28): slow.append(self.reader(key, f'10.0.1.{n // 4}')); time.sleep(.02)
            time.sleep(.3)
            self.assertEqual(self.ask('GET', '/s/' + key, who='10.0.0.3')[0], 503)
            for path in ['/', '/health']: self.assertEqual(self.ask('GET', path)[0], 200, path)
            # Who takes nothing at all loses the place.
            time.sleep(3)
            self.assertEqual(self.ask('GET', '/s/' + key, who='10.0.0.3')[0], 200)
        finally:
            for s in slow: s.close()

class Unit(unittest.TestCase):
    def test_threads_for_all_places(self):
        unit, server = (open(os.path.join(HERE, name)).read() for name in ['pinfold-share.service', 'server.py'])
        places = [int(n) for n in re.findall(r'^MAX_(?:BUSY|UPLOADING|READING)\b.*?= (\d+)', server, re.M)]
        self.assertEqual(len(places), 3)
        self.assertGreaterEqual(int(re.search(r'^TasksMax=(\d+)$', unit, re.M)[1]), 2 * sum(places))

if __name__ == '__main__': unittest.main()
