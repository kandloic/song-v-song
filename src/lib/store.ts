import { Redis } from "@upstash/redis";
import { SongInfo, SpotifyTokens, SyncState } from "./types";

const TOKENS_KEY = "spotify_tokens";
const SYNC_STATE_KEY = "sync_state";
const ENRICHMENT_PREFIX = "enrichment:";

function getRedis(): Redis {
  return new Redis({
    url: process.env.KV_REST_API_URL!,
    token: process.env.KV_REST_API_TOKEN!,
  });
}

// ---------------------------------------------------------------------------
// Spotify tokens
// ---------------------------------------------------------------------------

export async function getTokens(): Promise<SpotifyTokens | null> {
  const redis = getRedis();
  const data = await redis.get<SpotifyTokens>(TOKENS_KEY);
  return data ?? null;
}

export async function setTokens(tokens: SpotifyTokens): Promise<void> {
  const redis = getRedis();
  await redis.set(TOKENS_KEY, tokens);
}

export async function hasTokens(): Promise<boolean> {
  const tokens = await getTokens();
  return tokens !== null;
}

// ---------------------------------------------------------------------------
// Sync state
// ---------------------------------------------------------------------------

const DEFAULT_SYNC_STATE: SyncState = {
  lastSyncedGuid: null,
  lastSyncedAt: null,
  totalEpisodesSynced: 0,
};

export async function getSyncState(): Promise<SyncState> {
  const redis = getRedis();
  const data = await redis.get<SyncState>(SYNC_STATE_KEY);
  return data ?? DEFAULT_SYNC_STATE;
}

export async function setSyncState(state: SyncState): Promise<void> {
  const redis = getRedis();
  await redis.set(SYNC_STATE_KEY, state);
}

// ---------------------------------------------------------------------------
// AI enrichment cache
// ---------------------------------------------------------------------------

export interface CachedEnrichment {
  songA: SongInfo;
  songB: SongInfo;
}

export async function getCachedEnrichment(
  episodeGuid: string
): Promise<CachedEnrichment | null> {
  const redis = getRedis();
  const data = await redis.get<CachedEnrichment>(
    `${ENRICHMENT_PREFIX}${episodeGuid}`
  );
  return data ?? null;
}

export async function setCachedEnrichment(
  episodeGuid: string,
  data: CachedEnrichment
): Promise<void> {
  const redis = getRedis();
  await redis.set(`${ENRICHMENT_PREFIX}${episodeGuid}`, data);
}

export async function getCachedEnrichments(
  episodeGuids: string[]
): Promise<Map<string, CachedEnrichment>> {
  if (episodeGuids.length === 0) return new Map();

  const redis = getRedis();
  const keys = episodeGuids.map((guid) => `${ENRICHMENT_PREFIX}${guid}`);
  const values = await redis.mget<(CachedEnrichment | null)[]>(...keys);

  const results = new Map<string, CachedEnrichment>();
  for (let i = 0; i < episodeGuids.length; i++) {
    const val = values[i];
    if (val) {
      results.set(episodeGuids[i], val);
    }
  }
  return results;
}
