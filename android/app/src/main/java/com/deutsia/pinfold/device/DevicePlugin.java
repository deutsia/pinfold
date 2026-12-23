package com.deutsia.pinfold.device;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Stand-in from W0: every method rejects with NOT_SUPPORTED. N2 replaces it. */
@CapacitorPlugin(name = "Device")
public class DevicePlugin extends Plugin {
    @PluginMethod
    public void saveMedia(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void copyImage(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void shareText(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void shareImage(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void exportFile(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void importFile(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void setWindowPrivacy(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void setAppLock(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void info(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }

    @PluginMethod
    public void eraseAll(PluginCall call) {
        call.reject("NOT_SUPPORTED", "NOT_SUPPORTED");
    }
}
