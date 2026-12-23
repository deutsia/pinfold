package com.deutsia.pinfold.media;

import android.app.Activity;
import android.os.Bundle;

/** Stand-in from W0: closes at once. N3 replaces it. */
public class PlayerActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        finish();
    }
}
