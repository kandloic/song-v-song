import { generateText, Output } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { SongMatchup } from "./types";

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
 * Uses AI to enrich a batch of song matchups with artist names and release years.
 * Falls back to the original matchups if the AI call fails.
 * Individual items that can't be correlated keep their regex-extracted data.
 */
export async function enrichSongMatchups(
  matchups: SongMatchup[],
): Promise<SongMatchup[]> {
  if (matchups.length === 0) return matchups;

  try {
    const episodeEntries = matchups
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
      `Identify the correct artist (and release year if known) for each song in the following ${matchups.length} episode(s):`,
      ``,
      episodeEntries,
    ].join("\n");

    const { output } = await generateText({
      model: openai("gpt-4o-mini"),
      output: Output.array({ element: enrichedItemSchema }),
      system: SYSTEM_PROMPT,
      prompt: userPrompt,
    });

    if (!output || output.length === 0) {
      console.warn(
        "[ai-enrichment] Model returned no structured output, using regex data",
      );
      return matchups;
    }

    // Build a lookup by episode title for correlation
    type EnrichedItem = z.infer<typeof enrichedItemSchema>;
    const enrichedByTitle = new Map<string, EnrichedItem>();
    for (const item of output as EnrichedItem[]) {
      enrichedByTitle.set(item.episodeTitle, item);
    }

    // Map results back, falling back to original data for any missing items
    return matchups.map((matchup) => {
      const enriched = enrichedByTitle.get(matchup.episode.title);
      if (!enriched) {
        console.warn(
          `[ai-enrichment] No AI result for "${matchup.episode.title}", using regex data`,
        );
        return matchup;
      }

      return {
        episode: matchup.episode,
        songA: {
          title: enriched.songA.title,
          artist: enriched.songA.artist,
          year: enriched.songA.year ?? undefined,
        },
        songB: {
          title: enriched.songB.title,
          artist: enriched.songB.artist,
          year: enriched.songB.year ?? undefined,
        },
      };
    });
  } catch (err) {
    console.warn(
      "[ai-enrichment] Batch failed, using regex-extracted data:",
      err,
    );
    return matchups;
  }
}
