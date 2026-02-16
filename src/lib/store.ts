import { Redis } from "@upstash/redis";
import { SpotifyTokens, SyncState } from "./types";

const TOKENS_KEY = "spotify_tokens";
const SYNC_STATE_KEY = "sync_state";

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
