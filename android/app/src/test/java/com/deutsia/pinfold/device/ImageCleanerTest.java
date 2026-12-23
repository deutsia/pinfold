package com.deutsia.pinfold.device;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;

/** The sample pictures carry EXIF (artist, place, orientation 6), XMP, and where possible IPTC, comments and a preview. */
public class ImageCleanerTest {
    private static byte[] sample(String name) throws IOException {
        try (InputStream in = ImageCleanerTest.class.getResourceAsStream(name)) {
            return in.readAllBytes();
        }
    }

    private static byte[] clean(byte[] in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageCleaner.clean(FileType.of(ByteBuffer.wrap(in)), ByteBuffer.wrap(in), out);
        return out.toByteArray();
    }

    private static String text(byte[] b) {
        return new String(b, StandardCharsets.ISO_8859_1);
    }

    private static int count(byte[] in, String part) {
        return text(in).split(java.util.regex.Pattern.quote(part), -1).length - 1;
    }

    @Test
    public void removesMetadataAndKeepsProfileAndOrientation() throws Exception {
        for (String name : new String[] {"baseline.jpg", "progressive.jpg", "text.png", "lossy.webp"}) {
            byte[] before = sample(name);
            byte[] after = clean(before);
            assertTrue(name, text(before).contains("SECRET"));
            for (String trace : new String[] {"SECRET", "xmp", "photoshop", "GPS", "Photoshop"}) {
                assertFalse(name + " " + trace, text(after).contains(trace));
            }
            String profile = name.endsWith("jpg") ? "ICC_PROFILE\0" : name.endsWith("png") ? "iCCP" : "ICCP";
            assertTrue(name, count(before, profile) > 0);
            assertEquals(name, count(before, profile), count(after, profile));
            // Big endian, one entry: orientation, short, one value, 6.
            assertEquals(name, 1, count(after, "MM\0*\0\0\0\b\0\1\1\u0012\0\3\0\0\0\1\0\6\0\0\0\0\0\0"));
            assertArrayEquals(name + " cleaned twice", after, clean(after));
            dump(name, after);
        }
    }

    @Test
    public void copiesThePictureItselfByteForByte() throws Exception {
        byte[] before = sample("baseline.jpg");
        byte[] after = clean(before);
        int from = text(before).lastIndexOf("\u00FF\u00DA");
        int to = text(after).lastIndexOf("\u00FF\u00DA");
        assertArrayEquals(
            Arrays.copyOfRange(before, from, before.length), Arrays.copyOfRange(after, to, after.length));
    }

    @Test
    public void leavesGifAndPlainWebpAlone() throws Exception {
        assertArrayEquals(sample("moving.gif"), clean(sample("moving.gif")));
        assertArrayEquals(sample("plain.webp"), clean(sample("plain.webp")));
    }

    @Test
    public void webpSizeAndFlagsMatchTheContent() throws Exception {
        byte[] after = clean(sample("lossy.webp"));
        assertEquals(after.length - 8, ByteBuffer.wrap(after).order(java.nio.ByteOrder.LITTLE_ENDIAN).getInt(4));
        int flags = after[text(after).indexOf("VP8X") + 8];
        assertEquals("EXIF yes, XMP no, ICC yes", 0x08 | 0x20, flags & (0x08 | 0x04 | 0x20));
    }

    @Test
    public void dropsWhatFollowsThePicture() throws Exception {
        for (String name : new String[] {"baseline.jpg", "text.png", "lossy.webp"}) {
            byte[] before = sample(name);
            byte[] longer = Arrays.copyOf(before, before.length + 9);
            System.arraycopy("SECRET 2!".getBytes(StandardCharsets.ISO_8859_1), 0, longer, before.length, 9);
            assertArrayEquals(name, clean(before), clean(longer));
        }
    }

    @Test
    public void refusesDamagedPicturesAndWritesNothing() throws Exception {
        for (String name : new String[] {"baseline.jpg", "text.png", "lossy.webp"}) {
            byte[] whole = sample(name);
            for (int length : new int[] {12, 40, 200, 600}) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                ByteBuffer cut = ByteBuffer.wrap(Arrays.copyOf(whole, length));
                DeviceException e = assertThrows(name + " " + length, DeviceException.class,
                    () -> ImageCleaner.clean(FileType.of(cut), cut, out));
                assertEquals("BAD_CONTENT", e.code);
                assertEquals(0, out.size());
            }
        }
    }

    /** Any broken input must end in a result or in BAD_CONTENT, never in another exception or an endless loop. */
    @Test(timeout = 60_000)
    public void survivesRandomDamage() throws Exception {
        java.util.Random random = new java.util.Random(7);
        for (String name : new String[] {"baseline.jpg", "progressive.jpg", "text.png", "lossy.webp"}) {
            byte[] whole = sample(name);
            for (int round = 0; round < 3000; round++) {
                byte[] b = Arrays.copyOf(whole, round % 3 == 0 ? 16 + random.nextInt(whole.length - 16) : whole.length);
                for (int i = 0; i < 4; i++) b[12 + random.nextInt(b.length - 12)] = (byte) random.nextInt();
                try {
                    clean(b);
                } catch (DeviceException e) {
                    assertEquals("BAD_CONTENT", e.code);
                }
            }
        }
    }

    @Test
    public void knowsFilesByTheirBytes() throws Exception {
        assertEquals(FileType.JPEG, FileType.of(ByteBuffer.wrap(sample("baseline.jpg"))));
        assertEquals(FileType.PNG, FileType.of(ByteBuffer.wrap(sample("text.png"))));
        assertEquals(FileType.GIF, FileType.of(ByteBuffer.wrap(sample("moving.gif"))));
        assertEquals(FileType.WEBP, FileType.of(ByteBuffer.wrap(sample("lossy.webp"))));
        assertEquals(FileType.MP4, typeOf("\0\0\0\u0020ftypisom"));
        assertEquals(FileType.WEBM, typeOf("\u001A\u0045\u00DF\u00A3...."));
        for (String other : new String[] {"", "\u00FF\u00D8", "<html>", "#EXTM3U\n#EXT", "\0\0\0\u0020ftypavif", "RIFF....WAVE"}) {
            assertEquals(null, typeOf(other));
        }
    }

    private static FileType typeOf(String bytes) {
        return FileType.of(ByteBuffer.wrap(bytes.getBytes(StandardCharsets.ISO_8859_1)));
    }

    /** PINFOLD_DUMP=/some/folder keeps the results, to look at them with other tools. */
    private static void dump(String name, byte[] bytes) throws IOException {
        String dir = System.getenv("PINFOLD_DUMP");
        if (dir != null) Files.write(Path.of(dir, name), bytes);
    }
}
