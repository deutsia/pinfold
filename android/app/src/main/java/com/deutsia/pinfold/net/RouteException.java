package com.deutsia.pinfold.net;

/** Carries one of the RouterCode values from src/lib/native/router.ts. */
public final class RouteException extends java.io.IOException {
    public final String code;

    public RouteException(String code) {
        super(code);
        this.code = code;
    }
}
