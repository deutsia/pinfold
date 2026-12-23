package com.deutsia.pinfold.media;

import com.deutsia.pinfold.R;
import com.deutsia.pinfold.net.RouteException;

/** Names the cause of a failed video in the words of src/lib/ui/failure.ts. */
final class FailureText {
    private FailureText() {}

    /** routeState is Router.routeStateJson(). */
    static int of(Throwable error, String routeState) {
        for (Throwable t = error; t != null; t = t.getCause()) {
            if (!(t instanceof RouteException)) continue;
            switch (((RouteException) t).code) {
                case "ROUTE_DOWN":
                    if (routeState.contains("\"mode\":\"tor\"")) return R.string.player_tor_down;
                    return routeState.contains("\"mode\":\"proxy\"") ? R.string.player_proxy_down : R.string.player_route_down;
                case "OFFLINE":
                    return R.string.player_offline;
                case "TIMEOUT":
                    return R.string.player_timeout;
                default:
                    return R.string.player_failed;
            }
        }
        return R.string.player_failed;
    }
}
