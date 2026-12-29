package com.deutsia.pinfold.device;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.webkit.WebView;

import androidx.appcompat.app.AlertDialog;

import com.deutsia.pinfold.R;
import com.getcapacitor.Bridge;

/** Dialog shown when the WebView is older than minWebViewVersion. Without it the app is a blank screen. */
public final class OldWebView {
    private OldWebView() {}

    public static void tell(Activity activity, Bridge bridge) {
        PackageInfo info = WebView.getCurrentWebViewPackage();
        if (info == null || bridge.isMinimumWebViewInstalled()) return;
        Context words = Speech.of(activity);
        // The WebView provider: Android System WebView, or Chrome on Android 8 and 9.
        CharSequence name = info.applicationInfo == null ? "Android System WebView" : info.applicationInfo.loadLabel(activity.getPackageManager());
        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle(words.getString(R.string.webview_title, name))
            .setMessage(words.getString(R.string.webview_text, bridge.getConfig().getMinWebViewVersion()))
            .setPositiveButton(words.getString(R.string.webview_update), null)
            .setNegativeButton(words.getString(R.string.player_close), (d, which) -> activity.finish())
            .show();
        // Set after show(), because a builder listener always dismisses the dialog.
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button -> {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + info.packageName)));
            } catch (ActivityNotFoundException noStore) {
                // No app store. The text also mentions system updates.
                button.setEnabled(false);
            }
        });
    }
}
