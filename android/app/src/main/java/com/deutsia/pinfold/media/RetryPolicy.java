package com.deutsia.pinfold.media;

import androidx.media3.common.C;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;

import com.deutsia.pinfold.net.RouteException;

import java.util.Set;

/** Media3's own policy asks up to three more times. Asking again does not help when the answer was a clear no. */
@UnstableApi
final class RetryPolicy extends DefaultLoadErrorHandlingPolicy {
    private static final Set<String> MAY_PASS = Set.of("TIMEOUT", "IO", "OFFLINE", "ROUTE_DOWN");

    @Override
    public long getRetryDelayMsFor(LoadErrorInfo info) {
        return isFinal(info.exception) ? C.TIME_UNSET : super.getRetryDelayMsFor(info);
    }

    static boolean isFinal(Throwable error) {
        for (Throwable t = error; t != null; t = t.getCause()) {
            if (t instanceof RouteException) return !MAY_PASS.contains(((RouteException) t).code);
            if (t instanceof HttpDataSource.InvalidResponseCodeException) {
                int status = ((HttpDataSource.InvalidResponseCodeException) t).responseCode;
                return status >= 400 && status < 500;
            }
        }
        return false;
    }
}
