package com.deutsia.pinfold.media;

import android.content.res.Resources;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;

import androidx.core.graphics.PathParser;

/** The player's icons in the app's style: a 24 grid, 1.75 stroke, round ends, no fill. */
final class Glyph extends Drawable {
    /** The part after the bar is drawn with a thinner line: digits this small run together otherwise. */
    private static final String TEN =
        "|M8.6 10.8 L10 9.8 V15.2 M14 9.8 C11.7 9.8 11.7 15.2 14 15.2 C16.3 15.2 16.3 9.8 14 9.8 Z";
    private static final String SPEAKER = "M3.5 9.5 V14.5 H7 L11.5 18.5 V5.5 L7 9.5 Z";

    static final String PLAY = "M7.5 4.5 L19 12 L7.5 19.5 Z";
    static final String PAUSE = "M8.5 5 V19 M15.5 5 V19";
    static final String CLOSE = "M6 6 L18 18 M18 6 L6 18";
    static final String BACK = "M5.07 8 A8 8 0 1 1 4 12 M5 3.5 V8 H9.5" + TEN;
    static final String FORWARD = "M18.93 8 A8 8 0 1 0 20 12 M19 3.5 V8 H14.5" + TEN;
    static final String SOUND = SPEAKER + " M15 9 A4.2 4.2 0 0 1 15 15 M17.8 6.3 A8 8 0 0 1 17.8 17.7";
    static final String MUTED = SPEAKER + " M15.5 9.5 L20.5 14.5 M20.5 9.5 L15.5 14.5";

    private final Path path;
    private final Path thin;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final int size;

    Glyph(Resources resources, String data, int sizeDp, int color) {
        String[] parts = data.split("\\|");
        path = PathParser.createPathFromPathData(parts[0]);
        thin = parts.length > 1 ? PathParser.createPathFromPathData(parts[1]) : null;
        size = Math.round(sizeDp * resources.getDisplayMetrics().density);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeJoin(Paint.Join.ROUND);
        paint.setColor(color);
    }

    @Override
    public void draw(Canvas canvas) {
        int saved = canvas.save();
        canvas.translate(getBounds().left, getBounds().top);
        canvas.scale(getBounds().width() / 24f, getBounds().height() / 24f);
        paint.setStrokeWidth(1.75f);
        canvas.drawPath(path, paint);
        if (thin != null) {
            paint.setStrokeWidth(1.2f);
            canvas.drawPath(thin, paint);
        }
        canvas.restoreToCount(saved);
    }

    @Override
    public int getIntrinsicWidth() {
        return size;
    }

    @Override
    public int getIntrinsicHeight() {
        return size;
    }

    @Override
    public void setAlpha(int alpha) {
        paint.setAlpha(alpha);
        invalidateSelf();
    }

    @Override
    public void setColorFilter(ColorFilter filter) {
        paint.setColorFilter(filter);
        invalidateSelf();
    }

    @Override
    public int getOpacity() {
        return PixelFormat.TRANSLUCENT;
    }
}
