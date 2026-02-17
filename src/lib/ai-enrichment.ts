import { generateText, Output } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { SongMatchup } from "./types";
import {
  CachedEnrichment,
  getCachedEnrichments,
  setCachedEnrichment,
} from "./store";

/** How many matchups to send per API call */
const CHUNK_SIZE = 10;

const enrichedItemSchema = z.object({
  episodeTitle: z
    .string()
    .describe("The episode title, echoed back for correlation"),
  songA: z.object({
    title: z.string().describe("Corrected or confirmed song title"),
    artist: z.string().describe("Primary artist or band name"),
    year: z
      .number()
      .nullable()
      .describe("Release year if known, null otherwise"),
  }),
  songB: z.object({
    title: z.string().describe("Corrected or confirmed song title"),
    artist: z.string().describe("Primary artist or band name"),
    year: z
      .number()
      .nullable()
      .describe("Release year if known, null otherwise"),
  }),
});

type EnrichedItem = z.infer<typeof enrichedItemSchema>;

const SYSTEM_PROMPT = `You are a music expert helping identify songs discussed on the "Song vs. Song" podcast. Each episode pits two well-known songs against each other.

You will receive a numbered list of episodes. For EACH episode, identify the EXACT song and primary artist for both songs.

Use all available context clues:
- Genre or era references in the description (e.g. "R&B mega-hits of the 2000s")
- Artist names mentioned anywhere in the description
- Your own music knowledge to disambiguate common or short titles

Important rules:
- Return the canonical song title as it appears on the official release (e.g. "Yeah!" not "Yeah" or "YEAH RIGHT")
- For the artist field, use the primary/most recognized artist (e.g. "Usher" not "Usher featuring Lil Jon & Ludacris")
- Only include the release year if you are confident about it
- Return results in the SAME ORDER as the input list
- Echo back the episode title exactly as given for correlation`;

/**
 * Enriches a single chunk of matchups via one AI call.
 * Returns a Map of episode title -> enriched item.
 */
async function enrichChunk(
  chunk: SongMatchup[]
): Promise<Map<string, EnrichedItem>> {
  const episodeEntries = chunk
    .map((m, i) => {
      const songAHint = m.songA.artist
        ? ` (regex-extracted artist: ${m.songA.artist})`
        : "";
      const songBHint = m.songB.artist
        ? ` (regex-extracted artist: ${m.songB.artist})`
        : "";
      return [
        `--- Episode ${i + 1} ---`,
        `Title: ${m.episode.title}`,
        `Description: ${m.episode.description}`,
        `  Song A: "${m.songA.title}"${songAHint}`,
        `  Song B: "${m.songB.title}"${songBHint}`,
      ].join("\n");
    })
    .join("\n\n");

  const userPrompt = [
    `Identify the correct artist (and release year if known) for each song in the following ${chunk.length} episode(s):`,
    ``,
    episodeEntries,
  ].join("\n");

  const { output } = await generateText({
    model: openai("gpt-4o-mini"),
    output: Output.array({ element: enrichedItemSchema }),
    system: SYSTEM_PROMPT,
    prompt: userPrompt,
  });

  const results = new Map<string, EnrichedItem>();
  if (output) {
    for (const item of output as EnrichedItem[]) {
      results.set(item.episodeTitle, item);
    }
  }
  return results;
}

/**
 * Converts an AI enrichment result to the format used by SongMatchup / cache.
 */
function toSongInfo(song: { title: string; artist: string; year: number | null }) {
  return {
    title: song.title,
    artist: song.artist,
    year: song.year ?? undefined,
  };
}

/**
 * Uses AI to enrich a batch of song matchups with artist names and release years.
 * Checks Redis cache first and only sends uncached matchups to the AI.
 * Caches new results after each chunk.
 *
 * @param onProgress optional callback for reporting chunk progress
 */
export async function enrichSongMatchups(
  matchups: SongMatchup[],
  onProgress?: (message: string) => void
): Promise<SongMatchup[]> {
  if (matchups.length === 0) return matchups;

  // 1. Check cache for all matchups in a single batch read
  const guids = matchups.map((m) => m.episode.guid);
  const cached = await getCachedEnrichments(guids);

  const uncached = matchups.filter((m) => !cached.has(m.episode.guid));

  onProgress?.(
    `  ${cached.size} cached, ${uncached.length} need AI enrichment`
  );

  // 2. AI-enrich only the uncached matchups in chunks
  const aiResults = new Map<string, EnrichedItem>();

  if (uncached.length > 0) {
    const totalChunks = Math.ceil(uncached.length / CHUNK_SIZE);

    for (let c = 0; c < totalChunks; c++) {
      const start = c * CHUNK_SIZE;
      const chunk = uncached.slice(start, start + CHUNK_SIZE);

      onProgress?.(
        `  AI enrichment: chunk ${c + 1}/${totalChunks} (${chunk.length} episodes)...`
      );

      try {
        const chunkResults = await enrichChunk(chunk);

        // Cache each result and collect for later mapping
        for (const [title, item] of chunkResults) {
          aiResults.set(title, item);

          // Find the matchup to get its GUID for caching
          const matchup = chunk.find((m) => m.episode.title === title);
          if (matchup) {
            await setCachedEnrichment(matchup.episode.guid, {
              songA: toSongInfo(item.songA),
              songB: toSongInfo(item.songB),
            });
          }
        }
      } catch (err) {
        console.warn(
          `[ai-enrichment] Chunk ${c + 1}/${totalChunks} failed, using regex data for these episodes:`,
          err
        );
      }
    }
  }

  // 3. Assemble final results: cached + AI + fallback to regex
  return matchups.map((matchup) => {
    // Try cache first
    const cachedItem = cached.get(matchup.episode.guid);
    if (cachedItem) {
      return {
        episode: matchup.episode,
        songA: cachedItem.songA,
        songB: cachedItem.songB,
      };
    }

    // Try AI result
    const aiItem = aiResults.get(matchup.episode.title);
    if (aiItem) {
      return {
        episode: matchup.episode,
        songA: toSongInfo(aiItem.songA),
        songB: toSongInfo(aiItem.songB),
      };
    }

    // Fallback to original regex data
    console.warn(
      `[ai-enrichment] No AI result for "${matchup.episode.title}", using regex data`
    );
    return matchup;
  });
}
