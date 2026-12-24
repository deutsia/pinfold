package com.deutsia.pinfold.net;

import java.util.function.BooleanSupplier;

import javax.net.SocketFactory;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.X509TrustManager;

import okhttp3.Dns;

/** The outside world as the router sees it. Tests replace parts of it. */
final class Env {
    Dns dns = Dns.SYSTEM;
    SocketFactory sockets = SocketFactory.getDefault();
    /** Null: the platform's own. */
    SSLSocketFactory ssl;
    X509TrustManager trust;
    BooleanSupplier online = () -> true;
    BooleanSupplier metered = () -> false;
    /** Used by .onion and .i2p instances. */
    int torPort = 9050;
    int i2pPort = 4444;
    /** 0: by the way to the other end. */
    int timeoutMs;
}
