package com.deutsia.pinfold.media;

import com.deutsia.pinfold.R;
import com.deutsia.pinfold.net.RouteException;

/** Names the cause of a failed video in the words of src/lib/ui/failure.ts. */
final class FailureText {
    private FailureText() {}

    static int of(Throwable error) {
        for (Throwable t = error; t != null; t = t.getCause()) {
            if (!(t instanceof RouteException)) continue;
            switch (((RouteException) t).code) {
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
