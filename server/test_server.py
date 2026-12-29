import base64, hashlib, http.client, os, re, socket, subprocess, sys, tempfile, time, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); PORT = 18791; ID = 'A' * 22

class Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()
        cls.p = subprocess.Popen([sys.executable, '-I', HERE + '/server.py'], env={'DATA': cls.dir.name, 'PORT': str(PORT), 'MAX_TOTAL_MB': '9', 'UPLOAD_SECONDS': '3'})
        for _ in range(50):
            try: cls.ask('GET', '/health'); break
            except OSError: time.sleep(.1)
    @classmethod
    def tearDownClass(cls): cls.p.terminate(); cls.p.wait(); cls.dir.cleanup()
    @staticmethod
    def ask(method, path, body=None, who='1.1.1.1', **head):
        c = http.client.HTTPConnection('127.0.0.1', PORT, timeout=10)
        c.request(method, path, body, {'CF-Connecting-IP': who, **head}); r = c.getresponse(); return r.status, r.read()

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
            s = socket.create_connection(('127.0.0.1', PORT), timeout=10); slow.append(s)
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

if __name__ == '__main__': unittest.main()
