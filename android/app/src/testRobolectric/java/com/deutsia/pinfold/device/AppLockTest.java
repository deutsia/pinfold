package com.deutsia.pinfold.device;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Bundle;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ServiceWorkerWebSettings;
import android.widget.Button;

import com.deutsia.pinfold.MainActivity;
import com.deutsia.pinfold.R;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;
import org.robolectric.shadows.ShadowActivity;
import org.robolectric.shadows.ShadowWebView;
import org.robolectric.util.ReflectionHelpers;

import java.io.File;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/** The real MainActivity with all plugins. Only the system's own prompt and the WebView are replaced. */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = {26, 28, 33, 36}, application = android.app.Application.class, shadows = {AppLockTest.NoServiceWorkers.class, AppLockTest.RecentsPreview.class})
public class AppLockTest {
    /** Android has no way to read this back. */
    @Implements(Activity.class)
    public static class RecentsPreview extends ShadowActivity {
        boolean shown = true;

        @Implementation(minSdk = 33)
        protected void setRecentsScreenshotEnabled(boolean enabled) {
            shown = enabled;
        }
    }

    @Implements(ServiceWorkerController.class)
    public static class NoServiceWorkers {
        @Implementation
        protected static ServiceWorkerController getInstance() {
            return new ServiceWorkerController() {
                @Override
                public ServiceWorkerWebSettings getServiceWorkerWebSettings() {
                    return new ServiceWorkerWebSettings() {
                        @Override
                        public void setCacheMode(int mode) {}

                        @Override
                        public int getCacheMode() {
                            return 0;
                        }

                        @Override
                        public void setAllowContentAccess(boolean allow) {}

                        @Override
                        public boolean getAllowContentAccess() {
                            return false;
                        }

                        @Override
                        public void setAllowFileAccess(boolean allow) {}

                        @Override
                        public boolean getAllowFileAccess() {
                            return false;
                        }

                        @Override
                        public void setBlockNetworkLoads(boolean flag) {}

                        @Override
                        public boolean getBlockNetworkLoads() {
                            return true;
                        }
                    };
                }

                @Override
                public void setServiceWorkerClient(ServiceWorkerClient client) {}
            };
        }
    }

    private ActivityController<MainActivity> main;
    private AppLock lock;
    private Consumer<Boolean> prompt;
    private int prompts;
    private int cancelled;

    @Before
    public void reset() {
        newProcess();
    }

    static void newProcess() {
        ReflectionHelpers.setStaticField(AppLock.class, "instance", null);
        ReflectionHelpers.setStaticField(TempFiles.class, "cleaned", false);
        shadowOf(RuntimeEnvironment.getApplication().getSystemService(KeyguardManager.class)).setIsDeviceSecure(true);
        PackageInfo webView = new PackageInfo();
        webView.packageName = "com.google.android.webview";
        webView.versionName = "140.0.1.2";
        ShadowWebView.setCurrentWebViewPackage(webView);
    }

    @After
    public void close() {
        if (lock != null) RuntimeEnvironment.getApplication().unregisterActivityLifecycleCallbacks(lock);
    }

    private void prefs(String key, boolean value) {
        RuntimeEnvironment.getApplication().getSharedPreferences("device", Context.MODE_PRIVATE).edit().putBoolean(key, value).commit();
    }

    private void start(Intent intent) {
        main = Robolectric.buildActivity(MainActivity.class, intent).create();
        lock = AppLock.get(main.get());
        lock.prompt = (activity, done) -> {
            prompts++;
            prompt = done;
            return () -> cancelled++;
        };
        main.start().resume().visible();
    }

    private ViewGroup content() {
        return main.get().findViewById(android.R.id.content);
    }

    private boolean covered() {
        View page = content().getChildAt(0);
        boolean cover = content().getChildCount() == 2;
        assertEquals("the page is out of reach exactly while covered", cover, page.getVisibility() == View.INVISIBLE);
        return cover;
    }

    private static Button find(View v) {
        if (v instanceof Button b) return b;
        if (v instanceof ViewGroup g) {
            for (int i = 0; i < g.getChildCount(); i++) {
                Button b = find(g.getChildAt(i));
                if (b != null) return b;
            }
        }
        return null;
    }

    @Test
    public void withoutTheLockNothingIsCovered() {
        start(null);
        main.pause().stop().restart().resume();
        assertFalse(covered());
        assertEquals(0, prompts);
    }

    @Test
    public void aColdStartIsCoveredUntilTheRightAnswer() {
        prefs("appLock", true);
        start(null);
        assertTrue(covered());
        assertEquals(1, prompts);
        prompt.accept(false);
        main.pause().resume();
        assertTrue(covered());
        assertEquals("cancelling does not start an endless loop", 1, prompts);
        lock.onLanguageChanged();
        assertTrue("still covered after a change of language", covered());
        find(content()).performClick();
        assertEquals(2, prompts);
        prompt.accept(true);
        assertFalse(covered());
    }

    @Test
    public void theLockCanBeReadInTheThemeOfTheApp() {
        prefs("appLock", true);
        for (String ground : new String[] {"#000000", "#ffffff"}) {
            newProcess();
            RuntimeEnvironment.getApplication().getSharedPreferences("device", Context.MODE_PRIVATE).edit().putString("ground", ground).commit();
            start(null);
            Button button = find(content());
            android.widget.TextView title = (android.widget.TextView) ((ViewGroup) button.getParent()).getChildAt(1);
            double light = androidx.core.graphics.ColorUtils.calculateLuminance(title.getCurrentTextColor() | 0xFF000000);
            assertEquals(ground, ground.equals("#000000"), light > 0.5);
            RuntimeEnvironment.getApplication().unregisterActivityLifecycleCallbacks(lock);
        }
    }

    @Test
    public void leavingLocksAgain() {
        prefs("appLock", true);
        start(null);
        prompt.accept(true);
        main.pause();
        assertFalse("a dialog in front does not lock", covered());
        main.stop();
        assertTrue("covered before anyone can come back", covered());
        main.restart().resume();
        assertEquals(2, prompts);
        main.pause().stop();
        prompt.accept(false);
        main.restart().resume();
        assertEquals("asks again after a prompt that the background ended", 3, prompts);
    }

    @Test
    public void switchingNeedsTheScreenLock() {
        start(null);
        List<Boolean> answers = new ArrayList<>();
        lock.setEnabled(main.get(), true, answers::add);
        prompt.accept(false);
        lock.setEnabled(main.get(), true, answers::add);
        prompt.accept(true);
        lock.setEnabled(main.get(), false, answers::add);
        prompt.accept(false);
        assertEquals(List.of(false, true, true), answers);
        lock.setEnabled(main.get(), false, answers::add);
        lock.setEnabled(main.get(), false, answers::add);
        assertEquals("a replaced prompt still answers", 1, cancelled);
        assertEquals(4, answers.size());
        prompt.accept(true);
        assertEquals(List.of(false, true, true, true, false), answers);
    }

    @Test
    public void aRemovedScreenLockDoesNotShutTheOwnerOut() {
        prefs("appLock", true);
        shadowOf(RuntimeEnvironment.getApplication().getSystemService(KeyguardManager.class)).setIsDeviceSecure(false);
        start(null);
        assertFalse(covered());
    }

    @Test
    public void withoutAScreenLockItCanStillBeSwitchedOff() {
        prefs("appLock", true);
        shadowOf(RuntimeEnvironment.getApplication().getSystemService(KeyguardManager.class)).setIsDeviceSecure(false);
        start(null);
        List<Boolean> answers = new ArrayList<>();
        lock.setEnabled(main.get(), false, answers::add);
        assertEquals(List.of(false), answers);
        assertEquals("there is nothing to ask for", 0, prompts);
        main.pause().stop().restart().resume();
        assertFalse(covered());
        assertFalse(main.get().getSharedPreferences("device", Context.MODE_PRIVATE).getBoolean("appLock", true));
    }

    @Test
    public void privacyIsAppliedBeforeThePageAsks() {
        prefs("blockScreenshots", true);
        start(null);
        assertTrue(secure());
        lock.privacy.set(false, false);
        lock.applyPrivacy();
        assertFalse(secure());
        lock.privacy.set(true, false);
        lock.applyPrivacy();
        assertEquals(WindowPrivacy.hideNeedsScreenshotBlock(), secure());
        assertEquals(android.os.Build.VERSION.SDK_INT < 33, WindowPrivacy.hideNeedsScreenshotBlock());
    }

    @Test
    public void theLockHidesTheAppInRecentAppsAndOnlyOldAndroidBlocksScreenshotsForIt() {
        boolean old = android.os.Build.VERSION.SDK_INT < 33;
        prefs("appLock", true);
        // Chosen by the user: the lock hides the app all the same.
        prefs("hideInRecents", false);
        start(null);
        assertEquals("from the first window on", old, secure());
        assertHidden(true);
        prompt.accept(true);
        assertEquals("unlocked as well: the preview is made when the user leaves", old, secure());
        lock.applyPrivacy();
        assertEquals(old, secure());

        lock.setEnabled(main.get(), false, on -> {});
        assertEquals("not before the answer", old, secure());
        prompt.accept(true);
        assertFalse(secure());
        assertHidden(false);

        lock.setEnabled(main.get(), true, on -> {});
        prompt.accept(false);
        assertFalse("not turned on", secure());
        lock.setEnabled(main.get(), true, on -> {});
        prompt.accept(true);
        assertEquals(old, secure());
        assertHidden(true);
    }

    @Test
    public void whatTheUserChoseHoldsAgainWithoutTheLock() {
        prefs("appLock", true);
        prefs("blockScreenshots", true);
        start(null);
        lock.setEnabled(main.get(), false, on -> {});
        prompt.accept(true);
        assertTrue(secure());
    }

    @Test
    public void aSecondScreenIsHiddenLikeThePage() {
        prefs("appLock", true);
        start(null);
        prompt.accept(true);
        Activity second = Robolectric.buildActivity(androidx.appcompat.app.AppCompatActivity.class).get();
        lock.onActivityCreated(second, null);
        int flags = second.getWindow().getAttributes().flags;
        assertEquals(android.os.Build.VERSION.SDK_INT < 33, (flags & WindowManager.LayoutParams.FLAG_SECURE) != 0);
    }

    /** Before Android 13 only the flag for screenshots can hide the app. */
    private void assertHidden(boolean hidden) {
        if (android.os.Build.VERSION.SDK_INT < 33) assertEquals(hidden, secure());
        else assertEquals(!hidden, ((RecentsPreview) shadowOf(main.get())).shown);
    }

    private boolean secure() {
        return (main.get().getWindow().getAttributes().flags & WindowManager.LayoutParams.FLAG_SECURE) != 0;
    }

    @Test
    public void oldClipboardAndShareFilesGoAtStartAndNewOnesAfterTenMinutes() throws Exception {
        File old = new File(RuntimeEnvironment.getApplication().getCacheDir(), "clipboard/x/old.jpg");
        assertTrue(old.getParentFile().mkdirs() && old.createNewFile());
        start(null);
        assertFalse(old.getParentFile().getParentFile().exists());
        Uri uri = TempFiles.create(main.get(), TempFiles.SHARE, "a.json", out -> out.write(1));
        assertEquals("a.json", uri.getLastPathSegment());
        File dir = new File(main.get().getCacheDir(), "share");
        TempFiles.cleanOnce(main.get());
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMinutes(11));
        assertEquals("not yet handed over", 1, dir.list().length);
        TempFiles.deleteLater(main.get(), TempFiles.SHARE, uri);
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMinutes(9));
        assertEquals(1, dir.list().length);
        shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMinutes(2));
        assertEquals(0, dir.list().length);
    }

    @Test
    public void readsOnlyTheAnnouncedLinks() {
        Uri link = Uri.parse("pinfold://import/abc?x=1");
        assertEquals("pinfold://import/abc?x=1", IncomingLinks.read(new Intent(Intent.ACTION_VIEW, link)).value());
        assertNull(IncomingLinks.read(new Intent(Intent.ACTION_VIEW, Uri.parse("https://example.org"))));
        assertNull(IncomingLinks.read(new Intent(Intent.ACTION_VIEW, Uri.parse("https://notpinterest.com/pin/1/"))));
        for (String web : new String[] {"https://pinfold.deutsia.com/#AQ_-", "https://pin.it/x", "https://de.pinterest.com/pin/1/"})
            assertEquals(web, IncomingLinks.read(new Intent(Intent.ACTION_VIEW, Uri.parse(web))).value());
        assertNull(IncomingLinks.read(new Intent(Intent.ACTION_MAIN)));
        assertNull(IncomingLinks.read(
            new Intent(Intent.ACTION_VIEW, link).addFlags(Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)));
        Intent text = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "look https://pin.it/x");
        assertEquals(new IncomingLinks.Incoming("text", "look https://pin.it/x"), IncomingLinks.read(text));
        assertNull(IncomingLinks.read(new Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_TEXT, "x".repeat(200_000))));
    }

    @Test
    public void aLinkIsHandedOverOnceEvenWhenTheActivityIsRecreated() {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("pinfold://import/abc"));
        start(intent);
        assertEquals(1, retained(main.get()));
        Bundle state = new Bundle();
        main.pause().stop().saveInstanceState(state).destroy();
        main = Robolectric.buildActivity(MainActivity.class, intent).create(state);
        assertEquals(0, retained(main.get()));
        main.newIntent(new Intent(Intent.ACTION_VIEW, Uri.parse("pinfold://import/def")));
        assertEquals(1, retained(main.get()));
    }

    private static int retained(MainActivity activity) {
        var plugin = activity.getBridge().getPlugin("Device").getInstance();
        assertNotNull(plugin);
        android.os.HandlerThread thread = ReflectionHelpers.getField(activity.getBridge(), "handlerThread");
        shadowOf(thread.getLooper()).idle();
        java.util.Map<String, List<?>> events = ReflectionHelpers.getField(plugin, "retainedEventArguments");
        return events.containsKey("incoming") ? events.get("incoming").size() : 0;
    }
}
