# Song vs. Song Playlist Generator

Auto-generates a Spotify playlist from the [Song vs. Song](https://art19.com/shows/song-vs-song) podcast. For each matchup episode, the playlist includes both competing songs followed by the podcast episode discussion.

**Playlist pattern:** Song A, Song B, Podcast Episode (repeat for each matchup)

## How It Works

1. Parses the podcast RSS feed to find "vs." episodes
2. Extracts the two song titles from each episode title
3. Searches Spotify for both songs and the podcast episode
4. Adds them to a Spotify playlist in order
5. Runs on a biweekly cron schedule (1st and 15th of each month)

Bonus/special episodes (Grammys coverage, VMAs, etc.) are automatically skipped.

## Setup

### 1. Spotify Developer App

1. Go to [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
2. Click **Create App**
3. Set the **Redirect URI** to `https://<your-domain>/api/auth/callback` (use `http://localhost:3000/api/auth/callback` for local dev)
4. Under **APIs used**, check **Web API**
5. Note your **Client ID** and **Client Secret**

### 2. Create a Spotify Playlist

1. Open Spotify and create a new empty playlist (e.g., "Song vs. Song")
2. Copy the playlist ID from the URL: `https://open.spotify.com/playlist/<PLAYLIST_ID>`

### 3. Upstash Redis

1. Go to [Upstash Console](https://console.upstash.com)
2. Create a new Redis database
3. Copy the **REST URL** and **REST Token**

### 4. Environment Variables

Copy `.env.example` to `.env.local` and fill in your values:

```bash
cp .env.example .env.local
```

| Variable | Description |
|---|---|
| `SPOTIFY_CLIENT_ID` | From Spotify Developer Dashboard |
| `SPOTIFY_CLIENT_SECRET` | From Spotify Developer Dashboard |
| `SPOTIFY_REDIRECT_URI` | Your callback URL |
| `SPOTIFY_PLAYLIST_ID` | ID of the target playlist |
| `KV_REST_API_URL` | Upstash Redis REST URL |
| `KV_REST_API_TOKEN` | Upstash Redis REST token |
| `CRON_SECRET` | Random string to protect the cron endpoint |

### 5. Run Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and click **Connect Spotify** to authenticate. Then click **Sync Now** to populate the playlist.

### 6. Deploy to Vercel

```bash
npm i -g vercel
vercel deploy --prod
```

Set all environment variables in your Vercel project settings. The cron job is configured in `vercel.json` to run biweekly.

## Project Structure

```
src/
  app/
    page.tsx                    # Landing page with status + controls
    api/
      auth/login/route.ts      # Initiates Spotify OAuth
      auth/callback/route.ts   # Handles OAuth callback
      cron/route.ts             # Cron endpoint (biweekly sync)
      sync/route.ts             # Manual sync trigger
      status/route.ts           # App status for the UI
  lib/
    rss.ts                      # RSS feed parser
    episode-parser.ts           # Song title extraction from episodes
    spotify.ts                  # Spotify API wrapper
    store.ts                    # Redis state management
    sync.ts                     # Core sync orchestration
    types.ts                    # TypeScript type definitions
```

## Tech Stack

- **Next.js** (App Router) with TypeScript
- **Spotify Web API** (direct REST calls)
- **Upstash Redis** for persisting auth tokens and sync state
- **Vercel Cron** for scheduled updates
- **rss-parser** for RSS feed parsing
