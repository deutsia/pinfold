package com.deutsia.pinfold.device;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.view.View;

import androidx.core.content.ContextCompat;

import com.deutsia.pinfold.R;

/**
 * The colour of the window behind the page. It shows before the page has drawn, and with a WebView older than 140 also
 * behind both bars and the camera cutout, because the page then does not reach under them. Kept, so that the next
 * start has the right colour at once. Main thread only.
 */
public final class Ground {
    private static final String KEY = "ground";

    private final Activity activity;
    /** The full-screen viewer is black in every theme. */
    private boolean black;

    Ground(Activity activity) {
        this.activity = activity;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences("device", Context.MODE_PRIVATE);
    }

    /** What the user chose, or the colour that follows the phone. */
    public static int kept(Context context) {
        String color = prefs(context).getString(KEY, null);
        return color == null ? ContextCompat.getColor(context, R.color.ground) : Color.parseColor(color);
    }

    static boolean valid(String color) {
        return color.matches("#[0-9a-fA-F]{6}");
    }

    /** Null follows the phone. */
    void keep(String color) {
        prefs(activity).edit().putString(KEY, color).apply();
        paint();
    }

    void black(boolean on) {
        black = on;
        paint();
    }

    void paint() {
        activity.getWindow().getDecorView().setBackgroundColor(black ? Color.BLACK : kept(activity));
    }

    /** Capacitor paints the window in the colour of the phone's theme at start and after each change. This comes after it. */
    void paintLater() {
        View decor = activity.getWindow().getDecorView();
        decor.post(() -> decor.post(this::paint));
    }
}
