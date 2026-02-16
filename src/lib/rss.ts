import Parser from "rss-parser";
import { RSSEpisode } from "./types";

const RSS_FEED_URL = "https://rss.art19.com/song-vs-song";

const parser = new Parser<
  Record<string, unknown>,
  { "itunes:episode"?: string }
>({
  customFields: {
    item: ["itunes:episode"],
  },
});

/**
 * Fetches and parses the Song vs. Song RSS feed.
 * Returns episodes sorted by publish date ascending (oldest first).
 */
export async function fetchEpisodes(): Promise<RSSEpisode[]> {
  const feed = await parser.parseURL(RSS_FEED_URL);

  const episodes: RSSEpisode[] = (feed.items ?? []).map((item) => ({
    guid: item.guid ?? item.link ?? item.title ?? "",
    title: item.title ?? "",
    description: item.contentSnippet ?? item.content ?? "",
    pubDate: item.pubDate ?? "",
    episodeNumber: item["itunes:episode"]
      ? parseInt(item["itunes:episode"], 10)
      : undefined,
  }));

  // Sort oldest-first for chronological playlist ordering
  episodes.sort(
    (a, b) => new Date(a.pubDate).getTime() - new Date(b.pubDate).getTime()
  );

  return episodes;
}

/**
 * Returns only episodes published after the given GUID.
 * If lastGuid is null, returns all episodes (initial sync).
 */
export function getNewEpisodes(
  episodes: RSSEpisode[],
  lastSyncedGuid: string | null
): RSSEpisode[] {
  if (!lastSyncedGuid) {
    return episodes;
  }

  const lastIndex = episodes.findIndex((ep) => ep.guid === lastSyncedGuid);
  if (lastIndex === -1) {
    // GUID not found — return all episodes to be safe
    return episodes;
  }

  return episodes.slice(lastIndex + 1);
}
