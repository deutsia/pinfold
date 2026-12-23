package com.deutsia.pinfold.store;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Stand-in from W0: every method rejects with STORAGE_ERROR. N2 replaces it. */
@CapacitorPlugin(name = "Store")
public class StorePlugin extends Plugin {
    @PluginMethod
    public void read(PluginCall call) {
        call.reject("STORAGE_ERROR", "STORAGE_ERROR");
    }

    @PluginMethod
    public void write(PluginCall call) {
        call.reject("STORAGE_ERROR", "STORAGE_ERROR");
    }

    @PluginMethod
    public void clear(PluginCall call) {
        call.reject("STORAGE_ERROR", "STORAGE_ERROR");
    }

    @PluginMethod
    public void size(PluginCall call) {
        call.reject("STORAGE_ERROR", "STORAGE_ERROR");
    }
}
