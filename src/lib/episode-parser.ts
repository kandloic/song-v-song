import { RSSEpisode, SongInfo, SongMatchup } from "./types";

/**
 * Regex to extract two quoted song titles (and optional artist attributions)
 * from episode titles like:
 *   163: "Good Vibrations" vs. "A Day in the Life"
 *   110: "Come on Eileen" (by Save Ferris) vs. "Take on Me" (by Reel Big Fish)
 *   162: "sports car" vs. "Fame is a Gun"  (w/Andrew Unterberger!)
 *
 * Captures:
 *   [1] Song A title
 *   [2] Song A artist (optional, from "(by Artist)" after Song A)
 *   [3] Song B title
 *   [4] Song B artist (optional, from "(by Artist)" after Song B)
 */
const VS_SPLIT_REGEX =
  /"([^"]+)"\s*(?:\((?:by\s+)?([^)]*)\))?\s*vs\.?\s*"([^"]+)"\s*(?:\((?:by\s+)?([^)]*)\))?/i;

/**
 * Attempts to extract artist names from the episode description.
 * The description usually mentions artist names near the song titles.
 * Returns a map of song title -> likely artist name.
 */
function extractArtistsFromDescription(
  description: string,
  songATitle: string,
  songBTitle: string
): { artistA?: string; artistB?: string } {
  // Common patterns in descriptions:
  //   "Song A" by Artist A or "Song B" by Artist B
  //   Artist A's "Song A" or Artist B's "Song B"
  const result: { artistA?: string; artistB?: string } = {};

  // Pattern: Artist's "Song Title"
  const possessivePattern = /([A-Z][A-Za-z\s&.]+?)(?:'s|'s)\s*"([^"]+)"/g;
  let match;
  while ((match = possessivePattern.exec(description)) !== null) {
    const artist = match[1].trim();
    const song = match[2].trim();
    if (song.toLowerCase() === songATitle.toLowerCase()) {
      result.artistA = artist;
    } else if (song.toLowerCase() === songBTitle.toLowerCase()) {
      result.artistB = artist;
    }
  }

  // Pattern: "Song Title" by Artist
  const byPattern = /"([^"]+)"\s+by\s+([A-Z][A-Za-z\s&.']+?)(?:\s+(?:or|vs|and|,|\.|!|\?))/gi;
  while ((match = byPattern.exec(description)) !== null) {
    const song = match[1].trim();
    const artist = match[2].trim();
    if (song.toLowerCase() === songATitle.toLowerCase() && !result.artistA) {
      result.artistA = artist;
    } else if (
      song.toLowerCase() === songBTitle.toLowerCase() &&
      !result.artistB
    ) {
      result.artistB = artist;
    }
  }

  return result;
}

/**
 * Parses an episode title and returns a SongMatchup if it follows the
 * "Song A" vs. "Song B" format. Returns null for bonus/special episodes.
 */
export function parseEpisode(episode: RSSEpisode): SongMatchup | null {
  const match = VS_SPLIT_REGEX.exec(episode.title);
  if (!match) {
    return null;
  }

  const songATitle = match[1].trim();
  const songAArtistFromTitle = match[2]?.trim() || undefined;
  const songBTitle = match[3].trim();
  const songBArtistFromTitle = match[4]?.trim() || undefined;

  // Try to get artists from description if not in title
  const descArtists = extractArtistsFromDescription(
    episode.description,
    songATitle,
    songBTitle
  );

  const songA: SongInfo = {
    title: songATitle,
    artist: songAArtistFromTitle || descArtists.artistA,
  };

  const songB: SongInfo = {
    title: songBTitle,
    artist: songBArtistFromTitle || descArtists.artistB,
  };

  return {
    episode,
    songA,
    songB,
  };
}

/**
 * Filters a list of episodes to only those with "vs." matchups
 * and returns the parsed matchup data.
 */
export function parseMatchupEpisodes(episodes: RSSEpisode[]): SongMatchup[] {
  const matchups: SongMatchup[] = [];

  for (const ep of episodes) {
    const matchup = parseEpisode(ep);
    if (matchup) {
      matchups.push(matchup);
    }
  }

  return matchups;
}
