export interface PlayerPlugin {
	/** Full-screen native player on the router's client. Resolves when closed. Rejects NOT_ON_ROUTE or PLAYBACK. */
	play(o: { url: string; type: 'mp4' | 'hls'; title: string; w: number; h: number; loop: boolean; muted: boolean }): Promise<{ positionMs: number }>;
}
