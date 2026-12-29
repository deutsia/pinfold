package com.deutsia.pinfold.media;

import android.app.Activity;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.GestureDetector;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.SurfaceView;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityManager;
import android.widget.ImageButton;
import android.widget.SeekBar;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.core.graphics.Insets;
import androidx.core.view.AccessibilityDelegateCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.VideoSize;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.common.util.Util;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.AspectRatioFrameLayout;

import com.deutsia.pinfold.R;
import com.deutsia.pinfold.net.RouteException;
import com.deutsia.pinfold.net.Router;

import java.util.Locale;

import okhttp3.Call;

/**
 * Full-screen player. The ExoPlayer exists only between onStart and onStop, so a hidden player holds
 * no decoder and no connection.
 */
@OptIn(markerClass = UnstableApi.class)
public class PlayerActivity extends Activity {
    static final String POSITION = "positionMs";
    static final String FAILED = "failed";

    private static final String STATE_MUTED = "muted";
    private static final int INK = 0xFFF3EDEA;
    private static final int SCRIM = 0xCC0F0B0B;
    private static final int SKIP_MS = 10_000;
    private static final int HIDE_MS = 3_000;
    private static final int TICK_MS = 250;
    private static final int LOADING_AFTER_MS = 300;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable hide = this::hideControls;
    private final Runnable tick = this::tick;
    private final Runnable showLoading = () -> this.loading.setVisibility(View.VISIBLE);
    private final AccessibilityManager.TouchExplorationStateChangeListener readerChanged = on -> showControls();
    private final Player.Listener events = new Events();

    private PlayerRequest request;
    private ExoPlayer player;
    private AccessibilityManager accessibility;

    private long positionMs;
    private boolean playNext = true;
    private boolean muted;
    private boolean failed;
    private int failure = R.string.player_failed;
    private boolean everReady;
    private boolean dragging;

    private View root;
    private View bars;
    private View middle;
    private View bottom;
    private View loading;
    private View error;
    private AspectRatioFrameLayout frame;
    private SurfaceView surface;
    private SeekBar seek;
    private TextView elapsed;
    private TextView length;
    private ImageButton play;
    private ImageButton sound;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // Android ended the process and brings back only this screen: no app lock runs and nobody waits for the result.
        request = saved != null && !PlayerPlugin.started ? null : PlayerRequest.from(getIntent());
        if (request == null) {
            failed = true;
            finish();
            return;
        }
        muted = request.muted;
        if (saved != null) {
            positionMs = saved.getLong(POSITION);
            muted = saved.getBoolean(STATE_MUTED);
            playNext = false;
        }
        accessibility = getSystemService(AccessibilityManager.class);
        setUpWindow();
        setContentView(R.layout.player);
        bindViews();
        fitVideo(request.width, request.height);
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (request == null) return;
        accessibility.addTouchExplorationStateChangeListener(readerChanged);
        positionMs = LeftAt.take(request.url, positionMs);
        startPlayer();
    }

    @Override
    protected void onStop() {
        // The app lock closes this screen from within super.onStop(), which is not the user's doing.
        boolean closed = isFinishing();
        super.onStop();
        if (request == null) return;
        accessibility.removeTouchExplorationStateChangeListener(readerChanged);
        stopPlayer();
        // Coming back shows the same place, paused. The icon of the app closes this screen first, so it is noted as well.
        playNext = false;
        if (!closed) LeftAt.keep(request.url, positionMs);
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle out) {
        super.onSaveInstanceState(out);
        out.putLong(POSITION, position());
        out.putBoolean(STATE_MUTED, muted);
    }

    /** Every way out ends here, the system's back gesture included. */
    @Override
    public void finish() {
        setResult(RESULT_OK, new Intent().putExtra(POSITION, position()).putExtra(FAILED, failed && !everReady));
        super.finish();
    }

    // Player

    private void startPlayer() {
        failed = false;
        Call.Factory calls;
        try {
            calls = Router.get(this).mediaCalls();
        } catch (RouteException e) {
            fail(e);
            return;
        }
        player = new ExoPlayer.Builder(this,
                new DefaultRenderersFactory(this).setEnableDecoderFallback(true),
                Sources.factory(calls, request.hls))
            // Keeps what was just played, so a short loop or a skip back does not download it again.
            .setLoadControl(new DefaultLoadControl.Builder().setBackBuffer((int) PlayerRequest.LOOP_LIMIT_MS, true).build())
            .setHandleAudioBecomingNoisy(true)
            .setSeekBackIncrementMs(SKIP_MS)
            .setSeekForwardIncrementMs(SKIP_MS)
            .setUsePlatformDiagnostics(false)
            .build();
        player.addListener(events);
        player.setVideoSurfaceView(surface);
        applySound();
        player.setMediaItem(Sources.item(request), positionMs);
        player.setPlayWhenReady(playNext);
        player.prepare();
        showState();
        showControls();
        tick();
    }

    private void stopPlayer() {
        main.removeCallbacksAndMessages(null);
        if (player == null) return;
        positionMs = position();
        player.removeListener(events);
        player.release();
        player = null;
        root.setKeepScreenOn(false);
    }

    private long position() {
        if (player == null) return positionMs;
        return player.getPlaybackState() == Player.STATE_ENDED ? 0 : player.getCurrentPosition();
    }

    private void fail(Exception cause) {
        failed = true;
        failure = FailureText.of(cause);
        stopPlayer();
        showState();
        showControls();
    }

    private void retry() {
        playNext = true;
        startPlayer();
        play.requestFocus();
    }

    private void togglePlay() {
        if (player != null) Util.handlePlayPauseButtonAction(player);
        showControls();
    }

    private void skip(boolean forward) {
        if (player != null) {
            if (forward) player.seekForward();
            else player.seekBack();
            showTime();
        }
        showControls();
    }

    /** A silent video takes no audio focus, so music from another app goes on. */
    private void applySound() {
        AudioAttributes movie = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build();
        player.setAudioAttributes(movie, !muted);
        player.setVolume(muted ? 0 : 1);
    }

    private final class Events implements Player.Listener {
        @Override
        public void onEvents(@NonNull Player p, @NonNull Player.Events e) {
            if (player == null) return;
            if (p.getPlaybackState() == Player.STATE_READY) everReady = true;
            if (p.getPlaybackState() == Player.STATE_ENDED && p.getPlayWhenReady() && request.loops(p.getDuration())) {
                p.seekTo(0);
                return;
            }
            showState();
            if (e.containsAny(Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED)) {
                if (p.isPlaying()) hideLater();
                else if (p.getPlaybackState() != Player.STATE_BUFFERING) showControls();
            }
        }

        @Override
        public void onVideoSizeChanged(@NonNull VideoSize size) {
            if (size.width > 0 && size.height > 0) fitVideo(Math.round(size.width * size.pixelWidthHeightRatio), size.height);
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException e) {
            fail(e);
        }
    }

    // Screen

    private void setUpWindow() {
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams p = getWindow().getAttributes();
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(p);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat system = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        system.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        system.hide(WindowInsetsCompat.Type.systemBars());
    }

    private void bindViews() {
        root = findViewById(R.id.player_root);
        frame = findViewById(R.id.player_frame);
        surface = findViewById(R.id.player_surface);
        bars = findViewById(R.id.player_bars);
        middle = findViewById(R.id.player_middle);
        bottom = findViewById(R.id.player_bottom);
        loading = findViewById(R.id.player_loading);
        error = findViewById(R.id.player_error);
        seek = findViewById(R.id.player_seek);
        elapsed = findViewById(R.id.player_elapsed);
        length = findViewById(R.id.player_length);
        play = button(R.id.player_play, Glyph.PLAY, 32, this::togglePlay);
        sound = button(R.id.player_sound, Glyph.SOUND, 24, this::toggleSound);
        button(R.id.player_close, Glyph.CLOSE, 24, this::finish);
        button(R.id.player_back, Glyph.BACK, 32, () -> skip(false));
        button(R.id.player_forward, Glyph.FORWARD, 32, () -> skip(true));

        TextView title = findViewById(R.id.player_title);
        title.setText(request.title);
        title.setVisibility(request.title.isEmpty() ? View.GONE : View.VISIBLE);
        title.setBackground(shape(10));
        bottom.setBackground(shape(10));
        View retry = findViewById(R.id.player_retry);
        retry.setBackground(touchable(shape(10)));
        retry.setOnClickListener(v -> retry());

        seek.setKeyProgressIncrement(5_000);
        seek.setOnSeekBarChangeListener(new Scrub());
        ViewCompat.setAccessibilityDelegate(seek, new AccessibilityDelegateCompat() {
            @Override
            public void onInitializeAccessibilityNodeInfo(@NonNull View host, @NonNull AccessibilityNodeInfoCompat info) {
                super.onInitializeAccessibilityNodeInfo(host, info);
                info.setStateDescription(Times.spoken(seek.getProgress(), locale()));
            }
        });

        ViewCompat.setOnApplyWindowInsetsListener(bars, (v, insets) -> {
            Insets i = Insets.max(
                insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.systemBars()),
                insets.getInsets(WindowInsetsCompat.Type.displayCutout()));
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return insets;
        });

        GestureDetector taps = new GestureDetector(this, new Taps());
        root.setOnTouchListener((v, e) -> taps.onTouchEvent(e));
    }

    private ImageButton button(int id, String glyph, int sizeDp, Runnable action) {
        ImageButton b = findViewById(id);
        b.setImageDrawable(new Glyph(getResources(), glyph, sizeDp, INK));
        b.setBackground(touchable(shape(32)));
        b.setOnClickListener(v -> action.run());
        return b;
    }

    private GradientDrawable shape(int radiusDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(SCRIM);
        d.setCornerRadius(radiusDp * getResources().getDisplayMetrics().density);
        return d;
    }

    /** Pressed: a light wash. Reached with a keyboard or remote: an outline. */
    private RippleDrawable touchable(GradientDrawable d) {
        int[][] states = {{android.R.attr.state_focused}, {}};
        d.setStroke(Math.round(2 * getResources().getDisplayMetrics().density),
            new ColorStateList(states, new int[] {INK, Color.TRANSPARENT}));
        return new RippleDrawable(ColorStateList.valueOf(0x40F3EDEA), d, null);
    }

    private void fitVideo(int width, int height) {
        if (width <= 0 || height <= 0) return;
        frame.setAspectRatio((float) width / height);
        setRequestedOrientation(PlayerRequest.orientation(width, height));
    }

    private void toggleSound() {
        muted = !muted;
        if (player != null) applySound();
        showState();
        showControls();
    }

    /** Draws everything except the running time from the player's state. */
    private void showState() {
        boolean waits = player != null && player.getPlaybackState() == Player.STATE_BUFFERING;
        main.removeCallbacks(showLoading);
        if (waits) main.postDelayed(showLoading, LOADING_AFTER_MS);
        else loading.setVisibility(View.GONE);

        boolean wasFailed = error.getVisibility() == View.VISIBLE;
        error.setVisibility(failed ? View.VISIBLE : View.GONE);
        if (failed && !wasFailed) {
            // Set after it is visible, so a screen reader announces it.
            TextView text = findViewById(R.id.player_error_text);
            text.setText("");
            text.setText(failure);
        }
        bottom.setVisibility(failed ? View.INVISIBLE : View.VISIBLE);

        boolean showsPlay = player == null || Util.shouldShowPlayButton(player);
        describe(play, showsPlay ? R.string.player_play : R.string.player_pause, showsPlay ? Glyph.PLAY : Glyph.PAUSE, 32);
        describe(sound, muted ? R.string.player_sound_on : R.string.player_sound_off, muted ? Glyph.MUTED : Glyph.SOUND, 24);
        root.setKeepScreenOn(player != null && !showsPlay);
        showTime();
    }

    private void describe(ImageButton b, int label, String glyph, int sizeDp) {
        String text = getString(label);
        if (glyph.equals(b.getTag()) && text.contentEquals(b.getContentDescription())) return;
        b.setTag(glyph);
        b.setContentDescription(text);
        b.setImageDrawable(new Glyph(getResources(), glyph, sizeDp, INK));
    }

    private void tick() {
        showTime();
        main.postDelayed(tick, TICK_MS);
    }

    private void showTime() {
        if (player == null || dragging) return;
        long total = Math.max(0, player.getDuration());
        seek.setEnabled(total > 0 && player.isCurrentMediaItemSeekable());
        seek.setMax((int) Math.min(Integer.MAX_VALUE, total));
        seek.setProgress((int) Math.min(total, player.getCurrentPosition()));
        seek.setSecondaryProgress((int) Math.min(total, player.getBufferedPosition()));
        setText(elapsed, Times.clock(player.getCurrentPosition(), locale()));
        if (setText(length, total > 0 ? Times.clock(total, locale()) : "")) {
            length.setContentDescription(total > 0 ? Times.spoken(total, locale()) : null);
        }
    }

    private static boolean setText(TextView view, String text) {
        if (text.contentEquals(view.getText())) return false;
        view.setText(text);
        return true;
    }

    private Locale locale() {
        return getResources().getConfiguration().getLocales().get(0);
    }

    private boolean controlsShown() {
        return bars.getVisibility() == View.VISIBLE;
    }

    private void showControls() {
        bars.setVisibility(View.VISIBLE);
        middle.setVisibility(failed ? View.GONE : View.VISIBLE);
        hideLater();
    }

    private void hideLater() {
        main.removeCallbacks(hide);
        if (player == null || !player.isPlaying() || dragging || accessibility.isTouchExplorationEnabled()) return;
        int wait = HIDE_MS;
        if (Build.VERSION.SDK_INT >= 29) {
            wait = accessibility.getRecommendedTimeoutMillis(HIDE_MS, AccessibilityManager.FLAG_CONTENT_CONTROLS);
        }
        main.postDelayed(hide, wait);
    }

    private void hideControls() {
        bars.setVisibility(View.INVISIBLE);
        middle.setVisibility(View.INVISIBLE);
    }

    /** A first key press only brings the controls back, so nothing unseen is pressed. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int key = event.getKeyCode();
        if (request == null || KeyEvent.isModifierKey(key)) return super.dispatchKeyEvent(event);
        boolean moves = key == KeyEvent.KEYCODE_TAB || key == KeyEvent.KEYCODE_SPACE || key == KeyEvent.KEYCODE_ENTER
            || (key >= KeyEvent.KEYCODE_DPAD_UP && key <= KeyEvent.KEYCODE_DPAD_CENTER);
        if (moves && event.getAction() == KeyEvent.ACTION_DOWN) {
            boolean shown = controlsShown();
            showControls();
            if (!shown) {
                play.requestFocus();
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public boolean onKeyDown(int key, KeyEvent event) {
        switch (key) {
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_HEADSETHOOK:
                togglePlay();
                return true;
            case KeyEvent.KEYCODE_MEDIA_PLAY:
                if (player != null) Util.handlePlayButtonAction(player);
                return true;
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_STOP:
                if (player != null) player.pause();
                return true;
            default:
                return super.onKeyDown(key, event);
        }
    }

    private final class Taps extends GestureDetector.SimpleOnGestureListener {
        @Override
        public boolean onDown(@NonNull MotionEvent e) {
            return true;
        }

        @Override
        public boolean onSingleTapConfirmed(@NonNull MotionEvent e) {
            if (controlsShown() && player != null && player.isPlaying() && !accessibility.isTouchExplorationEnabled()) hideControls();
            else showControls();
            return true;
        }

        @Override
        public boolean onDoubleTap(@NonNull MotionEvent e) {
            float third = root.getWidth() / 3f;
            if (e.getX() < third) skip(false);
            else if (e.getX() > 2 * third) skip(true);
            else togglePlay();
            return true;
        }
    }

    private final class Scrub implements SeekBar.OnSeekBarChangeListener {
        @Override
        public void onStartTrackingTouch(SeekBar bar) {
            dragging = true;
            main.removeCallbacks(hide);
        }

        @Override
        public void onProgressChanged(SeekBar bar, int progress, boolean fromUser) {
            if (!fromUser) return;
            setText(elapsed, Times.clock(progress, locale()));
            // A keyboard or a screen reader moves the bar without a drag.
            if (!dragging && player != null) {
                player.seekTo(progress);
                showControls();
            }
        }

        @Override
        public void onStopTrackingTouch(SeekBar bar) {
            dragging = false;
            if (player != null) player.seekTo(bar.getProgress());
            showControls();
        }
    }
}
