import { fetchEpisodes, getNewEpisodes } from "./rss";
import { parseMatchupEpisodes } from "./episode-parser";
import {
  getValidAccessToken,
  searchTrack,
  searchPodcastEpisode,
  addToPlaylist,
} from "./spotify";
import { getSyncState, setSyncState } from "./store";
import { enrichSongMatchups } from "./ai-enrichment";
import { SongMatchup, SyncResult } from "./types";

/** Callback to report progress during sync */
export type ProgressCallback = (message: string) => void;

const noop: ProgressCallback = () => {};

/**
 * Processes a single matchup episode:
 *  1. Search Spotify for Song A
 *  2. Search Spotify for Song B
 *  3. Search Spotify for the podcast episode
 *  4. Return the URIs to add to the playlist
 */
async function processMatchup(
  matchup: SongMatchup,
  accessToken: string,
  onProgress: ProgressCallback
): Promise<{ uris: string[]; errors: string[] }> {
  const uris: string[] = [];
  const errors: string[] = [];
  const label = `"${matchup.songA.title}" vs. "${matchup.songB.title}"`;

  // Search for Song A
  try {
    const query = matchup.songA.artist
      ? `${matchup.songA.title} by ${matchup.songA.artist}`
      : matchup.songA.title;
    onProgress(`  Searching: ${query}`);
    const songAUri = await searchTrack(matchup.songA, accessToken);
    if (songAUri) {
      uris.push(songAUri);
      onProgress(`  Found: ${query}`);
    } else {
      const msg = `Could not find track: "${matchup.songA.title}"${matchup.songA.artist ? ` by ${matchup.songA.artist}` : ""}`;
      errors.push(msg);
      onProgress(`  MISS: ${msg}`);
    }
  } catch (err) {
    const msg = `Error searching for "${matchup.songA.title}": ${err}`;
    errors.push(msg);
    onProgress(`  ERROR: ${msg}`);
  }

  // Search for Song B
  try {
    const query = matchup.songB.artist
      ? `${matchup.songB.title} by ${matchup.songB.artist}`
      : matchup.songB.title;
    onProgress(`  Searching: ${query}`);
    const songBUri = await searchTrack(matchup.songB, accessToken);
    if (songBUri) {
      uris.push(songBUri);
      onProgress(`  Found: ${query}`);
    } else {
      const msg = `Could not find track: "${matchup.songB.title}"${matchup.songB.artist ? ` by ${matchup.songB.artist}` : ""}`;
      errors.push(msg);
      onProgress(`  MISS: ${msg}`);
    }
  } catch (err) {
    const msg = `Error searching for "${matchup.songB.title}": ${err}`;
    errors.push(msg);
    onProgress(`  ERROR: ${msg}`);
  }

  // Search for the podcast episode
  try {
    onProgress(`  Searching podcast episode: ${label}`);
    const episodeUri = await searchPodcastEpisode(
      matchup.episode.title,
      accessToken
    );
    if (episodeUri) {
      uris.push(episodeUri);
      onProgress(`  Found podcast episode`);
    } else {
      const msg = `Could not find podcast episode: "${matchup.episode.title}"`;
      errors.push(msg);
      onProgress(`  MISS: ${msg}`);
    }
  } catch (err) {
    const msg = `Error searching for podcast episode "${matchup.episode.title}": ${err}`;
    errors.push(msg);
    onProgress(`  ERROR: ${msg}`);
  }

  return { uris, errors };
}

/** Options for controlling sync behavior */
export interface SyncOptions {
  onProgress?: ProgressCallback;
  /** Maximum number of matchup episodes to process. Omit for no limit. */
  maxEpisodes?: number;
}

/**
 * Main sync function. Fetches RSS, finds new matchup episodes,
 * searches Spotify, and adds tracks to the playlist.
 *
 * Pass an onProgress callback to receive live status updates.
 * Pass maxEpisodes to cap how many matchups are processed per run.
 */
export async function syncPlaylist(
  options: SyncOptions = {}
): Promise<SyncResult> {
  const onProgress = options.onProgress ?? noop;
  const maxEpisodes = options.maxEpisodes;
  const result: SyncResult = {
    newEpisodesProcessed: 0,
    tracksAdded: 0,
    errors: [],
  };

  try {
    // 1. Get current sync state
    onProgress("Reading sync state...");
    const syncState = await getSyncState();
    console.log("[sync] Current state:", syncState);

    // 2. Fetch all episodes from RSS
    onProgress("Fetching RSS feed...");
    const allEpisodes = await fetchEpisodes();
    onProgress(`Fetched ${allEpisodes.length} total episodes from RSS`);
    console.log(`[sync] Fetched ${allEpisodes.length} episodes from RSS`);

    // 3. Filter to only new episodes since last sync
    const newEpisodes = getNewEpisodes(allEpisodes, syncState.lastSyncedGuid);
    onProgress(`${newEpisodes.length} new episodes since last sync`);
    console.log(`[sync] ${newEpisodes.length} new episodes to process`);

    if (newEpisodes.length === 0) {
      onProgress("Nothing new to sync!");
      return result;
    }

    // 4. Parse only matchup episodes (skip bonus/special)
    const allMatchups = parseMatchupEpisodes(newEpisodes);
    onProgress(
      `${allMatchups.length} matchup episodes found (${newEpisodes.length - allMatchups.length} bonus/special skipped)`
    );
    console.log(
      `[sync] ${allMatchups.length} matchups, ${newEpisodes.length - allMatchups.length} skipped`
    );

    if (allMatchups.length === 0) {
      const lastEp = newEpisodes[newEpisodes.length - 1];
      await setSyncState({
        ...syncState,
        lastSyncedGuid: lastEp.guid,
        lastSyncedAt: new Date().toISOString(),
      });
      onProgress("No new matchup episodes to process");
      return result;
    }

    // Apply episode cap if set
    const matchups =
      maxEpisodes && maxEpisodes < allMatchups.length
        ? allMatchups.slice(0, maxEpisodes)
        : allMatchups;

    if (maxEpisodes && maxEpisodes < allMatchups.length) {
      onProgress(
        `Capped to ${maxEpisodes} of ${allMatchups.length} matchup episodes`
      );
      console.log(
        `[sync] Capped to ${maxEpisodes} of ${allMatchups.length} matchups`
      );
    }

    // 5. Batch-enrich all matchups with AI in a single call
    onProgress(
      `Enriching ${matchups.length} matchup(s) with AI...`
    );
    const enrichedMatchups = await enrichSongMatchups(matchups);
    onProgress("AI enrichment complete");

    // 6. Get a valid Spotify access token
    onProgress("Authenticating with Spotify...");
    const accessToken = await getValidAccessToken();

    // 7. Process each matchup and collect URIs
    const allUris: string[] = [];

    for (let i = 0; i < enrichedMatchups.length; i++) {
      const matchup = enrichedMatchups[i];
      const progress = `[${i + 1}/${matchups.length}]`;
      const label = `"${matchup.songA.title}" vs. "${matchup.songB.title}"`;
      onProgress(`${progress} Processing: ${label}`);
      console.log(`[sync] ${progress} ${label}`);

      const { uris, errors } = await processMatchup(
        matchup,
        accessToken,
        onProgress
      );
      allUris.push(...uris);
      result.errors.push(...errors);
      result.newEpisodesProcessed++;
    }

    // 8. Add all URIs to the playlist
    if (allUris.length > 0) {
      onProgress(`Adding ${allUris.length} items to playlist...`);
      console.log(`[sync] Adding ${allUris.length} URIs to playlist`);
      await addToPlaylist(allUris, accessToken);
      result.tracksAdded = allUris.length;
      onProgress(`Added ${allUris.length} items to playlist!`);
    }

    // 9. Update sync state — advance cursor to the last processed matchup's episode
    const lastProcessedEp = matchups[matchups.length - 1].episode;
    await setSyncState({
      lastSyncedGuid: lastProcessedEp.guid,
      lastSyncedAt: new Date().toISOString(),
      totalEpisodesSynced:
        syncState.totalEpisodesSynced + result.newEpisodesProcessed,
    });

    onProgress(
      `Sync complete! ${result.newEpisodesProcessed} episodes, ${result.tracksAdded} tracks added.`
    );
    console.log(
      `[sync] Done: ${result.newEpisodesProcessed} episodes, ${result.tracksAdded} tracks, ${result.errors.length} errors`
    );
  } catch (err) {
    const msg = `Sync failed: ${err}`;
    result.errors.push(msg);
    onProgress(msg);
    console.error("[sync]", msg);
  }

  return result;
}
