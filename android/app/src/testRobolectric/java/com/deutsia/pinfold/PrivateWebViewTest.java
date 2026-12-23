package com.deutsia.pinfold;

import static org.junit.Assert.assertEquals;

import android.view.View;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;

@RunWith(RobolectricTestRunner.class)
public class PrivateWebViewTest {
    @Test
    public void tellsAutofillNothing() {
        View web = new PrivateWebView(RuntimeEnvironment.getApplication(), null);
        assertEquals(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS, web.getImportantForAutofill());
        assertEquals(View.AUTOFILL_TYPE_NONE, web.getAutofillType());
    }
}
