package com.deutsia.pinfold.device;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Dialog;
import android.content.pm.PackageInfo;
import android.os.Looper;
import android.widget.Button;
import android.widget.TextView;

import androidx.appcompat.app.AlertDialog;

import com.deutsia.pinfold.MainActivity;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.shadows.ShadowDialog;
import org.robolectric.shadows.ShadowWebView;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = {26, 36}, application = android.app.Application.class, shadows = AppLockTest.NoServiceWorkers.class)
public class OldWebViewTest {
    @Before
    public void reset() {
        AppLockTest.newProcess();
    }

    private static MainActivity startWith(String version) {
        PackageInfo webView = new PackageInfo();
        webView.packageName = "com.google.android.webview";
        webView.versionName = version;
        ShadowWebView.setCurrentWebViewPackage(webView);
        MainActivity activity = Robolectric.buildActivity(MainActivity.class).setup().get();
        shadowOf(Looper.getMainLooper()).idle();
        return activity;
    }

    @Test
    public void saysNothingWhenItIsNewEnough() {
        startWith("111.0.5563.116");
        assertNull(ShadowDialog.getLatestDialog());
    }

    @Test
    public void saysWhatToUpdateAndOpensTheStore() {
        MainActivity activity = startWith("110.0.5481.154");
        AlertDialog dialog = (AlertDialog) ShadowDialog.getLatestDialog();
        assertTrue(dialog.isShowing());
        assertTrue(((TextView) dialog.findViewById(android.R.id.message)).getText().toString().contains("111"));
        dialog.getButton(Dialog.BUTTON_POSITIVE).performClick();
        shadowOf(Looper.getMainLooper()).idle();
        assertEquals("market://details?id=com.google.android.webview", shadowOf(activity).getNextStartedActivity().getDataString());
        assertTrue("the dialog stays open", dialog.isShowing());
    }

    @Test
    public void aPhoneWithoutAStoreKeepsTheMessage() {
        shadowOf(RuntimeEnvironment.getApplication()).checkActivities(true);
        startWith("83.0.4103.106");
        AlertDialog dialog = (AlertDialog) ShadowDialog.getLatestDialog();
        Button update = dialog.getButton(Dialog.BUTTON_POSITIVE);
        update.performClick();
        shadowOf(Looper.getMainLooper()).idle();
        assertFalse(update.isEnabled());
        assertTrue(dialog.isShowing());
    }

    @Test
    public void closeEndsPinfold() {
        MainActivity activity = startWith("83.0.4103.106");
        ((AlertDialog) ShadowDialog.getLatestDialog()).getButton(Dialog.BUTTON_NEGATIVE).performClick();
        shadowOf(Looper.getMainLooper()).idle();
        assertTrue(activity.isFinishing());
    }
}
