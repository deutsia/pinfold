package com.deutsia.pinfold.media;

import android.net.Uri;

import androidx.media3.common.MediaItem;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.drm.DrmSessionManager;
import androidx.media3.exoplayer.drm.DrmSessionManagerProvider;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.extractor.ExtractorsFactory;
import androidx.media3.extractor.mp4.FragmentedMp4Extractor;
import androidx.media3.extractor.mp4.Mp4Extractor;
import androidx.media3.extractor.Extractor;
import androidx.media3.extractor.text.SubtitleParser;

import okhttp3.Call;

/** Every byte of a video, playlists and keys included, is asked for through the one factory given here. */
@UnstableApi
final class Sources {
    /** Media3's default provider would fetch licences with a client of its own. */
    private static final DrmSessionManagerProvider NO_DRM = item -> DrmSessionManager.DRM_UNSUPPORTED;

    private Sources() {}

    static MediaSource.Factory factory(Call.Factory router, boolean hls) {
        DataSource.Factory data = new OkHttpDataSource.Factory(new MediaCalls(router));
        if (hls) {
            return new HlsMediaSource.Factory(data)
                .setDrmSessionManagerProvider(NO_DRM)
                .setLoadErrorHandlingPolicy(new RetryPolicy());
        }
        ExtractorsFactory mp4 = () -> new Extractor[] {
            new Mp4Extractor(SubtitleParser.Factory.UNSUPPORTED),
            new FragmentedMp4Extractor(SubtitleParser.Factory.UNSUPPORTED),
        };
        return new ProgressiveMediaSource.Factory(data, mp4)
            .setDrmSessionManagerProvider(NO_DRM)
            .setLoadErrorHandlingPolicy(new RetryPolicy());
    }

    static MediaItem item(PlayerRequest request) {
        return MediaItem.fromUri(Uri.parse(request.url));
    }
}
