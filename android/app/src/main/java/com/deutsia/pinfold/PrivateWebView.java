package com.deutsia.pinfold;

import android.content.Context;
import android.util.AttributeSet;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputConnection;

import com.deutsia.pinfold.net.PageNetwork;
import com.getcapacitor.CapacitorWebView;

/** Used by res/layout/capacitor_bridge_layout_main.xml, which replaces Capacitor's layout of the same name. */
public class PrivateWebView extends CapacitorWebView {
    public PrivateWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
        PageNetwork.close();
        setImportantForAutofill(IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
    }

    @Override
    public int getAutofillType() {
        return AUTOFILL_TYPE_NONE;
    }

    @Override
    public InputConnection onCreateInputConnection(EditorInfo outAttrs) {
        InputConnection connection = super.onCreateInputConnection(outAttrs);
        // Asks the keyboard not to learn from what is typed here.
        outAttrs.imeOptions |= EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING;
        return connection;
    }
}
