import { generateText, Output } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { SongMatchup } from "./types";

const enrichedMatchupSchema = z.object({
  songA: z.object({
    title: z.string().describe("Corrected or confirmed song title"),
    artist: z.string().describe("Primary artist or band name"),
    year: z.number().nullable().describe("Release year if known, null otherwise"),
  }),
  songB: z.object({
    title: z.string().describe("Corrected or confirmed song title"),
    artist: z.string().describe("Primary artist or band name"),
    year: z.number().nullable().describe("Release year if known, null otherwise"),
  }),
});

const SYSTEM_PROMPT = `You are a music expert helping identify songs discussed on the "Song vs. Song" podcast. Each episode pits two well-known songs against each other.

Given an episode title, description, and the two extracted song titles, identify the EXACT song and primary artist for each.

Use all available context clues:
- Genre or era references in the description (e.g. "R&B mega-hits of the 2000s")
- Artist names mentioned anywhere in the description
- Your own music knowledge to disambiguate common or short titles

Important rules:
- Return the canonical song title as it appears on the official release (e.g. "Yeah!" not "Yeah" or "YEAH RIGHT")
- For the artist field, use the primary/most recognized artist (e.g. "Usher" not "Usher featuring Lil Jon & Ludacris")
- Only include the release year if you are confident about it`;

/**
 * Uses AI to enrich a song matchup with artist names and release years.
 * Falls back to the original matchup data if the AI call fails.
 */
export async function enrichSongMatchup(
  matchup: SongMatchup,
): Promise<SongMatchup> {
  try {
    const userPrompt = [
      `Episode title: ${matchup.episode.title}`,
      `Episode description: ${matchup.episode.description}`,
      ``,
      `Extracted song titles:`,
      `  Song A: "${matchup.songA.title}"${matchup.songA.artist ? ` (regex-extracted artist: ${matchup.songA.artist})` : ""}`,
      `  Song B: "${matchup.songB.title}"${matchup.songB.artist ? ` (regex-extracted artist: ${matchup.songB.artist})` : ""}`,
      ``,
      `Identify the correct artist (and release year if known) for each song.`,
    ].join("\n");

    const { output } = await generateText({
      model: openai("gpt-4o-mini"),
      output: Output.object({ schema: enrichedMatchupSchema }),
      system: SYSTEM_PROMPT,
      prompt: userPrompt,
    });

    if (!output) {
      console.warn("[ai-enrichment] Model returned no structured output");
      return matchup;
    }

    const object = output;

    return {
      episode: matchup.episode,
      songA: {
        title: object.songA.title,
        artist: object.songA.artist,
        year: object.songA.year ?? undefined,
      },
      songB: {
        title: object.songB.title,
        artist: object.songB.artist,
        year: object.songB.year ?? undefined,
      },
    };
  } catch (err) {
    console.warn("[ai-enrichment] Failed, using regex-extracted data:", err);
    return matchup;
  }
}
