package com.deutsia.pinfold.media;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Stand-in from W0: every method rejects with PLAYBACK. N3 replaces it. */
@CapacitorPlugin(name = "Player")
public class PlayerPlugin extends Plugin {
    @PluginMethod
    public void play(PluginCall call) {
        call.reject("PLAYBACK", "PLAYBACK");
    }
}
