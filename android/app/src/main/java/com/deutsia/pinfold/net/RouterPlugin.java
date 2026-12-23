package com.deutsia.pinfold.net;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Stand-in from W0: every method rejects with BLOCKED. N1 replaces it. */
@CapacitorPlugin(name = "Router")
public class RouterPlugin extends Plugin {
    @PluginMethod
    public void getRoute(PluginCall call) {
        call.reject("BLOCKED", "BLOCKED");
    }

    @PluginMethod
    public void setRoute(PluginCall call) {
        call.reject("BLOCKED", "BLOCKED");
    }

    @PluginMethod
    public void block(PluginCall call) {
        call.reject("BLOCKED", "BLOCKED");
    }

    @PluginMethod
    public void testRoute(PluginCall call) {
        call.reject("BLOCKED", "BLOCKED");
    }

    @PluginMethod
    public void request(PluginCall call) {
        call.reject("BLOCKED", "BLOCKED");
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        call.reject("BLOCKED", "BLOCKED");
    }

    @PluginMethod
    public void prefetch(PluginCall call) {
        call.reject("BLOCKED", "BLOCKED");
    }

    @PluginMethod
    public void cacheInfo(PluginCall call) {
        call.reject("BLOCKED", "BLOCKED");
    }

    @PluginMethod
    public void setCache(PluginCall call) {
        call.reject("BLOCKED", "BLOCKED");
    }

    @PluginMethod
    public void clearCache(PluginCall call) {
        call.reject("BLOCKED", "BLOCKED");
    }
}
