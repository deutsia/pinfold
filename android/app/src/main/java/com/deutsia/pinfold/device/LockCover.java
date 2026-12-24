package com.deutsia.pinfold.device;

import android.app.Activity;
import android.content.Context;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.view.ViewCompat;

import com.deutsia.pinfold.R;

import java.util.ArrayList;
import java.util.List;

/** Stands in front of the page while the app is locked. */
final class LockCover {
    private final AppCompatActivity activity;
    private final ScrollView view;
    private final List<View> hidden = new ArrayList<>();
    private final OnBackPressedCallback back;

    LockCover(AppCompatActivity activity, Runnable unlock) {
        this.activity = activity;
        ViewGroup content = activity.findViewById(android.R.id.content);
        // Invisible, not only covered: a screen reader or a keyboard could still reach the page behind.
        for (int i = 0; i < content.getChildCount(); i++) {
            View child = content.getChildAt(i);
            if (child.getVisibility() != View.VISIBLE) continue;
            child.setVisibility(View.INVISIBLE);
            hidden.add(child);
        }
        view = build(activity, unlock);
        content.addView(view, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        activity.getSystemService(InputMethodManager.class).hideSoftInputFromWindow(content.getWindowToken(), 0);
        // Back would otherwise move the page behind the cover.
        back = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                activity.moveTaskToBack(true);
            }
        };
        activity.getOnBackPressedDispatcher().addCallback(back);
    }

    Activity activity() {
        return activity;
    }

    boolean isOn(Activity other) {
        return activity == other;
    }

    void remove() {
        back.remove();
        for (View child : hidden) child.setVisibility(View.VISIBLE);
        ((ViewGroup) view.getParent()).removeView(view);
    }

    private static ScrollView build(Context context, Runnable unlock) {
        int space = dp(context, 24);
        LinearLayout column = new LinearLayout(context);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setGravity(Gravity.CENTER);
        column.setPadding(space, space, space, space);

        String name = context.getString(R.string.lock_title, context.getString(R.string.app_name));
        TextView title = text(context, name, 22);
        ViewCompat.setAccessibilityHeading(title, true);
        column.addView(title);
        TextView reason = text(context, context.getString(R.string.lock_reason), 16);
        reason.setPadding(0, space / 3, 0, space);
        column.addView(reason);

        Button button = new Button(context);
        button.setText(R.string.lock_unlock);
        button.setAllCaps(false);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        button.setMinHeight(dp(context, 48));
        button.setOnClickListener(v -> unlock.run());
        column.addView(button, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        ScrollView scroll = new ScrollView(context);
        scroll.setFillViewport(true);
        scroll.setClickable(true);
        scroll.setFitsSystemWindows(true);
        scroll.setBackgroundColor(ContextCompat.getColor(context, R.color.ground));
        ViewCompat.setAccessibilityPaneTitle(scroll, name);
        scroll.addView(column);
        return scroll;
    }

    private static TextView text(Context context, String words, int sp) {
        TextView t = new TextView(context);
        t.setText(words);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setGravity(Gravity.CENTER);
        TypedValue color = new TypedValue();
        if (context.getTheme().resolveAttribute(android.R.attr.textColorPrimary, color, true)) {
            t.setTextColor(color.resourceId != 0 ? ContextCompat.getColorStateList(context, color.resourceId)
                : android.content.res.ColorStateList.valueOf(color.data));
        }
        return t;
    }

    private static int dp(Context context, int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }
}
