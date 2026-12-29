package com.deutsia.pinfold.net;

import org.json.JSONObject;

import java.io.Closeable;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketAddress;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

import javax.net.SocketFactory;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okio.Buffer;

/**
 * A closed copy of the internet: one local web server that plays every host, a SOCKS proxy, and a record of
 * every name lookup and every connection made outside the SOCKS proxy.
 */
final class TestNet implements Closeable {
    static final String ONION = "http://" + "a2".repeat(28) + ".onion";
    static final JSONObject DIRECT = new JSONObject(Map.of("mode", "direct"));
    static final String PIN = "https://www.pinterest.com/resource/PinResource/get/?data=x";
    static final String JPG = "https://i.pinimg.com/736x/aa/bb/cc.jpg";
    static final String MP4 = "https://v1.pinimg.com/videos/mc/720p/aa/bb.mp4";
    static final byte[] JPEG = image(0xFF, 0xD8, 0xFF, 0xE0);

    private static SSLContext tls;
    private static X509TrustManager trust;

    final File dir;
    final MockWebServer web = new MockWebServer();
    /** Plays an http:// instance. */
    final MockWebServer plain = new MockWebServer();
    final SocksStub socks;
    final MemoryPrefs prefs = new MemoryPrefs();
    final List<String> lookups = new CopyOnWriteArrayList<>();
    final List<String> connections = new CopyOnWriteArrayList<>();
    final Map<String, String> addresses = new HashMap<>();
    volatile boolean online = true;
    final Env env = new Env();
    private RouterCore core;

    TestNet() throws Exception {
        dir = Files.createTempDirectory("pinfold-net").toFile();
        loadTls();
        web.useHttps(tls.getSocketFactory(), false);
        web.start();
        plain.start();
        socks = new SocksStub(web.getPort(), plain.getPort());
        env.dns = host -> {
            lookups.add(host);
            String address = addresses.getOrDefault(host, "151.101.0.84");
            if (address.isEmpty()) throw new UnknownHostException(host);
            return Collections.singletonList(InetAddress.getByAddress(host, InetAddress.getByName(address).getAddress()));
        };
        env.sockets = new Recorder();
        env.ssl = tls.getSocketFactory();
        env.trust = trust;
        env.online = () -> online;
        env.free = folder -> Long.MAX_VALUE;
        env.torPort = socks.port();
    }

    RouterCore core() {
        if (core == null) core = new RouterCore(env, prefs, dir, new File(dir, "files"));
        return core;
    }

    /** A new process on the same phone. */
    RouterCore restart() {
        core = null;
        return core();
    }

    RouterCore direct() throws Exception {
        core().setRoute(DIRECT, true);
        return core;
    }

    RouterCore onion() throws Exception {
        return instance(ONION);
    }

    RouterCore instance(String base) throws Exception {
        core().setRoute(config(base), true);
        return core;
    }

    static JSONObject config(String base) {
        return new JSONObject(Map.of("mode", "instance", "base", base));
    }

    static MockResponse picture() {
        return new MockResponse().setHeader("Content-Type", "image/jpeg").setBody(new Buffer().write(JPEG));
    }

    static byte[] image(int... head) {
        byte[] b = new byte[2000];
        for (int i = 0; i < head.length; i++) b[i] = (byte) head[i];
        return b;
    }

    static byte[] readAll(InputStream in) throws IOException {
        try (InputStream i = in) {
            return i.readAllBytes();
        }
    }

    @Override
    public void close() throws IOException {
        if (core != null) core.shutdown();
        web.shutdown();
        plain.shutdown();
        socks.close();
    }

    private static synchronized void loadTls() throws Exception {
        if (tls != null) return;
        File store = File.createTempFile("pinfold-tls", ".p12");
        Files.delete(store.toPath());
        String hosts = "dns:www.pinterest.com,dns:i.pinimg.com,dns:s.pinimg.com,dns:v1.pinimg.com,dns:paste.rs,dns:pin.it,dns:api.pinterest.com,dns:pinfold.deutsia.com,"
            + "dns:instance.example,dns:evil.example";
        Process p = new ProcessBuilder(System.getProperty("java.home") + "/bin/keytool", "-genkeypair", "-alias", "t",
            "-keyalg", "EC", "-groupname", "secp256r1", "-dname", "CN=test", "-ext", "san=" + hosts, "-storetype", "PKCS12",
            "-storepass", "testtest", "-keystore", store.getPath()).redirectErrorStream(true).start();
        String log = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        if (p.waitFor() != 0) throw new IllegalStateException(log);
        KeyStore keys = KeyStore.getInstance("PKCS12");
        try (InputStream in = new FileInputStream(store)) {
            keys.load(in, "testtest".toCharArray());
        }
        Files.delete(store.toPath());
        KeyStore trusted = KeyStore.getInstance("PKCS12");
        trusted.load(null, null);
        trusted.setCertificateEntry("t", keys.getCertificate("t"));
        KeyManagerFactory kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        kmf.init(keys, "testtest".toCharArray());
        TrustManagerFactory tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        tmf.init(trusted);
        trust = (X509TrustManager) tmf.getTrustManagers()[0];
        tls = SSLContext.getInstance("TLS");
        tls.init(kmf.getKeyManagers(), tmf.getTrustManagers(), null);
    }

    static final class MemoryPrefs implements RouterCore.Prefs {
        final Map<String, String> values = new HashMap<>();
        boolean unreadable;
        boolean full;

        @Override
        public String get(String key) {
            if (unreadable) throw new ClassCastException("not a string");
            return values.get(key);
        }

        @Override
        public boolean put(String key, String value) {
            if (full) return false;
            values.put(key, value);
            return true;
        }
    }

    /** Sockets for everything except SOCKS. Public addresses end up at the local web server. */
    private final class Recorder extends SocketFactory {
        @Override
        public Socket createSocket() {
            return new Socket() {
                @Override
                public void connect(SocketAddress to, int timeout) throws IOException {
                    InetSocketAddress a = (InetSocketAddress) to;
                    String address = a.getAddress().getHostAddress();
                    connections.add(address + ":" + a.getPort());
                    boolean local = a.getAddress().isLoopbackAddress();
                    super.connect(local ? a : new InetSocketAddress("127.0.0.1", web.getPort()), timeout);
                }
            };
        }

        @Override
        public Socket createSocket(String host, int port) {
            throw new AssertionError();
        }

        @Override
        public Socket createSocket(String host, int port, InetAddress localHost, int localPort) {
            throw new AssertionError();
        }

        @Override
        public Socket createSocket(InetAddress host, int port) {
            throw new AssertionError();
        }

        @Override
        public Socket createSocket(InetAddress host, int port, InetAddress local, int localPort) {
            throw new AssertionError();
        }
    }

    static final class SocksStub implements Closeable {
        /** "name:port" for a name, "ip:..." when the client resolved the name itself. */
        final List<String> targets = new CopyOnWriteArrayList<>();
        final List<String> users = new CopyOnWriteArrayList<>();
        volatile int reply = 0;
        volatile boolean silent;
        private final ServerSocket server = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"));
        private final List<Socket> open = Collections.synchronizedList(new ArrayList<>());
        private final int tlsPort;
        private final int plainPort;

        SocksStub(int tlsPort, int plainPort) throws IOException {
            this.tlsPort = tlsPort;
            this.plainPort = plainPort;
            start(() -> {
                while (true) {
                    Socket s = server.accept();
                    // A thread waiting in accept() can still take one connection after the port was closed.
                    if (server.isClosed()) {
                        s.close();
                        return;
                    }
                    open.add(s);
                    start(() -> serve(s));
                }
            });
        }

        int port() {
            return server.getLocalPort();
        }

        private void serve(Socket client) throws IOException {
            DataInputStream in = new DataInputStream(client.getInputStream());
            OutputStream out = client.getOutputStream();
            in.readByte();
            in.readFully(new byte[in.readUnsignedByte()]);
            if (silent) return;
            out.write(new byte[] {5, 2});
            in.readByte();
            byte[] user = new byte[in.readUnsignedByte()];
            in.readFully(user);
            in.readFully(new byte[in.readUnsignedByte()]);
            users.add(new String(user, StandardCharsets.UTF_8));
            out.write(new byte[] {1, 0});
            in.readFully(new byte[3]);
            int type = in.readUnsignedByte();
            byte[] address = new byte[type == 3 ? in.readUnsignedByte() : type == 1 ? 4 : 16];
            in.readFully(address);
            int port = in.readUnsignedShort();
            targets.add((type == 3 ? new String(address, StandardCharsets.UTF_8) : "ip:" + type) + ":" + port);
            out.write(new byte[] {5, (byte) reply, 0, 1, 0, 0, 0, 0, 0, 0});
            if (reply != 0) {
                client.close();
                return;
            }
            Socket target = new Socket("127.0.0.1", port == 443 ? tlsPort : plainPort);
            open.add(target);
            start(() -> pipe(target, client));
            pipe(client, target);
        }

        private static void pipe(Socket from, Socket to) throws IOException {
            try (from; to) {
                from.getInputStream().transferTo(to.getOutputStream());
            }
        }

        private interface Job {
            void run() throws IOException;
        }

        private static void start(Job job) {
            Thread t = new Thread(() -> {
                try {
                    job.run();
                } catch (IOException ignored) {
                    // The other side hung up.
                }
            });
            t.setDaemon(true);
            t.start();
        }

        @Override
        public void close() throws IOException {
            server.close();
            synchronized (open) {
                for (Socket s : open) s.close();
            }
        }
    }
}
