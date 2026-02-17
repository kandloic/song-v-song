import { SongInfo, SpotifyTokens } from "./types";
import { getTokens, setTokens } from "./store";

const SPOTIFY_API = "https://api.spotify.com/v1";
const SPOTIFY_ACCOUNTS = "https://accounts.spotify.com";
const SONG_VS_SONG_SHOW_NAME = "Song Vs. Song";

function getClientId(): string {
  const id = process.env.SPOTIFY_CLIENT_ID;
  if (!id) throw new Error("SPOTIFY_CLIENT_ID is not set");
  return id;
}

function getClientSecret(): string {
  const secret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!secret) throw new Error("SPOTIFY_CLIENT_SECRET is not set");
  return secret;
}

function getRedirectUri(): string {
  const uri = process.env.SPOTIFY_REDIRECT_URI;
  if (!uri) throw new Error("SPOTIFY_REDIRECT_URI is not set");
  return uri;
}

function getPlaylistId(): string {
  const id = process.env.SPOTIFY_PLAYLIST_ID;
  if (!id) throw new Error("SPOTIFY_PLAYLIST_ID is not set");
  return id;
}

// ---------------------------------------------------------------------------
// OAuth helpers
// ---------------------------------------------------------------------------

const SCOPES = [
  "playlist-modify-public",
  "playlist-modify-private",
  "playlist-read-private",
].join(" ");

/** Returns the Spotify authorize URL for the user to log in. */
export function getAuthorizeUrl(state: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: getClientId(),
    scope: SCOPES,
    redirect_uri: getRedirectUri(),
    state,
  });
  return `${SPOTIFY_ACCOUNTS}/authorize?${params.toString()}`;
}

/** Exchanges an authorization code for access + refresh tokens. */
export async function exchangeCode(code: string): Promise<SpotifyTokens> {
  const res = await fetch(`${SPOTIFY_ACCOUNTS}/api/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${getClientId()}:${getClientSecret()}`).toString("base64")}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: getRedirectUri(),
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed: ${res.status} ${text}`);
  }

  const data = await res.json();
  const tokens: SpotifyTokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };

  await setTokens(tokens);
  return tokens;
}

/** Refreshes the access token using the stored refresh token. */
async function refreshAccessToken(
  refreshToken: string
): Promise<SpotifyTokens> {
  const res = await fetch(`${SPOTIFY_ACCOUNTS}/api/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(`${getClientId()}:${getClientSecret()}`).toString("base64")}`,
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token refresh failed: ${res.status} ${text}`);
  }

  const data = await res.json();
  const tokens: SpotifyTokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
  };

  await setTokens(tokens);
  return tokens;
}

/**
 * Gets a valid access token, refreshing if needed.
 * Exported so callers can verify auth is available before starting long operations.
 */
export async function getValidAccessToken(): Promise<string> {
  const tokens = await getTokens();
  if (!tokens) {
    throw new Error("No Spotify tokens found. Please authenticate first.");
  }

  // Refresh if expiring within 60 seconds
  if (Date.now() > tokens.expiresAt - 60_000) {
    const refreshed = await refreshAccessToken(tokens.refreshToken);
    return refreshed.accessToken;
  }

  return tokens.accessToken;
}

/**
 * Force-refreshes the access token regardless of expiry.
 * Used to recover from unexpected 401 responses.
 */
async function forceRefreshToken(): Promise<string> {
  const tokens = await getTokens();
  if (!tokens) {
    throw new Error("No Spotify tokens found. Please authenticate first.");
  }
  const refreshed = await refreshAccessToken(tokens.refreshToken);
  return refreshed.accessToken;
}

// ---------------------------------------------------------------------------
// Spotify API helpers (self-managing auth with auto-retry on 401)
// ---------------------------------------------------------------------------

async function spotifyGet(
  path: string
): Promise<Record<string, unknown>> {
  let accessToken = await getValidAccessToken();

  let res = await fetch(`${SPOTIFY_API}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  // Auto-retry once on 401 with a fresh token
  if (res.status === 401) {
    accessToken = await forceRefreshToken();
    res = await fetch(`${SPOTIFY_API}${path}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Spotify GET ${path} failed: ${res.status} ${text}`);
  }
  return res.json();
}

async function spotifyPost(
  path: string,
  body: unknown
): Promise<Record<string, unknown>> {
  let accessToken = await getValidAccessToken();

  let res = await fetch(`${SPOTIFY_API}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  // Auto-retry once on 401 with a fresh token
  if (res.status === 401) {
    accessToken = await forceRefreshToken();
    res = await fetch(`${SPOTIFY_API}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Spotify POST ${path} failed: ${res.status} ${text}`);
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Track search
// ---------------------------------------------------------------------------

/**
 * Searches Spotify for a track matching the given song info.
 * Returns the track URI or null if not found.
 */
export async function searchTrack(
  song: SongInfo
): Promise<string | null> {
  // Build search query
  let query = `track:"${song.title}"`;
  if (song.artist) {
    query += ` artist:"${song.artist}"`;
  }
  if (song.year) {
    query += ` year:${song.year}`;
  }

  const params = new URLSearchParams({
    q: query,
    type: "track",
    limit: "5",
  });

  const data = await spotifyGet(`/search?${params.toString()}`);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tracks = (data as any)?.tracks?.items;
  if (!tracks || tracks.length === 0) {
    // Retry with just the song title if artist search returned nothing
    if (song.artist) {
      const fallbackParams = new URLSearchParams({
        q: song.title,
        type: "track",
        limit: "5",
      });
      const fallbackData = await spotifyGet(
        `/search?${fallbackParams.toString()}`
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fallbackTracks = (fallbackData as any)?.tracks?.items;
      if (fallbackTracks && fallbackTracks.length > 0) {
        return fallbackTracks[0].uri;
      }
    }
    return null;
  }

  return tracks[0].uri;
}

// ---------------------------------------------------------------------------
// Podcast episode search
// ---------------------------------------------------------------------------

/**
 * Searches Spotify for a Song vs. Song podcast episode by title.
 * Returns the episode URI or null if not found.
 */
export async function searchPodcastEpisode(
  episodeTitle: string
): Promise<string | null> {
  const params = new URLSearchParams({
    q: `${SONG_VS_SONG_SHOW_NAME} ${episodeTitle}`,
    type: "episode",
    limit: "5",
  });

  const data = await spotifyGet(`/search?${params.toString()}`);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const episodes = (data as any)?.episodes?.items;
  if (!episodes || episodes.length === 0) {
    return null;
  }

  // Try to find exact match by checking show name
  for (const ep of episodes) {
    if (
      ep.show?.name?.toLowerCase().includes("song vs") ||
      ep.show?.name?.toLowerCase().includes("song vs.")
    ) {
      return ep.uri;
    }
  }

  // Fall back to first result
  return episodes[0].uri;
}

// ---------------------------------------------------------------------------
// Playlist management
// ---------------------------------------------------------------------------

/**
 * Gets the current track/episode URIs in the playlist.
 */
export async function getPlaylistItems(): Promise<string[]> {
  const playlistId = getPlaylistId();
  const uris: string[] = [];
  let offset = 0;
  const limit = 100;

  // Paginate through all items
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const params = new URLSearchParams({
      fields: "items(track(uri)),total",
      limit: limit.toString(),
      offset: offset.toString(),
    });

    const data = await spotifyGet(
      `/playlists/${playlistId}/tracks?${params.toString()}`
    );

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const items = (data as any)?.items;
    if (!items || items.length === 0) break;

    for (const item of items) {
      if (item.track?.uri) {
        uris.push(item.track.uri);
      }
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (items.length < limit || uris.length >= (data as any)?.total) break;
    offset += limit;
  }

  return uris;
}

/**
 * Adds URIs to the end of the playlist.
 * Spotify allows max 100 URIs per request, so we batch.
 */
export async function addToPlaylist(
  uris: string[]
): Promise<void> {
  const playlistId = getPlaylistId();
  const batchSize = 100;

  for (let i = 0; i < uris.length; i += batchSize) {
    const batch = uris.slice(i, i + batchSize);
    await spotifyPost(`/playlists/${playlistId}/tracks`, {
      uris: batch,
    });
  }
}
