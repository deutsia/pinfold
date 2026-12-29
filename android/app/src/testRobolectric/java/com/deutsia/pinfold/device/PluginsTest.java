package com.deutsia.pinfold.device;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.Manifest;
import android.app.Activity;
import android.app.Application;
import android.content.Intent;
import android.net.Uri;
import android.os.HandlerThread;
import android.os.Looper;

import com.deutsia.pinfold.MainActivity;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.MessageHandler;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginResult;

import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.SQLiteMode;
import org.robolectric.shadows.ShadowActivity;
import org.robolectric.util.ReflectionHelpers;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;

/** Calls as the page makes them, through Capacitor's bridge, with the answers as the page gets them. */
@RunWith(RobolectricTestRunner.class)
@SQLiteMode(SQLiteMode.Mode.NATIVE)
@Config(sdk = {28, 36}, application = Application.class, shadows = AppLockTest.NoServiceWorkers.class)
public class PluginsTest {
    @Rule
    public final TemporaryFolder tmp = new TemporaryFolder();

    private org.robolectric.android.controller.ActivityController<MainActivity> controller;
    private MainActivity activity;
    private java.util.function.Consumer<Boolean> unlock;
    private Bridge bridge;
    private int calls;

    /** One answer. Stays empty until the plugin replies. */
    private static final class Answer {
        volatile JSONObject data;
        volatile String code;
        volatile int count;
    }

    @Before
    public void start() {
        AppLockTest.newProcess();
        controller = Robolectric.buildActivity(MainActivity.class).setup();
        activity = controller.get();
        bridge = activity.getBridge();
    }

    private Answer send(String plugin, String method, String options) throws Exception {
        Answer answer = new Answer();
        MessageHandler handler = new MessageHandler(bridge, bridge.getWebView()) {
            @Override
            public void sendResponseMessage(PluginCall call, PluginResult success, PluginResult error) {
                try {
                    if (error != null) answer.code = new JSONObject(error.toString()).getString("code");
                    else answer.data = success == null ? new JSONObject() : new JSONObject(success.toString());
                } catch (org.json.JSONException e) {
                    throw new AssertionError(e);
                }
                answer.count++;
            }
        };
        JSObject data = new JSObject(options.replace('\'', '"'));
        bridge.callPluginMethod(plugin, method, new PluginCall(handler, plugin, "call" + calls++, method, data));
        idle();
        return answer;
    }

    private void idle() {
        HandlerThread thread = ReflectionHelpers.getField(bridge, "handlerThread");
        shadowOf(thread.getLooper()).idle();
        shadowOf(Looper.getMainLooper()).idle();
    }

    private Answer wait(Answer answer) throws Exception {
        for (int i = 0; i < 1000 && answer.count == 0; i++) {
            Thread.sleep(5);
            idle();
        }
        assertEquals("exactly one answer", 1, answer.count);
        return answer;
    }

    private Answer ask(String plugin, String method, String options) throws Exception {
        return wait(send(plugin, method, options));
    }

    @Test
    public void storeAnswersAsTheContractSays() throws Exception {
        Answer written = ask("Store", "write", "{'ops':[{'ns':'pin','k':'1','v':'{}'},{'ns':'pin','k':'2','v':'[]'}]}");
        assertNull(written.code);
        assertEquals("{\"rows\":[{\"k\":\"2\",\"v\":\"[]\"}]}", ask("Store", "read", "{'ns':'pin','after':'1'}").data.toString());
        assertTrue(ask("Store", "size", "{}").data.getLong("bytes") > 0);
        assertEquals("STORAGE_ERROR", ask("Store", "write", "{'ops':[{'ns':'pin','k':'1','v':null},{'ns':'pin','k':'2'}]}").code);
        assertEquals("STORAGE_ERROR", ask("Store", "write", "{}").code);
        assertEquals("STORAGE_ERROR", ask("Store", "read", "{'ns':'nope'}").code);
        assertEquals(2, ask("Store", "read", "{'ns':'pin'}").data.getJSONArray("rows").length());
        assertNull(ask("Store", "clear", "{'ns':['pin']}").code);
        assertEquals(0, ask("Store", "read", "{'ns':'pin'}").data.getJSONArray("rows").length());
        assertTrue(new File(activity.getNoBackupFilesDir(), "pinfold.db").exists());
    }

    @Test
    public void tellsThePageItsLanguage() throws Exception {
        RuntimeEnvironment.setQualifiers("+tlh-rDE");
        activity.onConfigurationChanged(RuntimeEnvironment.getApplication().getResources().getConfiguration());
        JSONObject said = ask("Device", "language", "{}").data;
        assertEquals("a language without texts is shown in English", "en", said.getString("language"));
        assertTrue(said.getJSONArray("locales").length() > 0);
    }

    @Test
    public void aLargeChangeIsWrittenWithItsLastPart() throws Exception {
        String op = "{'ops':[{'ns':'pin','k':'%s','v':'{}'}],'part':%d,'parts':3}";
        assertNull(ask("Store", "write", String.format(op, "1", 0)).code);
        assertNull(ask("Store", "write", String.format(op, "2", 1)).code);
        assertNull("others can write meanwhile", ask("Store", "write", "{'ops':[{'ns':'hidden','k':'1','v':'{}'}]}").code);
        assertEquals(0, ask("Store", "read", "{'ns':'pin'}").data.getJSONArray("rows").length());
        assertNull(ask("Store", "write", String.format(op, "3", 2)).code);
        assertEquals(3, ask("Store", "read", "{'ns':'pin'}").data.getJSONArray("rows").length());

        // The page ended in the middle of one. Nothing of it gets into the next.
        ask("Store", "write", String.format(op, "4", 0));
        ask("Store", "write", String.format(op, "5", 0));
        assertEquals("STORAGE_ERROR", ask("Store", "write", String.format(op, "6", 2)).code);
        ask("Store", "write", String.format(op, "5", 0));
        ask("Store", "write", String.format(op, "6", 1));
        ask("Store", "write", String.format(op, "7", 2));
        assertEquals("[1, 2, 3, 5, 6, 7]", keys().toString());
    }

    private List<String> keys() throws Exception {
        List<String> keys = new ArrayList<>();
        org.json.JSONArray rows = ask("Store", "read", "{'ns':'pin'}").data.getJSONArray("rows");
        for (int i = 0; i < rows.length(); i++) keys.add(rows.getJSONObject(i).getString("k"));
        return keys;
    }

    /** Hands over a text as the page does and returns the name for it. */
    private String text(String... parts) throws Exception {
        String file = null;
        for (String part : parts) {
            file = ask("Device", "addPart", "{'text':'" + part + "'" + (file == null ? "" : ",'file':'" + file + "'") + "}").data.getString("file");
        }
        return file;
    }

    private Answer export(String name, String... parts) throws Exception {
        return send("Device", "exportFile", "{'name':'" + name + "','mime':'application/json','file':'" + text(parts) + "'}");
    }

    private int parts() {
        String[] left = new File(activity.getCacheDir(), Parts.DIR).list();
        return left == null ? 0 : left.length;
    }

    @Test
    public void theShareMenuWaitsUntilTheAppIsOnTheScreen() throws Exception {
        controller.pause().stop();
        Answer older = send("Device", "shareText", "{'text':'older'}");
        Answer link = send("Device", "shareText", "{'text':'link'}");
        assertEquals("only the newest waits", "CANCELLED", wait(older).code);
        for (int i = 0; i < 20; i++) {
            Thread.sleep(10);
            idle();
        }
        assertNull("Android would drop it", shadowOf(activity).getNextStartedActivity());
        assertEquals(0, link.count);

        controller.restart().resume();
        assertNull(wait(link).code);
        Intent sent = shadowOf(activity).getNextStartedActivity().getParcelableExtra(Intent.EXTRA_INTENT);
        assertEquals("link", sent.getStringExtra(Intent.EXTRA_TEXT));
        assertNull(shadowOf(activity).getNextStartedActivity());
    }

    @Test
    public void theShareMenuDoesNotOpenOverTheLock() throws Exception {
        AppLock lock = AppLock.get(activity);
        lock.prompt = (a, done) -> {
            unlock = done;
            return () -> {};
        };
        shadowOf(RuntimeEnvironment.getApplication().getSystemService(android.app.KeyguardManager.class)).setIsDeviceSecure(true);
        lock.setEnabled(activity, true, on -> {});
        unlock.accept(true);
        controller.pause().stop();
        Answer link = send("Device", "shareText", "{'text':'link'}");
        controller.restart().resume();
        idle();
        assertTrue(lock.isLocked());
        assertNull(shadowOf(activity).getNextStartedActivity());
        unlock.accept(true);
        assertNull(wait(link).code);
        assertNotNull(shadowOf(activity).getNextStartedActivity());
    }

    @Test
    public void cancellingAFileDialogIsNoError() throws Exception {
        Answer imported = send("Device", "importFile", "{'maxBytes':100}");
        answerDialog(Activity.RESULT_CANCELED, null);
        assertTrue(wait(imported).data.has("file"));
        assertTrue(imported.data.isNull("file"));

        Answer exported = export("a.json", "{}");
        assertEquals("CANCELLED", ask("Device", "importFile", "{'maxBytes':100}").code);
        Answer second = export("b.json", "{}");
        answerDialog(Activity.RESULT_CANCELED, null);
        assertEquals("CANCELLED", wait(second).code);
        assertFalse(wait(exported).data.getBoolean("saved"));
        assertEquals("nothing stays behind", 0, parts());
    }

    @Test
    public void exportAndImportUseThePickedFile() throws Exception {
        GalleryTest.Media.ROWS.clear();
        GalleryTest.Media.target = tmp.newFile();
        Robolectric.buildContentProvider(GalleryTest.Media.class).create("media");
        android.content.ContentValues row = new android.content.ContentValues();
        row.put("is_pending", 1);
        Uri uri = activity.getContentResolver().insert(Uri.parse("content://media/x"), row);

        Answer exported = export("My pins.json", "[1,", "2]");
        Intent dialog = answerDialog(Activity.RESULT_OK, uri);
        assertEquals("My pins.json", dialog.getStringExtra(Intent.EXTRA_TITLE));
        assertTrue(wait(exported).data.getBoolean("saved"));
        assertEquals("[1,2]", Files.readString(GalleryTest.Media.target.toPath(), StandardCharsets.UTF_8));

        Answer imported = send("Device", "importFile", "{'maxBytes':5}");
        answerDialog(Activity.RESULT_OK, uri);
        String part = "{'file':'" + wait(imported).data.getString("file") + "'}";
        assertEquals("[1,2]", ask("Device", "readPart", part).data.getString("text"));
        assertEquals("the end", "", ask("Device", "readPart", part).data.getString("text"));
        assertEquals("GONE", ask("Device", "readPart", part).code);

        Answer tooLarge = send("Device", "importFile", "{'maxBytes':4}");
        answerDialog(Activity.RESULT_OK, uri);
        assertEquals("TOO_LARGE", ask("Device", "readPart", "{'file':'" + wait(tooLarge).data.getString("file") + "'}").code);

        GalleryTest.Media.target = new File("/dev/full");
        Answer full = export("a", "[1,2]");
        answerDialog(Activity.RESULT_OK, uri);
        assertEquals("STORAGE_FULL", wait(full).code);
        assertEquals("nothing stays behind", 0, parts());
    }

    /** Tells what was deleted, and can refuse to open a file for writing. */
    public static final class PickedFile extends android.content.ContentProvider {
        static File target;
        static boolean refusesWriting;
        static volatile int deleted;

        @Override
        public boolean onCreate() {
            return true;
        }

        @Override
        public android.os.ParcelFileDescriptor openFile(Uri uri, String mode) throws java.io.FileNotFoundException {
            if (refusesWriting && !mode.equals("r")) throw new java.io.FileNotFoundException("not reachable");
            return android.os.ParcelFileDescriptor.open(target, android.os.ParcelFileDescriptor.parseMode(mode));
        }

        @Override
        public android.os.Bundle call(String method, String arg, android.os.Bundle extras) {
            if (method.equals("android:deleteDocument")) deleted++;
            return new android.os.Bundle();
        }

        @Override
        public android.database.Cursor query(Uri uri, String[] columns, String selection, String[] args, String order) {
            return null;
        }

        @Override
        public String getType(Uri uri) {
            return "application/json";
        }

        @Override
        public Uri insert(Uri uri, android.content.ContentValues values) {
            return null;
        }

        @Override
        public int delete(Uri uri, String selection, String[] args) {
            return 0;
        }

        @Override
        public int update(Uri uri, android.content.ContentValues values, String selection, String[] args) {
            return 0;
        }
    }

    @Test
    public void anOlderBackupIsNeverDeleted() throws Exception {
        PickedFile.target = tmp.newFile();
        PickedFile.refusesWriting = true;
        PickedFile.deleted = 0;
        Robolectric.buildContentProvider(PickedFile.class).create("documents");
        Uri uri = Uri.parse("content://documents/document/1");

        Files.writeString(PickedFile.target.toPath(), "old");
        Answer failed = export("a", "[1,2]");
        answerDialog(Activity.RESULT_OK, uri);
        assertEquals("IO", wait(failed).code);
        assertEquals("could not be opened", 0, PickedFile.deleted);
        assertEquals("old", Files.readString(PickedFile.target.toPath()));

        // Android ended the app behind the dialog, so nobody waits for the answer any more.
        endedBehindTheDialog(uri);
        assertEquals("picked to be replaced", 0, PickedFile.deleted);
        assertEquals("old", Files.readString(PickedFile.target.toPath()));

        Files.writeString(PickedFile.target.toPath(), "");
        endedBehindTheDialog(uri);
        assertEquals("an empty file is not left behind", 1, PickedFile.deleted);
        Answer newFile = export("a", "[1,2]");
        answerDialog(Activity.RESULT_OK, uri);
        assertEquals("IO", wait(newFile).code);
        assertEquals(2, PickedFile.deleted);
    }

    private void endedBehindTheDialog(Uri uri) throws Exception {
        var plugin = (DevicePlugin) bridge.getPlugin("Device").getInstance();
        ReflectionHelpers.callInstanceMethod(DevicePlugin.class, plugin, "exportPicked",
            ReflectionHelpers.ClassParameter.from(PluginCall.class, null),
            ReflectionHelpers.ClassParameter.from(androidx.activity.result.ActivityResult.class,
                new androidx.activity.result.ActivityResult(Activity.RESULT_OK, new Intent().setData(uri))));
        java.util.concurrent.ExecutorService files = ReflectionHelpers.getStaticField(DevicePlugin.class, "FILES");
        // Two threads work there. Both have to get here, so the one that deletes is done.
        var both = new java.util.concurrent.CyclicBarrier(3);
        for (int i = 0; i < 2; i++) files.execute(() -> {
            try {
                both.await(10, java.util.concurrent.TimeUnit.SECONDS);
            } catch (Exception e) {
                // The test fails below.
            }
        });
        both.await(10, java.util.concurrent.TimeUnit.SECONDS);
    }

    @Test
    public void aDownloadOpensInTheAppOfThePhone() throws Exception {
        GalleryTest.Media.ROWS.clear();
        GalleryTest.Media.target = tmp.newFile();
        Robolectric.buildContentProvider(GalleryTest.Media.class).create("media");
        android.content.ContentValues row = new android.content.ContentValues();
        row.put("mime_type", "video/mp4");
        Uri uri = activity.getContentResolver().insert(Uri.parse("content://media/external_primary/video/media"), row);

        assertNull(ask("Device", "openMedia", "{'uri':'" + uri + "'}").code);
        Intent view = shadowOf(activity).getNextStartedActivity();
        assertEquals(uri, view.getData());
        assertEquals("video/mp4", view.getType());

        shadowOf(RuntimeEnvironment.getApplication()).checkActivities(true);
        assertEquals("NO_APP", ask("Device", "openMedia", "{'uri':'" + uri + "'}").code);
        GalleryTest.Media.ROWS.clear();
        assertEquals("GONE", ask("Device", "openMedia", "{'uri':'" + uri + "'}").code);
        assertEquals("NOT_ALLOWED", ask("Device", "openMedia", "{'uri':'file:///data/x'}").code);
        assertEquals("BAD_CONTENT", ask("Device", "openMedia", "{}").code);
    }

    private Intent answerDialog(int result, Uri uri) {
        ShadowActivity.IntentForResult dialog = shadowOf(activity).getNextStartedActivityForResult();
        assertNotNull(dialog);
        shadowOf(activity).receiveResult(dialog.intent, result, uri == null ? null : new Intent().setData(uri));
        return dialog.intent;
    }

    @Test
    public void sharingOffersACopyInOurOwnCache() throws Exception {
        assertNull(ask("Device", "shareFile", "{'name':'../Trip.pinfold.json','mime':'application/json','file':'" + text("{", "}") + "'}").code);
        assertEquals(0, parts());
        Intent chooser = shadowOf(activity).getNextStartedActivity();
        assertEquals(Intent.ACTION_CHOOSER, chooser.getAction());
        Intent sent = chooser.getParcelableExtra(Intent.EXTRA_INTENT);
        Uri uri = sent.getParcelableExtra(Intent.EXTRA_STREAM);
        assertEquals(activity.getPackageName() + ".fileprovider", uri.getAuthority());
        assertEquals("_Trip.pinfold.json", uri.getLastPathSegment());
        assertEquals(uri, sent.getClipData().getItemAt(0).getUri());
        assertTrue((sent.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0);

        assertNull(ask("Device", "shareText", "{'text':'hello'}").code);
        assertNotNull(shadowOf(activity).getNextStartedActivity());
        assertEquals("BAD_CONTENT", ask("Device", "shareText", "{}").code);
    }

    @Test
    public void onlyWebAddressesAreOpened() throws Exception {
        for (String url : List.of("javascript:alert(1)", "file:///data/x", "intent://x#Intent;end", "pinfold://import/x", "https:///x", "")) {
            assertEquals(url, "NOT_ALLOWED", ask("Device", "openExternal", "{'url':'" + url + "'}").code);
        }
        assertNull(shadowOf(activity).getNextStartedActivity());
        assertTrue(ask("Device", "openExternal", "{'url':'HTTPS://example.org/a'}").data.getBoolean("opened"));
        Intent other = shadowOf(activity).getNextStartedActivity();
        assertEquals("https://example.org/a", other.getDataString());
        assertNull(other.getSelector());
        // Our own website must not come back to us.
        assertTrue(ask("Device", "openExternal", "{'url':'https://pinfold.deutsia.com/'}").data.getBoolean("opened"));
        Intent site = shadowOf(activity).getNextStartedActivity();
        assertEquals("https://pinfold.deutsia.com/", site.getDataString());
        assertEquals("https:", site.getSelector().getDataString());
        shadowOf(RuntimeEnvironment.getApplication()).checkActivities(true);
        assertFalse(ask("Device", "openExternal", "{'url':'https://example.org'}").data.getBoolean("opened"));
    }

    @Test
    public void failuresOfTheRouterReachThePage() throws Exception {
        shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        for (String method : List.of("saveMedia", "copyImage", "shareImage")) {
            assertEquals(method, "BLOCKED",
                ask("Device", method, "{'type':'image','urls':['https://i.pinimg.com/736x/a.jpg']}").code);
            assertEquals(method, "NOT_ALLOWED", ask("Device", method, "{'type':'image','urls':[]}").code);
        }
    }

    @Test
    @Config(sdk = 28)
    public void onePermissionQuestionAnswersEveryWaitingDownload() throws Exception {
        String options = "{'type':'image','urls':['https://i.pinimg.com/736x/a.jpg']}";
        List<Answer> batch = new ArrayList<>();
        for (int i = 0; i < 3; i++) batch.add(send("Device", "saveMedia", options));
        answerPermission(-1);
        for (Answer a : batch) assertEquals("PERMISSION_DENIED", wait(a).code);

        batch.clear();
        for (int i = 0; i < 3; i++) batch.add(send("Device", "saveMedia", options));
        shadowOf(RuntimeEnvironment.getApplication()).grantPermissions(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        answerPermission(0);
        for (Answer a : batch) assertEquals("the download starts and meets the closed router", "BLOCKED", wait(a).code);
    }

    private void answerPermission(int answer) {
        ShadowActivity.PermissionsRequest question = shadowOf(activity).getLastRequestedPermission();
        assertEquals(Manifest.permission.WRITE_EXTERNAL_STORAGE, question.requestedPermissions[0]);
        // Android clears this before it hands over the answer. While it is set, every further question is refused.
        ReflectionHelpers.setField(Activity.class, activity, "mHasCurrentPermissionsRequest", false);
        activity.onRequestPermissionsResult(question.requestCode, question.requestedPermissions, new int[] {answer});
    }

    private int windowColor() {
        shadowOf(Looper.getMainLooper()).idle();
        return ((android.graphics.drawable.ColorDrawable) activity.getWindow().getDecorView().getBackground()).getColor();
    }

    @Test
    public void theWindowBehindTheBarsHasTheColourOfThePage() throws Exception {
        assertNull(ask("Device", "setGround", "{'color':'#171211'}").code);
        assertEquals(0xFF171211, windowColor());
        assertNull(ask("Device", "setGround", "{'black':true}").code);
        assertEquals(0xFF000000, windowColor());
        // Capacitor paints the colour of the phone's theme when the phone is turned.
        activity.onConfigurationChanged(new android.content.res.Configuration(activity.getResources().getConfiguration()));
        assertEquals(0xFF000000, windowColor());
        ask("Device", "setGround", "{'black':false}");
        activity.onConfigurationChanged(new android.content.res.Configuration(activity.getResources().getConfiguration()));
        assertEquals("the chosen colour is back", 0xFF171211, windowColor());
        assertEquals("and kept for the next start", 0xFF171211, Ground.kept(activity));
        assertEquals("NOT_SUPPORTED", ask("Device", "setGround", "{'color':'red'}").code);
        assertNull(ask("Device", "setGround", "{'color':null}").code);
        assertEquals("follows the phone", activity.getColor(com.deutsia.pinfold.R.color.ground), windowColor());
    }

    @Test
    public void copiesText() throws Exception {
        assertNull(ask("Device", "copyText", "{'text':'https://www.pinterest.com/pin/1/'}").code);
        var clips = RuntimeEnvironment.getApplication().getSystemService(android.content.ClipboardManager.class);
        assertEquals("https://www.pinterest.com/pin/1/", clips.getPrimaryClip().getItemAt(0).getText().toString());
        assertEquals("NOT_SUPPORTED", ask("Device", "copyText", "{'text':''}").code);
    }

    @Test
    public void lockAndPrivacyAnswer() throws Exception {
        assertFalse(ask("Device", "setAppLock", "{'enabled':false}").data.getBoolean("enabled"));
        Answer on = send("Device", "setAppLock", "{'enabled':true}");
        assertEquals("waits for the screen lock", 0, on.count);
        shadowOf(RuntimeEnvironment.getApplication().getSystemService(android.app.KeyguardManager.class)).setIsDeviceSecure(false);
        assertEquals("NOT_SUPPORTED", ask("Device", "setAppLock", "{'enabled':true}").code);
        boolean needs = ask("Device", "setWindowPrivacy", "{'hideInRecents':true,'blockScreenshots':false}")
            .data.getBoolean("hideNeedsScreenshotBlock");
        assertEquals(android.os.Build.VERSION.SDK_INT < 33, needs);
        JSONObject info = ask("Device", "info", "{}").data;
        assertEquals("140.0.1.2", info.getString("webView"));
        assertEquals(android.os.Build.VERSION.SDK_INT, info.getInt("sdk"));
        assertEquals(1.0, info.getDouble("fontScale"), 0);
        assertFalse(info.getString("version").isEmpty());
    }

    @Test
    public void theTextSizeOfThePhoneIsTheBaseSizeOfThePage() {
        RuntimeEnvironment.setFontScale(2);
        android.webkit.WebSettings web = Robolectric.buildActivity(MainActivity.class).setup().get().getBridge().getWebView().getSettings();
        assertEquals(32, web.getDefaultFontSize());
        assertEquals(100, web.getTextZoom());
    }

    @Test
    public void aNewTextSizeKeepsTheScreen() throws Exception {
        android.content.res.Configuration larger = new android.content.res.Configuration(activity.getResources().getConfiguration());
        larger.fontScale = 1.5f;
        activity.onConfigurationChanged(larger);
        assertEquals(24, activity.getBridge().getWebView().getSettings().getDefaultFontSize());
        int handled = activity.getPackageManager().getActivityInfo(activity.getComponentName(), 0).configChanges;
        assertTrue((handled & android.content.pm.ActivityInfo.CONFIG_FONT_SCALE) != 0);
    }
}
