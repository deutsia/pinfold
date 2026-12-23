package com.deutsia.pinfold.media;

import android.icu.text.MeasureFormat;
import android.icu.util.Measure;
import android.icu.util.MeasureUnit;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

final class Times {
    private Times() {}

    /** 0:07, 12:30, 1:02:03 */
    static String clock(long ms, Locale locale) {
        long s = seconds(ms);
        return s >= 3600
            ? String.format(locale, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
            : String.format(locale, "%d:%02d", s / 60, s % 60);
    }

    /** The same for a screen reader, in the phone's language: "1 minute, 5 seconds". */
    static String spoken(long ms, Locale locale) {
        long s = seconds(ms);
        List<Measure> parts = new ArrayList<>();
        if (s >= 3600) parts.add(new Measure(s / 3600, MeasureUnit.HOUR));
        if (s / 60 % 60 > 0) parts.add(new Measure(s / 60 % 60, MeasureUnit.MINUTE));
        if (s % 60 > 0 || parts.isEmpty()) parts.add(new Measure(s % 60, MeasureUnit.SECOND));
        return MeasureFormat.getInstance(locale, MeasureFormat.FormatWidth.WIDE).formatMeasures(parts.toArray(new Measure[0]));
    }

    private static long seconds(long ms) {
        return Math.max(0, ms) / 1000;
    }
}
