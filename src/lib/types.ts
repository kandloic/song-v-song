/** A raw episode parsed from the RSS feed */
export interface RSSEpisode {
  guid: string;
  title: string;
  description: string;
  pubDate: string;
  episodeNumber?: number;
}

/** A song extracted from an episode title */
export interface SongInfo {
  title: string;
  artist?: string;
  year?: number;
}

/** A parsed "vs." episode with both songs identified */
export interface SongMatchup {
  episode: RSSEpisode;
  songA: SongInfo;
  songB: SongInfo;
}

/** Result of searching Spotify for a song matchup */
export interface SpotifyMatchResult {
  matchup: SongMatchup;
  songATrackUri: string | null;
  songBTrackUri: string | null;
  podcastEpisodeUri: string | null;
}

/** Persisted sync state stored in Redis */
export interface SyncState {
  lastSyncedGuid: string | null;
  lastSyncedAt: string | null;
  totalEpisodesSynced: number;
}

/** Spotify token pair stored in Redis */
export interface SpotifyTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

/** Summary returned after a sync operation */
export interface SyncResult {
  newEpisodesProcessed: number;
  tracksAdded: number;
  errors: string[];
}
