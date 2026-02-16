import { NextRequest, NextResponse } from "next/server";
import { syncPlaylist } from "@/lib/sync";

/**
 * Cron endpoint triggered by Vercel Cron.
 * Protected by CRON_SECRET to prevent unauthorized access.
 */
export async function GET(request: NextRequest) {
  // Verify the request is from Vercel Cron
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await syncPlaylist({});

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err) {
    console.error("Cron sync error:", err);
    return NextResponse.json(
      { error: "Sync failed", details: String(err) },
      { status: 500 }
    );
  }
}
