package com.deutsia.pinfold.device;

import android.app.Activity;
import android.app.Application;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager.Authenticators;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.RequiresApi;
import androidx.appcompat.app.AppCompatActivity;

import com.deutsia.pinfold.R;
import com.getcapacitor.BridgeActivity;

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.WeakHashMap;
import java.util.function.Consumer;

/**
 * Covers the app when it was in the background and asks for the phone's screen lock. One per process, main thread only.
 * It hides what is on screen; it does not encrypt anything.
 */
final class AppLock implements Application.ActivityLifecycleCallbacks {
    interface Prompt {
        /** Reports exactly once, unless cancelled by the returned action. */
        Runnable ask(AppCompatActivity activity, Consumer<Boolean> done);
    }

    private static final String ENABLED = "appLock";
    private static final long TOO_FAST_MS = 1_500;
    private static final long AGAIN_AFTER_MS = 400;
    private static AppLock instance;

    final WindowPrivacy privacy;
    Prompt prompt = AppLock::askSystem;

    private final SharedPreferences prefs;
    private final KeyguardManager keyguard;
    private final Set<Activity> activities = Collections.newSetFromMap(new WeakHashMap<>());
    private int started;
    private boolean enabled;
    private boolean locked;
    /** The prompt opens by itself once per lock. After that the button opens it, or cancelling would never end. */
    private boolean asked;
    /** Cancels the open prompt. */
    private Runnable running;
    private Consumer<Boolean> waiting;
    private LockCover cover;
    private Runnable onUnlock = () -> {};
    /** The activity in front, if any. */
    private Activity front;

    private AppLock(Application app) {
        prefs = app.getSharedPreferences("device", Context.MODE_PRIVATE);
        keyguard = app.getSystemService(KeyguardManager.class);
        privacy = new WindowPrivacy(prefs);
        enabled = prefs.getBoolean(ENABLED, false);
        locked = enabled;
        app.registerActivityLifecycleCallbacks(this);
    }

    /** Call it while the first activity is being created. */
    static AppLock get(Activity activity) {
        if (instance == null) instance = new AppLock(activity.getApplication());
        // The first activity was created before the callbacks were registered.
        instance.adopt(activity);
        return instance;
    }

    /** Only the last one is called. */
    void onUnlock(Runnable then) {
        onUnlock = then;
    }

    boolean isEnabled() {
        return enabled;
    }

    boolean isLocked() {
        return locked;
    }

    boolean canAsk() {
        return keyguard.isDeviceSecure();
    }

    /** Asks for the screen lock, for switching off as well. Reports the state that holds afterwards. */
    void setEnabled(AppCompatActivity activity, boolean wanted, Consumer<Boolean> done) {
        Consumer<Boolean> answered = ok -> {
            if (ok && prefs.edit().putBoolean(ENABLED, wanted).commit()) {
                enabled = wanted;
                applyPrivacy();
            }
            done.accept(enabled);
        };
        if (wanted || canAsk()) {
            ask(activity, answered);
            return;
        }
        // The phone has no screen lock any more. There is nothing to ask for, and Pinfold opens by itself then.
        cancelPrompt();
        unlock();
        answered.accept(true);
    }

    void applyPrivacy() {
        for (Activity a : activities) privacy.apply(a, enabled);
    }

    private void adopt(Activity activity) {
        if (activities.add(activity)) privacy.apply(activity, enabled);
    }

    private void ask(AppCompatActivity activity, Consumer<Boolean> done) {
        cancelPrompt();
        waiting = done;
        Runnable cancel = prompt.ask(activity, ok -> {
            running = null;
            waiting = null;
            if (ok) unlock();
            // Sent to the background while the prompt was open: ask again on return.
            else asked = started > 0;
            done.accept(ok);
        });
        if (waiting == done) running = cancel;
    }

    private void cancelPrompt() {
        Runnable cancel = running;
        Consumer<Boolean> done = waiting;
        running = null;
        waiting = null;
        if (cancel != null) cancel.run();
        if (done != null) done.accept(false);
    }

    private void unlock() {
        locked = false;
        if (cover != null) cover.remove();
        cover = null;
        onUnlock.run();
    }

    private void cover(Activity activity) {
        if (cover != null && cover.isOn(activity)) return;
        if (cover != null) cover.remove();
        cover = new LockCover((AppCompatActivity) activity, () -> ask((AppCompatActivity) activity, ok -> {}));
    }

    /** The cover keeps the words it was made with. */
    void onLanguageChanged() {
        if (cover == null) return;
        Activity activity = cover.activity();
        cover.remove();
        cover = null;
        cover(activity);
    }

    @Override
    public void onActivityCreated(Activity activity, Bundle state) {
        adopt(activity);
    }

    @Override
    public void onActivityStarted(Activity activity) {
        started++;
        if (!locked) return;
        if (activity instanceof BridgeActivity) cover(activity);
        else activity.finish();
    }

    @Override
    public void onActivityResumed(Activity activity) {
        front = activity;
        if (!locked || !(activity instanceof BridgeActivity)) return;
        // The phone's own lock was removed, which needed that same lock. Staying locked would shut the owner out.
        if (!canAsk()) unlock();
        else if (!asked && running == null) {
            asked = true;
            askByItself((AppCompatActivity) activity, true);
        }
    }

    /**
     * Android takes the prompt away again when it still counts the home screen as the app in front, and reports that like a
     * user who cancels. Nobody is that fast, so then it is asked once more.
     */
    private void askByItself(AppCompatActivity activity, boolean first) {
        long since = SystemClock.uptimeMillis();
        ask(activity, ok -> {
            if (ok || !first || SystemClock.uptimeMillis() - since > TOO_FAST_MS) return;
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                if (front == activity && locked && running == null) askByItself(activity, false);
            }, AGAIN_AFTER_MS);
        });
    }

    @Override
    public void onActivityPaused(Activity activity) {
        if (front == activity) front = null;
    }

    @Override
    public void onActivityStopped(Activity activity) {
        started = Math.max(0, started - 1);
        if (started > 0 || !enabled || activity.isChangingConfigurations()) return;
        if (running == null) asked = false;
        locked = true;
        for (Activity a : Set.copyOf(activities)) {
            if (a.isDestroyed()) continue;
            if (a instanceof BridgeActivity) cover(a);
            // The player has no cover of its own.
            else a.finish();
        }
    }

    @Override
    public void onActivitySaveInstanceState(Activity activity, Bundle state) {}

    @Override
    public void onActivityDestroyed(Activity activity) {
        activities.remove(activity);
        if (cover != null && cover.isOn(activity)) cover = null;
        if (activity instanceof BridgeActivity && running != null) {
            cancelPrompt();
            asked = false;
        }
    }

    private static Runnable askSystem(AppCompatActivity activity, Consumer<Boolean> done) {
        return Build.VERSION.SDK_INT >= 30 ? askWithPrompt(activity, done) : askWithKeyguard(activity, done);
    }

    @RequiresApi(30)
    private static Runnable askWithPrompt(AppCompatActivity activity, Consumer<Boolean> done) {
        CancellationSignal cancel = new CancellationSignal();
        new BiometricPrompt.Builder(activity)
            .setTitle(activity.getString(R.string.app_name))
            .setAllowedAuthenticators(Authenticators.BIOMETRIC_WEAK | Authenticators.DEVICE_CREDENTIAL)
            .build()
            .authenticate(cancel, activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    if (!cancel.isCanceled()) done.accept(true);
                }

                @Override
                public void onAuthenticationError(int code, CharSequence text) {
                    if (!cancel.isCanceled()) done.accept(false);
                }
            });
        return cancel::cancel;
    }

    @SuppressWarnings("deprecation")
    private static Runnable askWithKeyguard(AppCompatActivity activity, Consumer<Boolean> done) {
        Intent intent = activity.getSystemService(KeyguardManager.class)
            .createConfirmDeviceCredentialIntent(activity.getString(R.string.app_name), null);
        if (intent == null) {
            activity.getWindow().getDecorView().post(() -> done.accept(false));
            return () -> {};
        }
        // The key is fixed, so a second prompt takes the place of the first.
        ActivityResultLauncher<Intent> launcher = activity.getActivityResultRegistry().register(
            "pinfold-lock", new ActivityResultContracts.StartActivityForResult(),
            result -> done.accept(result.getResultCode() == Activity.RESULT_OK));
        launcher.launch(intent);
        return launcher::unregister;
    }
}
