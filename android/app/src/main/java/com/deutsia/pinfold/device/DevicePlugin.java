package com.deutsia.pinfold.device;

import android.Manifest;
import android.app.Activity;
import android.app.ActivityManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.LocaleList;
import android.provider.Settings;
import android.webkit.WebView;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import com.deutsia.pinfold.R;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "Device",
    permissions = @Permission(alias = DevicePlugin.STORAGE, strings = Manifest.permission.WRITE_EXTERNAL_STORAGE)
)
public class DevicePlugin extends Plugin {
    static final String STORAGE = "storage";
    /** Larger texts do not fit through Android's binder. Files have no such limit. */
    private static final int MAX_SHARED_TEXT = 100_000;
    private static final String RESTORED = "pinfold.device";

    /** Apart from each other: three slow downloads must not hold up a backup, or a picture that is being shared. */
    private static final ExecutorService DOWNLOADS = workers(3);
    private static final ExecutorService PICTURES = workers(2);
    private static final ExecutorService FILES = workers(2);

    private static ExecutorService workers(int count) {
        return Executors.newFixedThreadPool(count, r -> new Thread(r, "device"));
    }

    /** `file` is a copy for the other app, or null. */
    private record Menu(PluginCall call, Intent send, Uri file) {}

    private interface Work {
        JSObject run() throws Exception;
    }

    /** Main thread only. Android answers a second permission request at once with "no" while the first is open. */
    private final List<PluginCall> waitingForStorage = new ArrayList<>();
    /** Main thread only. */
    private boolean pickerOpen;
    private boolean skipFirstIntent;
    private Ground ground;
    /** Main thread only. What the page knows about the language. */
    private String told;
    /** The file that is being read for the page. */
    private Parts.Source reading;
    /** Main thread only. A share menu that opens once the app is on the screen again. */
    private Menu menu;
    private boolean onScreen;

    @Override
    public void load() {
        Context app = getContext().getApplicationContext();
        TempFiles.cleanOnce(app);
        AppLock.get(getActivity()).onUnlock(this::openMenu);
        ground = new Ground(getActivity());
        ground.paintLater();
        // A recreated activity gets its first intent again. That link was already handed over.
        var saved = getActivity().getSavedStateRegistry();
        skipFirstIntent = saved.consumeRestoredStateForKey(RESTORED) != null;
        saved.registerSavedStateProvider(RESTORED, () -> {
            Bundle mark = new Bundle();
            mark.putBoolean(RESTORED, true);
            return mark;
        });
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration config) {
        ground.paintLater();
        JSObject now = language(getActivity());
        if (now.toString().equals(told)) return;
        told = now.toString();
        notifyListeners("language", now);
        AppLock.get(getActivity()).onLanguageChanged();
    }

    /** The language Pinfold speaks, and the languages set for the app or the phone. */
    static JSObject language(Context context) {
        LocaleList list = context.getResources().getConfiguration().getLocales();
        JSONArray locales = new JSONArray();
        for (int i = 0; i < list.size(); i++) locales.put(list.get(i).toLanguageTag());
        return new JSObject().put("language", Speech.of(context).getString(R.string.language)).put("locales", locales);
    }

    @PluginMethod
    public void language(PluginCall call) {
        onMain(call, () -> {
            JSObject now = language(getActivity());
            told = now.toString();
            call.resolve(now);
        });
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        boolean skip = skipFirstIntent;
        skipFirstIntent = false;
        if (skip) return;
        IncomingLinks.Incoming incoming = IncomingLinks.read(intent);
        if (incoming == null) return;
        JSObject event = new JSObject().put("kind", incoming.kind()).put("value", incoming.value());
        // addListener runs on this thread too. From another one, an event could fall between its two steps and be lost.
        bridge.execute(() -> notifyListeners("incoming", event, true));
    }

    /** The default keeps the options of an open file dialog, but the text that belongs to them does not outlive the app. */
    @Override
    protected Bundle saveInstanceState() {
        return null;
    }

    @PluginMethod
    public void saveMedia(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 29) {
            save(call);
            return;
        }
        onMain(call, () -> {
            if (getPermissionState(STORAGE) == PermissionState.GRANTED) {
                save(call);
                return;
            }
            waitingForStorage.add(call);
            if (waitingForStorage.size() == 1) requestPermissionForAlias(STORAGE, call, "storageAnswered");
        });
    }

    @PermissionCallback
    private void storageAnswered(PluginCall ignored) {
        boolean granted = getPermissionState(STORAGE) == PermissionState.GRANTED;
        for (PluginCall call : List.copyOf(waitingForStorage)) {
            if (granted) save(call);
            else call.reject("PERMISSION_DENIED", "PERMISSION_DENIED");
        }
        waitingForStorage.clear();
    }

    private void save(PluginCall call) {
        Context app = getContext().getApplicationContext();
        Downloads.Source source = Downloads.router(app);
        work(DOWNLOADS, call, () -> {
            String type = required(call, "type");
            if (!type.equals("image") && !type.equals("video")) throw new DeviceException("NOT_SUPPORTED");
            return Downloads.first(source, urls(call), type.equals("video"), media -> {
                Gallery.Saved saved = Gallery.save(app, media);
                return new JSObject()
                    .put("name", saved.name())
                    .put("bytes", saved.bytes())
                    .put("usedIndex", media.index())
                    .put("folder", saved.folder())
                    .put("uri", saved.uri() == null ? null : saved.uri().toString());
            });
        });
    }

    @PluginMethod
    public void openMedia(PluginCall call) {
        work(FILES, call, () -> {
            Intent view = Gallery.view(getContext().getContentResolver(), Uri.parse(required(call, "uri")));
            onMain(call, () -> {
                getActivity().startActivity(view);
                call.resolve();
            });
            return null;
        });
    }

    @PluginMethod
    public void copyText(PluginCall call) {
        onMain(call, () -> {
            String text = call.getString("text", "");
            if (text.isEmpty() || text.length() > MAX_SHARED_TEXT) {
                call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
                return;
            }
            getContext().getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("", text));
            call.resolve();
        });
    }

    @PluginMethod
    public void copyImage(PluginCall call) {
        Downloads.Source source = Downloads.router(getContext());
        work(PICTURES, call, () -> {
            Uri uri = fetchImage(source, call, TempFiles.CLIPBOARD);
            ClipData clip = ClipData.newUri(getContext().getContentResolver(), "", uri);
            onMain(call, () -> {
                TempFiles.deleteLater(getContext(), TempFiles.CLIPBOARD, uri);
                getContext().getSystemService(ClipboardManager.class).setPrimaryClip(clip);
                call.resolve();
            });
            return null;
        });
    }

    @PluginMethod
    public void shareImage(PluginCall call) {
        Downloads.Source source = Downloads.router(getContext());
        work(PICTURES, call, () -> {
            Uri uri = fetchImage(source, call, TempFiles.SHARE);
            shareStream(call, uri, getContext().getContentResolver().getType(uri), call.getString("text"));
            return null;
        });
    }

    @PluginMethod
    public void addPart(PluginCall call) {
        work(FILES, call, () -> new JSObject()
            .put("file", Parts.add(getContext().getCacheDir(), call.getString("file"), required(call, "text"))));
    }

    /** What addPart() has collected for this call. */
    private File text(PluginCall call) throws DeviceException {
        return Parts.get(getContext().getCacheDir(), call.getString("file"));
    }

    private void discardText(PluginCall call) {
        Parts.discard(getContext().getCacheDir(), call.getString("file"));
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        work(FILES, call, () -> {
            try {
                File text = text(call);
                Uri uri = TempFiles.create(getContext(), TempFiles.SHARE, Names.clean(call.getString("name")),
                    out -> Files.copy(text.toPath(), out));
                shareStream(call, uri, required(call, "mime"), null);
            } finally {
                discardText(call);
            }
            return null;
        });
    }

    @PluginMethod
    public void shareText(PluginCall call) {
        work(FILES, call, () -> {
            String text = required(call, "text");
            if (text.length() > MAX_SHARED_TEXT) throw new DeviceException("TOO_LARGE");
            share(call, new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null);
            return null;
        });
    }

    private Uri fetchImage(Downloads.Source source, PluginCall call, String kind) throws IOException {
        return Downloads.first(source, urls(call), false, media ->
            TempFiles.create(getContext(), kind, Names.forMedia(media.type(), LocalDateTime.now()), media::writeTo));
    }

    /** Apps that take only a file leave the text out. */
    private void shareStream(PluginCall call, Uri uri, String mime, String text) {
        Intent send = new Intent(Intent.ACTION_SEND)
            .setType(mime)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (text != null && text.length() <= MAX_SHARED_TEXT) send.putExtra(Intent.EXTRA_TEXT, text);
        // The permission to read goes to the chosen app through the clip.
        send.setClipData(ClipData.newRawUri("", uri));
        share(call, send, uri);
    }

    /**
     * Android opens nothing for an app that is in the background, and does not say so. Then the menu waits until the user
     * is back, and has unlocked the app.
     */
    private void share(PluginCall call, Intent send, Uri file) {
        onMain(call, () -> {
            Menu older = menu;
            menu = new Menu(call, send, file);
            if (older != null) {
                expire(older);
                older.call.reject("CANCELLED", "CANCELLED");
            }
            openMenu();
        });
    }

    @Override
    protected void handleOnStart() {
        onScreen = true;
        openMenu();
    }

    @Override
    protected void handleOnStop() {
        onScreen = false;
    }

    private void openMenu() {
        if (menu == null || !onScreen || AppLock.get(getActivity()).isLocked()) return;
        Menu now = menu;
        menu = null;
        expire(now);
        onMain(now.call, () -> {
            Intent chooser = Intent.createChooser(now.send, Speech.of(getActivity()).getString(R.string.share_with));
            chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[] {getActivity().getComponentName()});
            getActivity().startActivity(chooser);
            now.call.resolve();
        });
    }

    private void expire(Menu m) {
        if (m.file != null) TempFiles.deleteLater(getContext(), TempFiles.SHARE, m.file);
    }

    @PluginMethod
    public void exportFile(PluginCall call) {
        pick(call, "exportPicked", () -> {
            text(call);
            return new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(required(call, "mime"))
                .putExtra(Intent.EXTRA_TITLE, Names.clean(call.getString("name")));
        });
    }

    @ActivityCallback
    private void exportPicked(PluginCall call, ActivityResult result) {
        pickerOpen = false;
        Uri uri = picked(result);
        if (call == null) {
            // The app was ended while the dialog was open, and the text went with it. Do not leave an empty file, but an older
            // backup that was picked to be replaced stays.
            Context app = getContext().getApplicationContext();
            if (uri == null) return;
            FILES.execute(() -> Documents.discardEmpty(app.getContentResolver(), uri));
            cutShort("export");
            return;
        }
        if (uri == null) {
            discardText(call);
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        work(FILES, call, () -> {
            try {
                Documents.write(getContext().getContentResolver(), uri, text(call));
            } finally {
                discardText(call);
            }
            return new JSObject().put("saved", true);
        });
    }

    @PluginMethod
    public void importFile(PluginCall call) {
        // Any type: file managers rarely know .json as application/json.
        pick(call, "importPicked", () ->
            new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"));
    }

    @ActivityCallback
    private void importPicked(PluginCall call, ActivityResult result) {
        pickerOpen = false;
        Uri uri = picked(result);
        if (call == null) {
            if (uri != null) cutShort("import");
            return;
        }
        if (uri == null) {
            // A plain null would drop the key.
            call.resolve(new JSObject().put("file", JSONObject.NULL));
            return;
        }
        work(FILES, call, () -> {
            long max = call.getData().opt("maxBytes") instanceof Number n ? n.longValue() : 0;
            return new JSObject().put("file", nowReading(Documents.read(getContext().getContentResolver(), uri, max)));
        });
    }

    private synchronized String nowReading(Parts.Source next) throws IOException {
        if (reading != null) reading.close();
        reading = next;
        return next == null ? null : next.name;
    }

    /** The file from importFile(), one part after another. An empty one is the end. */
    @PluginMethod
    public void readPart(PluginCall call) {
        work(FILES, call, () -> {
            synchronized (this) {
                if (reading == null || !reading.name.equals(call.getString("file"))) throw new DeviceException("GONE");
                String text = "";
                try {
                    text = reading.next();
                } finally {
                    if (text.isEmpty()) nowReading(null);
                }
                return new JSObject().put("text", text);
            }
        });
    }

    /** The user chose a file, but the page that asked for it is gone. The new page says so once it is there. */
    private void cutShort(String what) {
        bridge.execute(() -> notifyListeners("cutShort", new JSObject().put("what", what), true));
    }

    private interface IntentMaker {
        Intent make() throws DeviceException;
    }

    private void pick(PluginCall call, String callback, IntentMaker maker) {
        onMain(call, () -> {
            try {
                if (pickerOpen) throw new DeviceException("CANCELLED");
                Intent intent = maker.make();
                pickerOpen = true;
                startActivityForResult(call, intent, callback);
            } catch (ActivityNotFoundException e) {
                pickerOpen = false;
                discardText(call);
                call.reject("NO_APP", "NO_APP");
            } catch (DeviceException e) {
                discardText(call);
                call.reject(e.code, e.code);
            }
        });
    }

    private static Uri picked(ActivityResult result) {
        Intent data = result.getData();
        return result.getResultCode() == Activity.RESULT_OK && data != null ? data.getData() : null;
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        onMain(call, () -> {
            Uri uri = Uri.parse(call.getString("url", ""));
            String scheme = uri.getScheme();
            boolean web = "http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme);
            if (!web || uri.getHost() == null || uri.getHost().isEmpty()) {
                call.reject("NOT_ALLOWED", "NOT_ALLOWED");
                return;
            }
            boolean opened = true;
            try {
                Intent view = new Intent(Intent.ACTION_VIEW, uri.normalizeScheme())
                    .addCategory(Intent.CATEGORY_BROWSABLE)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                // Android would hand our own website straight back to us. Only a browser takes an address without a name.
                if (IncomingLinks.isOurs(uri)) {
                    view.setSelector(new Intent(Intent.ACTION_VIEW, Uri.fromParts("https", "", null)).addCategory(Intent.CATEGORY_BROWSABLE));
                }
                getActivity().startActivity(view);
            } catch (ActivityNotFoundException e) {
                opened = false;
            }
            call.resolve(new JSObject().put("opened", opened));
        });
    }

    /** The page of Android's settings where the user picks which links open here. */
    @PluginMethod
    public void openLinkSettings(PluginCall call) {
        onMain(call, () -> {
            String page = Build.VERSION.SDK_INT >= 31
                ? Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS : Settings.ACTION_APPLICATION_DETAILS_SETTINGS;
            getActivity().startActivity(new Intent(page, Uri.fromParts("package", getContext().getPackageName(), null)));
            call.resolve();
        });
    }

    @PluginMethod
    public void setGround(PluginCall call) {
        onMain(call, () -> {
            JSObject o = call.getData();
            if (o.opt("black") instanceof Boolean black) ground.black(black);
            else if (o.isNull("color")) ground.keep(null);
            else if (o.opt("color") instanceof String color && Ground.valid(color)) ground.keep(color);
            else {
                call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
                return;
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void setWindowPrivacy(PluginCall call) {
        onMain(call, () -> {
            if (!(call.getData().opt("hideInRecents") instanceof Boolean hide)
                || !(call.getData().opt("blockScreenshots") instanceof Boolean block)) {
                call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
                return;
            }
            AppLock lock = AppLock.get(getActivity());
            boolean kept = lock.privacy.set(hide, block);
            lock.applyPrivacy();
            if (kept) call.resolve(new JSObject().put("hideNeedsScreenshotBlock", WindowPrivacy.hideNeedsScreenshotBlock()));
            else call.reject("STORAGE_FULL", "STORAGE_FULL");
        });
    }

    @PluginMethod
    public void setAppLock(PluginCall call) {
        onMain(call, () -> {
            AppLock lock = AppLock.get(getActivity());
            if (!(call.getData().opt("enabled") instanceof Boolean wanted)) {
                call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
            } else if (wanted == lock.isEnabled()) {
                // Settings are applied at every start. Only a change asks.
                call.resolve(new JSObject().put("enabled", wanted));
            } else if (wanted && !lock.canAsk()) {
                call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
            } else {
                lock.setEnabled(getActivity(), wanted, now -> call.resolve(new JSObject().put("enabled", now)));
            }
        });
    }

    @PluginMethod
    public void info(PluginCall call) {
        onMain(call, () -> {
            PackageInfo web = WebView.getCurrentWebViewPackage();
            String version;
            try {
                version = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionName;
            } catch (PackageManager.NameNotFoundException e) {
                version = null;
            }
            call.resolve(new JSObject()
                .put("version", version == null ? "" : version)
                .put("sdk", Build.VERSION.SDK_INT)
                .put("webView", web == null || web.versionName == null ? "" : web.versionName)
                .put("fontScale", (double) getContext().getResources().getConfiguration().fontScale));
        });
    }

    @PluginMethod
    public void eraseAll(PluginCall call) {
        onMain(call, () -> {
            // On success the process ends here, so there is nobody left to answer.
            if (!getContext().getSystemService(ActivityManager.class).clearApplicationUserData()) call.reject("IO", "IO");
        });
    }

    private static List<String> urls(PluginCall call) throws DeviceException {
        if (!(call.getData().opt("urls") instanceof JSONArray list)) throw new DeviceException("NOT_ALLOWED");
        List<String> urls = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) urls.add(list.optString(i));
        return urls;
    }

    private static String required(PluginCall call, String name) throws DeviceException {
        String value = call.getString(name);
        if (value == null || value.isEmpty()) throw new DeviceException("BAD_CONTENT");
        return value;
    }

    /** Runs slow work apart from the bridge, so a download never holds up the store. A null result means: answered elsewhere. */
    private void work(ExecutorService workers, PluginCall call, Work work) {
        workers.execute(() -> {
            try {
                JSObject result = work.run();
                if (result != null) call.resolve(result);
            } catch (Exception | OutOfMemoryError e) {
                String code = DeviceException.codeOf(e);
                call.reject(code, code);
            }
        });
    }

    private void onMain(PluginCall call, Runnable work) {
        bridge.executeOnMainThread(() -> {
            try {
                work.run();
            } catch (ActivityNotFoundException e) {
                call.reject("NO_APP", "NO_APP");
            } catch (RuntimeException e) {
                call.reject("IO", "IO");
            }
        });
    }
}
