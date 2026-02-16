import { NextResponse } from "next/server";
import { getSyncState, hasTokens } from "@/lib/store";

/**
 * Returns the current app status for the landing page.
 */
export async function GET() {
  try {
    const [authenticated, syncState] = await Promise.all([
      hasTokens(),
      getSyncState(),
    ]);

    return NextResponse.json({
      authenticated,
      syncState,
      playlistId: process.env.SPOTIFY_PLAYLIST_ID ?? null,
    });
  } catch (err) {
    console.error("Status error:", err);
    return NextResponse.json(
      {
        authenticated: false,
        syncState: {
          lastSyncedGuid: null,
          lastSyncedAt: null,
          totalEpisodesSynced: 0,
        },
        playlistId: null,
        error: String(err),
      },
      { status: 500 }
    );
  }
}
