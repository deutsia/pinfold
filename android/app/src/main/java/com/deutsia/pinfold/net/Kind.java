package com.deutsia.pinfold.net;

/** What a request is for. The first five are RequestKind in src/lib/native/router.ts. */
enum Kind {
    API, INSTANCE_SEARCH, LEGACY_SHARE, SHORT_LINK, SHARE, IMAGE, VIDEO;

    static Kind fromPage(String name) throws RouteException {
        if (name != null) {
            switch (name) {
                case "api":
                    return API;
                case "instance-search":
                    return INSTANCE_SEARCH;
                case "legacy-share":
                    return LEGACY_SHARE;
                case "short-link":
                    return SHORT_LINK;
                case "share":
                    return SHARE;
            }
        }
        throw new RouteException("NOT_ALLOWED");
    }
}
