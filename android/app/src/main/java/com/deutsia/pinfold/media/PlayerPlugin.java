package com.deutsia.pinfold.media;

import android.content.Intent;

import androidx.activity.result.ActivityResult;

import com.deutsia.pinfold.net.RouteException;
import com.deutsia.pinfold.net.Router;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "Player")
public class PlayerPlugin extends Plugin {
    /** True once this process has opened the player itself. */
    static boolean started;
    private boolean open;

    @PluginMethod
    public void play(PluginCall call) {
        PlayerRequest request = PlayerRequest.of(
            call.getString("url"), call.getString("type"), call.getString("title"),
            call.getInt("w", 0), call.getInt("h", 0),
            Boolean.TRUE.equals(call.getBoolean("loop", false)), Boolean.TRUE.equals(call.getBoolean("muted", false)));
        // A second tap before the player covers the page must not open a second one.
        if (request == null || open) {
            call.reject("PLAYBACK", "PLAYBACK");
            return;
        }
        try {
            Router.get(getContext()).mediaCalls();
        } catch (RouteException e) {
            call.reject("NOT_ON_ROUTE", "NOT_ON_ROUTE");
            return;
        }
        open = true;
        started = true;
        startActivityForResult(call, request.into(new Intent(getContext(), PlayerActivity.class)), "closed");
    }

    @ActivityCallback
    private void closed(PluginCall call, ActivityResult result) {
        open = false;
        if (call == null) return;
        Intent data = result.getData();
        if (data != null && data.getBooleanExtra(PlayerActivity.FAILED, false)) {
            call.reject("PLAYBACK", "PLAYBACK");
            return;
        }
        call.resolve(new JSObject().put("positionMs", data == null ? 0 : data.getLongExtra(PlayerActivity.POSITION, 0)));
    }
}
