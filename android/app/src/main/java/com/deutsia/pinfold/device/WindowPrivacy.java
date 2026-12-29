package com.deutsia.pinfold.device;

import android.app.Activity;
import android.content.SharedPreferences;
import android.os.Build;
import android.view.WindowManager;

/** Kept natively, because the first window is on screen long before the page can ask for anything. */
final class WindowPrivacy {
    private static final String HIDE = "hideInRecents";
    private static final String BLOCK = "blockScreenshots";

    private final SharedPreferences prefs;

    WindowPrivacy(SharedPreferences prefs) {
        this.prefs = prefs;
    }

    /** Before Android 13 only the flag that also blocks screenshots hides the preview. */
    static boolean hideNeedsScreenshotBlock() {
        return Build.VERSION.SDK_INT < 33;
    }

    boolean set(boolean hide, boolean block) {
        return prefs.edit().putBoolean(HIDE, hide).putBoolean(BLOCK, block).commit();
    }

    void apply(Activity activity, boolean appLock) {
        boolean hide = prefs.getBoolean(HIDE, !hideNeedsScreenshotBlock());
        boolean block = prefs.getBoolean(BLOCK, false);
        if (Build.VERSION.SDK_INT >= 33) activity.setRecentsScreenshotEnabled(!hide && !appLock);
        else block |= hide || appLock;
        if (block) activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
}
