package com.deutsia.pinfold.device;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import com.deutsia.pinfold.net.Fetched;
import com.deutsia.pinfold.net.RouteException;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public class DownloadsTest {
    @Rule
    public final TemporaryFolder tmp = new TemporaryFolder();

    private final List<String> asked = new ArrayList<>();
    private final Map<String, Object> answers = new java.util.HashMap<>();

    /** Labels everything as JPEG, because only the bytes may count. */
    private Fetched fetch(String url, long max) throws IOException {
        asked.add(url);
        if (answers.get(url) instanceof IOException e) throw e;
        File file = tmp.newFile();
        Files.write(file.toPath(), (byte[]) answers.get(url));
        return new Fetched(new byte[0], file, "image/jpeg", "jpg");
    }

    private static byte[] sample(String name) throws IOException {
        try (InputStream in = DownloadsTest.class.getResourceAsStream(name)) {
            return in.readAllBytes();
        }
    }

    private String failure(boolean video, String... urls) {
        return assertThrows(DeviceException.class, () -> Downloads.first(this::fetch, List.of(urls), video, m -> "")).code;
    }

    @Test
    public void takesTheFirstUsableFileAndDeletesTheTemporaryOnes() throws Exception {
        answers.put("refused", new RouteException("BAD_CONTENT"));
        answers.put("html", "<html>".getBytes(StandardCharsets.UTF_8));
        answers.put("good", sample("text.png"));
        answers.put("later", sample("baseline.jpg"));
        Downloads.Media media = Downloads.first(this::fetch, List.of("refused", "html", "good", "later"), false, m -> {
            assertTrue(m.file().exists());
            return m;
        });
        assertEquals(2, media.index());
        assertEquals("png", media.type().ext);
        assertEquals(List.of("refused", "html", "good"), asked);
        assertArrayEquals(new String[0], tmp.getRoot().list());
    }

    @Test
    public void aDamagedPictureFallsBackToTheNextAddress() throws Exception {
        answers.put("cut", java.util.Arrays.copyOf(sample("text.png"), 300));
        answers.put("good", sample("baseline.jpg"));
        File dir = tmp.newFolder();
        File saved = Downloads.first(this::fetch, List.of("cut", "good"), false, m -> Gallery.write(dir, m, "p.jpg"));
        assertArrayEquals(new String[] {"p.jpg"}, dir.list());
        assertFalse(new String(Files.readAllBytes(saved.toPath()), StandardCharsets.ISO_8859_1).contains("SECRET"));
    }

    @Test
    public void stopsWhenNoAddressCanWork() {
        for (String code : List.of("ROUTE_DOWN", "BLOCKED", "OFFLINE")) {
            asked.clear();
            answers.put("a", new RouteException(code));
            assertEquals(code, failure(false, "a", "b"));
            assertEquals(List.of("a"), asked);
        }
        answers.put("a", new IOException("write failed: ENOSPC (No space left on device)"));
        assertEquals("STORAGE_FULL", failure(false, "a", "b"));
        // As the router reports it.
        IOException wrapped = new RouteException("IO");
        wrapped.initCause((IOException) answers.get("a"));
        answers.put("a", wrapped);
        asked.clear();
        assertEquals("STORAGE_FULL", failure(false, "a", "b"));
        assertEquals(List.of("a"), asked);
        assertEquals("NOT_ALLOWED", failure(false));
    }

    @Test
    public void pictureAndVideoAreNotMixedUp() throws Exception {
        answers.put("picture", sample("baseline.jpg"));
        answers.put("video", "\0\0\0\u0020ftypisom".getBytes(StandardCharsets.ISO_8859_1));
        assertEquals("BAD_CONTENT", failure(true, "picture"));
        assertEquals("BAD_CONTENT", failure(false, "video"));
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Downloads.first(this::fetch, List.of("video"), true, m -> {
            m.writeTo(out);
            return m;
        });
        assertArrayEquals((byte[]) answers.get("video"), out.toByteArray());
    }

    @Test
    public void nothingExistingIsOverwrittenAndNothingUnfinishedStays() throws Exception {
        File dir = tmp.newFolder();
        answers.put("good", sample("baseline.jpg"));
        for (int i = 0; i < 3; i++) Downloads.first(this::fetch, List.of("good"), false, m -> Gallery.write(dir, m, "p.jpg"));
        String[] names = dir.list();
        java.util.Arrays.sort(names);
        assertArrayEquals(new String[] {"p (1).jpg", "p (2).jpg", "p.jpg"}, names);

        answers.put("cut", java.util.Arrays.copyOf(sample("text.png"), 300));
        assertThrows(IOException.class,
            () -> Downloads.first(this::fetch, List.of("cut"), false, m -> Gallery.write(dir, m, "q.jpg")));
        assertEquals(3, dir.list().length);
    }

    @Test
    public void namesSayNothingAboutTheSource() {
        LocalDateTime time = LocalDateTime.of(2026, 12, 23, 14, 15, 2);
        assertEquals("picture-20261223-141502.jpg", Names.forMedia(FileType.JPEG, time));
        assertEquals("picture-20261223-141502-2.png", Names.forMedia(FileType.PNG, time));
        assertEquals("video-20261223-141503.mp4", Names.forMedia(FileType.MP4, time.plusSeconds(1)));
        java.util.Locale before = java.util.Locale.getDefault();
        try {
            java.util.Locale.setDefault(java.util.Locale.forLanguageTag("ar-EG-u-nu-arab"));
            assertEquals("picture-20261223-141504.gif", Names.forMedia(FileType.GIF, time.plusSeconds(2)));
        } finally {
            java.util.Locale.setDefault(before);
        }
    }

    @Test
    public void namesFromThePageCannotLeaveTheFolder() {
        assertEquals("Summer 2026.pinfold.json", Names.clean("Summer 2026.pinfold.json"));
        assertEquals("_.._etc_passwd", Names.clean("../../etc/passwd"));
        assertEquals("a_b.json", Names.clean("a\n\0b.json"));
        assertEquals("file", Names.clean(".."));
        assertEquals("file", Names.clean(null));
        String longName = Names.clean("x".repeat(300) + ".pinfold.json");
        assertTrue(longName.length() <= 60 && longName.endsWith(".pinfold.json"));
    }

    @Test
    public void aFileThatBrokeOffIsNotReportedAsMissing() {
        // Most videos have one right address and some guesses that do not exist.
        for (String code : List.of("TIMEOUT", "IO", "SERVER_ERROR", "TOO_MANY")) {
            answers.put("broke off", new RouteException(code));
            answers.put("guess", new RouteException("BAD_CONTENT"));
            asked.clear();
            assertEquals(code, failure(true, "guess", "broke off", "guess"));
            assertEquals("all were tried", 3, asked.size());
        }
        assertEquals("BAD_CONTENT", failure(true, "guess", "guess"));
        answers.put("offline", new RouteException("OFFLINE"));
        assertEquals("OFFLINE", failure(true, "broke off", "offline", "guess"));
    }

    private static String read(byte[] file, long max) throws IOException {
        StringBuilder all = new StringBuilder();
        try (Parts.Source source = new Parts.Source(new ByteArrayInputStream(file), max)) {
            for (String part; !(part = source.next()).isEmpty(); ) {
                assertTrue(part.length() <= Parts.LENGTH + 1);
                assertFalse(Character.isHighSurrogate(part.charAt(part.length() - 1)));
                all.append(part);
            }
        }
        return all.toString();
    }

    @Test
    public void aLargeTextIsWrittenAndReadInParts() throws Exception {
        String text = "ä".repeat(Parts.LENGTH - 1) + "\uD83C\uDF37" + "b".repeat(Parts.LENGTH);
        File cache = tmp.newFolder();
        String name = Parts.add(cache, null, "[");
        assertEquals(name, Parts.add(cache, name, text));
        byte[] file = Files.readAllBytes(Parts.get(cache, name).toPath());
        assertEquals("[" + text, new String(file, StandardCharsets.UTF_8));
        assertEquals("[" + text, read(file, file.length));
        Parts.discard(cache, name);
        assertArrayEquals(new String[0], new File(cache, Parts.DIR).list());
        for (String wrong : List.of(name, "../" + name, "")) {
            assertEquals("BAD_CONTENT", assertThrows(DeviceException.class, () -> Parts.add(cache, wrong, "x")).code);
        }
    }

    @Test
    public void importedTextIsLimitedAndDecodedStrictly() throws Exception {
        byte[] text = "\uFEFF{\"name\":\"Käse\"}".getBytes(StandardCharsets.UTF_8);
        assertEquals("{\"name\":\"Käse\"}", read(text, text.length));
        assertEquals("TOO_LARGE", assertThrows(DeviceException.class,
            () -> read(text, text.length - 1)).code);
        assertEquals("BAD_CONTENT", assertThrows(DeviceException.class,
            () -> read(new byte[] {(byte) 0xC3, 'x'}, 10)).code);
        assertEquals("cut off", "BAD_CONTENT", assertThrows(DeviceException.class,
            () -> read(new byte[] {'x', (byte) 0xC3}, 10)).code);
    }
}
