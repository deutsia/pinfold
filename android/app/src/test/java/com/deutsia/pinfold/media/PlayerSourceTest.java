package com.deutsia.pinfold.media;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import javax.xml.parsers.DocumentBuilderFactory;

/** Unit tests run in the app module's folder. */
public class PlayerSourceTest {
    private static final Path CODE = Path.of("src/main/java/com/deutsia/pinfold/media");
    private static final Path LAYOUT = Path.of("src/main/res/layout/player.xml");
    private static final String ANDROID = "http://schemas.android.com/apk/res/android";

    private static String code() throws IOException {
        try (Stream<Path> files = Files.list(CODE)) {
            List<Path> java = files.filter(f -> f.toString().endsWith(".java")).collect(Collectors.toList());
            assertTrue(java.size() > 1);
            StringBuilder all = new StringBuilder();
            for (Path f : java) all.append(Files.readString(f));
            return all.toString();
        }
    }

    @Test
    public void theOnlyDataSourceIsTheOneOnTheRoutersClient() throws IOException {
        Set<String> used = new TreeSet<>();
        Matcher m = Pattern.compile("\\b\\w*DataSource\\b").matcher(code());
        while (m.find()) used.add(m.group());
        assertEquals(Set.of("DataSource", "HttpDataSource", "OkHttpDataSource"), used);
    }

    @Test
    public void nothingThatOpensItsOwnConnectionIsUsed() throws IOException {
        String code = code();
        for (String name : new String[] {
            "DefaultMediaSourceFactory", "OkHttpClient", "URLConnection", "MediaPlayer", "VideoView", "WebView",
            "HttpMediaDrmCallback", "DefaultDrmSessionManager", "ACTION_VIEW"
        }) {
            assertFalse(name, Pattern.compile("\\b" + name + "\\b").matcher(code).find());
        }
        // These builder forms make Media3 choose a source factory of its own.
        assertFalse(Pattern.compile("ExoPlayer\\.Builder\\(\\s*\\w+\\s*\\)").matcher(code).find());
    }

    @Test
    public void everyControlHasANameAndA48DpTarget() throws Exception {
        DocumentBuilderFactory f = DocumentBuilderFactory.newInstance();
        f.setNamespaceAware(true);
        NodeList all = f.newDocumentBuilder().parse(LAYOUT.toFile()).getElementsByTagName("*");
        int controls = 0;
        for (int i = 0; i < all.getLength(); i++) {
            Element e = (Element) all.item(i);
            if (!Set.of("ImageButton", "Button", "SeekBar").contains(e.getTagName())) continue;
            controls++;
            String id = e.getAttributeNS(ANDROID, "id");
            String name = e.getAttributeNS(ANDROID, e.getTagName().equals("Button") ? "text" : "contentDescription");
            assertTrue(id, name.startsWith("@string/player_"));
            assertTrue(id, dp(e, "layout_height") >= 48);
            if (e.getTagName().equals("ImageButton")) assertTrue(id, dp(e, "layout_width") >= 48);
        }
        assertEquals(7, controls);
    }

    private static int dp(Element e, String attribute) {
        String value = e.getAttributeNS(ANDROID, attribute);
        if (value.equals("wrap_content")) value = e.getAttributeNS(ANDROID, "minHeight");
        return value.endsWith("dp") ? Integer.parseInt(value.substring(0, value.length() - 2)) : 0;
    }
}
