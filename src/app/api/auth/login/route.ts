import { NextResponse } from "next/server";
import { getAuthorizeUrl } from "@/lib/spotify";

export async function GET() {
  // Generate a random state parameter for CSRF protection
  const state = crypto.randomUUID();

  const authorizeUrl = getAuthorizeUrl(state);

  return NextResponse.redirect(authorizeUrl);
}
