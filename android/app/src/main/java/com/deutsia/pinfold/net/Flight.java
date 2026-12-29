package com.deutsia.pinfold.net;

import java.io.IOException;
import java.io.InterruptedIOException;
import java.net.InetSocketAddress;
import java.net.Proxy;

import javax.net.ssl.SSLException;

import okhttp3.Call;
import okhttp3.EventListener;

/** One request from its start until its body is closed: what it is for, how far it got, whether it was cancelled. */
final class Flight extends EventListener {
    private enum Phase { CONNECTING, SECURING, SENT }

    private volatile Phase phase = Phase.CONNECTING;
    private volatile boolean cancelled;
    private volatile Call call;

    void cancel() {
        cancelled = true;
        Call c = call;
        if (c != null) c.cancel();
    }

    void started(Call c) throws RouteException {
        call = c;
        if (cancelled) throw new RouteException("CANCELLED");
    }

    boolean isCancelled() {
        return cancelled;
    }

    @Override
    public void connectStart(Call c, InetSocketAddress address, Proxy proxy) {
        phase = Phase.CONNECTING;
    }

    @Override
    public void secureConnectStart(Call c) {
        phase = Phase.SECURING;
    }

    @Override
    public void requestHeadersStart(Call c) {
        phase = Phase.SENT;
    }

    /** Turns any failure into one RouterCode. */
    RouteException explain(Exception e, boolean instance, boolean online) {
        if (cancelled) return new RouteException("CANCELLED");
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof RouteException) return (RouteException) t;
        }
        Call c = call;
        boolean late = e instanceof InterruptedIOException || c != null && c.isCanceled();
        // Also when an open connection was lost on the way.
        if (!online) return new RouteException("OFFLINE");
        if (phase == Phase.CONNECTING && instance) return new RouteException("ROUTE_DOWN");
        if (late) return new RouteException("TIMEOUT");
        if (phase == Phase.SECURING && e instanceof SSLException) return new RouteException("TLS");
        RouteException io = new RouteException("IO");
        // The cause may say that the storage is full.
        io.initCause(e);
        return io;
    }

}
