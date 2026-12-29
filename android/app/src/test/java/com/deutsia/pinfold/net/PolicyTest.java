package com.deutsia.pinfold.net;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;

import java.net.InetAddress;
import java.nio.charset.StandardCharsets;

public class PolicyTest {
    @Test
    public void pageAddresses() {
        for (String u : new String[] {"https://localhost/", "https://localhost/pin/1?a=b", "https://localhost/_app/a.js"}) {
            assertEquals(u, HostPolicy.Page.BUNDLED, HostPolicy.page(u));
        }
        for (String u : new String[] {"data:image/png;base64,AA", "blob:https://localhost/1"}) {
            assertEquals(u, HostPolicy.Page.INLINE, HostPolicy.page(u));
        }
        assertEquals(HostPolicy.Page.PICTURE, HostPolicy.page("https://localhost/_pf/i.pinimg.com/a/b.jpg"));
        for (String u : new String[] {"https://localhost/_capacitor_http_interceptor_?u=https://evil.example",
            "https://localhost/%5Fcapacitor_file_/data", "https://localhost/a/../_capacitor_content_/x", "http://localhost/",
            "https://localhost:8443/", "https://localhost.evil.example/", "https://evil.example/", "https://a@localhost/",
            "https://i.pinimg.com/a.jpg", "file:///data/data/x", "content://x/y", "ftp://localhost/", "about:blank", "", null}) {
            assertEquals(u, HostPolicy.Page.REFUSED, HostPolicy.page(u));
        }
    }

    @Test
    public void pictureAddresses() {
        assertEquals("https://i.pinimg.com/736x/a%20b.jpg", HostPolicy.canonical("https://localhost/_pf/i.pinimg.com/736x/a%20b.jpg"));
        for (String added : new String[] {"", "?2", "?own", "?own2"}) {
            String u = "https://localhost/_pf/i.pinimg.com/736x/a.jpg" + added;
            assertEquals(u, "https://i.pinimg.com/736x/a.jpg", HostPolicy.canonical(u));
            assertEquals(u, added.startsWith("?own"), HostPolicy.isCopyOnly(u));
        }
        for (String u : new String[] {"https://localhost/_pf/evil.example/a.jpg", "https://localhost/_pf/i.pinimg.com",
            "https://localhost/_pf/i.pinimg.com/a.jpg?x=1", "https://localhost/_pf/i.pinimg.com/a.jpg?1&x", "https://localhost/_pf/i.pinimg.com/a.jpg?own=1", "https://localhost/_pf/i.pinimg.com/a.jpg?1own", "https://localhost/_pf/i.pinimg.com:444/a.jpg",
            "https://localhost/_pf/u@i.pinimg.com/a.jpg", "https://localhost/_pf/evil.example%2F@i.pinimg.com/a.jpg", "https://localhost/_pf/",
            "https://localhost/_pf/v1.pinimg.com/a.mp4"}) {
            assertNull(u, HostPolicy.canonical(u));
        }
    }

    @Test
    public void privateAddresses() throws Exception {
        for (String a : new String[] {"127.0.0.1", "0.0.0.0", "10.1.1.1", "172.31.0.1", "192.168.0.1", "169.254.0.1", "100.100.0.1",
            "192.0.0.1", "198.18.0.1", "224.0.0.1", "255.255.255.255", "::", "::1", "::ffff:10.0.0.1", "fc00::1", "fe80::1", "fec0::1",
            "ff02::1", "64:ff9b::7f00:1", "64:ff9b:1::1", "2002:c0a8:101::1", "2001:0:1::1", "::a00:1"}) {
            assertFalse(a, HostPolicy.isPublic(InetAddress.getByName(a)));
        }
        for (String a : new String[] {"151.101.0.84", "172.32.0.1", "100.63.0.1", "2a04:4e42::84", "64:ff9b::9765:54"}) {
            assertTrue(a, HostPolicy.isPublic(InetAddress.getByName(a)));
        }
    }

    @Test
    public void addressIsStoredInOneSpelling() throws Exception {
        JSONObject c = new JSONObject().put("mode", "instance").put("images", "path").put("junk", 1)
            .put("base", " HTTP://" + "A2".repeat(28) + ".ONION/ ");
        JSONObject out = RouteConfig.parse(c).toJson();
        assertEquals(TestNet.ONION, out.getString("base"));
        assertEquals(3, out.length());
        assertEquals("path", out.getString("images"));
        assertEquals(Transport.Via.SOCKS, RouteConfig.parse(c).via);
        c.put("base", "http://proxyrr4qmb46amdiufytunrs6joupqzedxgakcgddmbwbawjk7a.b32.i2p");
        assertEquals(Transport.Via.HTTP, RouteConfig.parse(c).via);
        c.put("base", "https://bn.opnxng.com");
        assertEquals(Transport.Via.PLAIN, RouteConfig.parse(c).via);
    }

    @Test
    public void formOfPictureAddresses() {
        for (String src : new String[] {"/i.pinimg.com/a.jpg", "i.pinimg.com/a.jpg", "https://b.example/sub/i.pinimg.com/a.jpg"}) {
            assertEquals(src, true, RouteConfig.picturesByPath("<img class=x src=\"" + src + "\">"));
        }
        for (String src : new String[] {"/image_proxy.php?url=https://i.pinimg.com/a.jpg", "image_proxy.php?url=https%3A%2F%2Fi.pinimg.com%2Fa.jpg"}) {
            assertEquals(src, false, RouteConfig.picturesByPath("<img src='/logo.png'><img src='" + src + "'>"));
        }
        for (String page : new String[] {"", "<img>", "<img src='https://i.pinimg.com/a.jpg'>", "<img src='//i.pinimg.com/a.jpg'>", "<a href='/i.pinimg.com/a'>",
            "<img data-src='/i.pinimg.com/a'>", "<img ".repeat(100_000)}) {
            assertNull(RouteConfig.picturesByPath(page));
        }
    }

    @Test
    public void typesAreReadFromTheBytes() {
        assertType("image/jpeg jpg", TestNet.image(0xFF, 0xD8, 0xFF));
        assertType("image/png png", TestNet.image(0x89, 'P', 'N', 'G', 13, 10, 26, 10));
        assertType("image/gif gif", text("GIF89a......"));
        assertType("image/webp webp", text("RIFF1234WEBPVP8 "));
        assertType("image/avif avif", text("\0\0\0\40ftypavif...."));
        assertType("image/avif avif", text("\0\0\0\40ftypmif1\0\0\0\0mif1avif"));
        assertType("video/mp4 mp4", text("\0\0\0\40ftypisom...."));
        for (byte[] bad : new byte[][] {{}, {1}, text("<!DOCTYPE html>"), text("<?xml version="), text("<svg xmlns=..."), text("#EXTM3U\n#EXT"),
            text("RIFF1234WAVEfmt "), text("\0\0\0\40ftyp")}) {
            assertNull(MediaType.of(bad));
        }
    }

    private static byte[] text(String s) {
        return s.getBytes(StandardCharsets.ISO_8859_1);
    }

    private static void assertType(String expected, byte[] head) {
        MediaType t = MediaType.of(head);
        assertEquals(expected, t.mime + " " + t.ext);
    }
}
