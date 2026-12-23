package com.deutsia.pinfold.device;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.Channels;
import java.nio.channels.WritableByteChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.zip.CRC32;

/**
 * Copies a picture without its metadata (EXIF, XMP, IPTC, comments, embedded previews). Picture data is copied byte for
 * byte. The colour profile stays, and so does the orientation, as an EXIF block that holds nothing else.
 */
final class ImageCleaner {
    private static final Set<String> PNG_KEEP = Set.of(
        "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "hIST", "pHYs", "sPLT",
        "cICP", "mDCV", "cLLI", "acTL", "fcTL", "fdAT");
    private static final Set<String> WEBP_KEEP = Set.of("VP8X", "VP8 ", "VP8L", "ALPH", "ANIM", "ANMF", "ICCP");
    private static final String EXIF = "Exif\0\0";

    private final ByteBuffer in;
    private final int end;
    /** Parts of the result in order: int[]{from, to} of the source, or byte[]. */
    private final List<Object> parts = new ArrayList<>();
    private int orientation = 1;

    private ImageCleaner(ByteBuffer in) {
        this.in = in;
        this.end = in.limit();
    }

    /** Writes nothing when the picture is damaged; then it throws BAD_CONTENT. */
    static void clean(FileType type, ByteBuffer in, OutputStream out) throws IOException {
        ImageCleaner c = new ImageCleaner(in);
        switch (type) {
            case JPEG -> c.jpeg();
            case PNG -> c.png();
            case WEBP -> c.webp();
            default -> c.keep(0, c.end);
        }
        WritableByteChannel channel = Channels.newChannel(out);
        for (Object part : c.parts) {
            if (part instanceof byte[] bytes) {
                out.write(bytes);
            } else {
                int[] range = (int[]) part;
                ByteBuffer slice = in.duplicate();
                slice.limit(range[1]);
                slice.position(range[0]);
                while (slice.hasRemaining()) channel.write(slice);
            }
        }
    }

    private void jpeg() throws IOException {
        keep(0, 2);
        int at = 2;
        int exifSlot = 1;
        boolean scanSeen = false;
        while (true) {
            // Only fill bytes may stand before a marker.
            if (at >= end) {
                // Decoders show a picture whose end marker is missing, so it is worth saving.
                if (scanSeen) break;
                throw damaged();
            }
            if (u8(at) != 0xFF) throw damaged();
            while (at + 1 < end && u8(at + 1) == 0xFF) at++;
            if (at + 1 >= end) {
                if (scanSeen) break;
                throw damaged();
            }
            int marker = u8(at + 1);
            if (marker == 0xD9) {
                if (!scanSeen) throw damaged();
                keep(at, at + 2);
                // What follows is not part of this picture: a second one, or a film.
                break;
            }
            if (marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
                keep(at, at + 2);
                at += 2;
                continue;
            }
            if (marker == 0x00 || marker == 0xD8) throw damaged();
            int next = at + 2 + u16(at + 2);
            if (next < at + 4 || next > end) throw damaged();
            if (marker == 0xE0) {
                if (next - at >= 18 && FileType.starts(in, at + 4, "JFIF\0")) {
                    if (parts.size() == 1) exifSlot = 2;
                    parts.add(jfifWithoutPreview(at));
                }
            } else if (keepJpegSegment(marker, at + 4)) {
                keep(at, next);
            } else if (marker == 0xE1) {
                readOrientation(at + 4, next);
            }
            at = next;
            if (marker == 0xDA) {
                scanSeen = true;
                int from = at;
                at = endOfScan(at);
                keep(from, at);
            }
        }
        if (orientation != 1) {
            byte[] tiff = orientationTiff();
            ByteBuffer block = ByteBuffer.allocate(10 + tiff.length);
            block.putShort((short) 0xFFE1).putShort((short) (8 + tiff.length));
            block.put(EXIF.getBytes(StandardCharsets.ISO_8859_1)).put(tiff);
            parts.add(exifSlot, block.array());
        }
    }

    private byte[] jfifWithoutPreview(int at) {
        byte[] segment = new byte[18];
        for (int i = 0; i < 16; i++) segment[i] = in.get(at + i);
        segment[2] = 0;
        segment[3] = 16;
        return segment;
    }

    private boolean keepJpegSegment(int marker, int from) {
        return switch (marker) {
            case 0xE2 -> FileType.starts(in, from, "ICC_PROFILE\0");
            // Says how the colours are stored. Without it some pictures get wrong colours.
            case 0xEE -> FileType.starts(in, from, "Adobe");
            default -> !(marker >= 0xE1 && marker <= 0xEF) && marker != 0xFE;
        };
    }

    private int endOfScan(int at) {
        while (at + 1 < end) {
            if (u8(at) == 0xFF) {
                int b = u8(at + 1);
                if (b != 0x00 && b != 0xFF && !(b >= 0xD0 && b <= 0xD7)) return at;
            }
            at++;
        }
        return end;
    }

    private void png() throws IOException {
        keep(0, 8);
        int at = 8;
        int exifSlot = -1;
        boolean data = false;
        while (true) {
            if (end - at < 12) throw damaged();
            long next = at + 12L + u32(at);
            if (next > end) throw damaged();
            String name = name(at + 4);
            if (exifSlot < 0) {
                if (!name.equals("IHDR")) throw damaged();
                exifSlot = 2;
            }
            if (PNG_KEEP.contains(name)) keep(at, (int) next);
            else if (name.equals("eXIf")) readTiffOrientation(at + 8, (int) next - 4);
            // The format allows a reader to skip a chunk only when its name starts with a small letter.
            else if (Character.isUpperCase(name.charAt(0))) throw damaged();
            data |= name.equals("IDAT");
            at = (int) next;
            if (name.equals("IEND")) break;
        }
        if (!data) throw damaged();
        if (orientation != 1) {
            byte[] tiff = orientationTiff();
            ByteBuffer chunk = ByteBuffer.allocate(12 + tiff.length);
            chunk.putInt(tiff.length).put("eXIf".getBytes(StandardCharsets.ISO_8859_1)).put(tiff);
            CRC32 crc = new CRC32();
            crc.update(chunk.array(), 4, 4 + tiff.length);
            chunk.putInt((int) crc.getValue());
            parts.add(exifSlot, chunk.array());
        }
    }

    private void webp() throws IOException {
        long stated = 8 + u32le(4);
        if (stated > end) throw damaged();
        int stop = (int) stated;
        int at = 12;
        boolean picture = false;
        byte[] extended = null;
        while (stop - at >= 8) {
            long size = u32le(at + 4);
            if (at + 8 + size > stop) throw damaged();
            int next = (int) Math.min(at + 8 + size + (size & 1), stop);
            String name = name(at);
            if (name.equals("VP8X")) {
                if (size < 10 || extended != null) throw damaged();
                extended = new byte[next - at];
                for (int i = 0; i < extended.length; i++) extended[i] = in.get(at + i);
                parts.add(extended);
            } else if (WEBP_KEEP.contains(name)) {
                keep(at, next);
                picture |= name.equals("VP8 ") || name.equals("VP8L") || name.equals("ANMF");
            } else if (name.equals("EXIF")) {
                int from = at + 8;
                int to = (int) (from + size);
                // Some writers put the JPEG prefix in front.
                readTiffOrientation(FileType.starts(in, from, EXIF) ? from + 6 : from, to);
            }
            at = next;
        }
        if (!picture) throw damaged();
        // A last chunk of odd length may lack its fill byte.
        if (length() % 2 == 1) parts.add(new byte[1]);
        if (extended == null) orientation = 1;
        else {
            extended[8] &= ~(0x08 | 0x04);
            if (orientation != 1) {
                extended[8] |= 0x08;
                byte[] tiff = orientationTiff();
                ByteBuffer chunk = ByteBuffer.allocate(8 + tiff.length).order(ByteOrder.LITTLE_ENDIAN);
                parts.add(chunk.put("EXIF".getBytes(StandardCharsets.ISO_8859_1)).putInt(tiff.length).put(tiff).array());
            }
        }
        int size = 4 + length();
        ByteBuffer head = ByteBuffer.allocate(12).order(ByteOrder.LITTLE_ENDIAN);
        head.put("RIFF".getBytes(StandardCharsets.ISO_8859_1)).putInt(size).put("WEBP".getBytes(StandardCharsets.ISO_8859_1));
        parts.add(0, head.array());
    }

    private int length() {
        int sum = 0;
        for (Object part : parts) sum += part instanceof byte[] b ? b.length : ((int[]) part)[1] - ((int[]) part)[0];
        return sum;
    }

    private void readOrientation(int from, int to) {
        if (FileType.starts(in, from, EXIF)) readTiffOrientation(from + 6, to);
    }

    /** Reads tag 0x0112 of the first directory. Anything unreadable counts as upright. */
    private void readTiffOrientation(int from, int to) {
        if (orientation != 1 || to - from < 14) return;
        boolean little = FileType.starts(in, from, "II*\0");
        if (!little && !FileType.starts(in, from, "MM\0*")) return;
        long directory = from + (little ? u32le(from + 4) : u32(from + 4));
        if (directory < from + 8 || directory + 2 > to) return;
        int at = (int) directory;
        int count = little ? u16le(at) : u16(at);
        at += 2;
        for (int i = 0; i < count && at + 12 <= to; i++, at += 12) {
            if ((little ? u16le(at) : u16(at)) != 0x0112) continue;
            int value = little ? u16le(at + 8) : u16(at + 8);
            if (value >= 1 && value <= 8) orientation = value;
            return;
        }
    }

    private byte[] orientationTiff() {
        return new byte[] {
            'M', 'M', 0, '*', 0, 0, 0, 8,
            0, 1,
            0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, (byte) orientation, 0, 0,
            0, 0, 0, 0
        };
    }

    private void keep(int from, int to) {
        parts.add(new int[] {from, to});
    }

    private String name(int at) {
        char[] c = new char[4];
        for (int i = 0; i < 4; i++) c[i] = (char) u8(at + i);
        return new String(c);
    }

    private static DeviceException damaged() {
        return new DeviceException("BAD_CONTENT");
    }

    private int u8(int at) {
        return at < end ? in.get(at) & 0xFF : 0;
    }

    private int u16(int at) {
        return u8(at) << 8 | u8(at + 1);
    }

    private int u16le(int at) {
        return u8(at) | u8(at + 1) << 8;
    }

    private long u32(int at) {
        return (long) u16(at) << 16 | u16(at + 2);
    }

    private long u32le(int at) {
        return u16le(at) | (long) u16le(at + 2) << 16;
    }
}
