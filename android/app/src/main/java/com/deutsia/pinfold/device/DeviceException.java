package com.deutsia.pinfold.device;

import com.deutsia.pinfold.net.RouteException;

import java.io.IOException;
import java.util.regex.Pattern;

/** Carries one of the DeviceCode values from src/lib/native/device.ts. */
final class DeviceException extends IOException {
    private static final Pattern FULL = Pattern.compile("ENOSPC|EDQUOT|No space left|quota exceeded", Pattern.CASE_INSENSITIVE);

    final String code;

    DeviceException(String code) {
        super(code);
        this.code = code;
    }

    static String codeOf(Throwable e) {
        if (e instanceof DeviceException d) return d.code;
        for (Throwable t = e; t != null; t = t.getCause()) {
            if (t instanceof RouteException r && !"IO".equals(r.code)) return r.code;
            String message = t.getMessage();
            if (message != null && FULL.matcher(message).find()) return "STORAGE_FULL";
        }
        return e instanceof OutOfMemoryError ? "TOO_LARGE" : "IO";
    }
}
