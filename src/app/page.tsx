"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface AppStatus {
  authenticated: boolean;
  syncState: {
    lastSyncedGuid: string | null;
    lastSyncedAt: string | null;
    totalEpisodesSynced: number;
  };
  playlistId: string | null;
  error?: string;
}

interface SyncResult {
  success: boolean;
  newEpisodesProcessed: number;
  tracksAdded: number;
  errors: string[];
}

export default function Home() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
  const [progressLog, setProgressLog] = useState<string[]>([]);
  const [maxEpisodes, setMaxEpisodes] = useState<string>("");
  const logEndRef = useRef<HTMLDivElement>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/status");
      const data = await res.json();
      setStatus(data);
    } catch {
      setStatus(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  // Auto-scroll the log
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [progressLog]);

  const handleSync = async () => {
    setSyncing(true);
    setSyncResult(null);
    setProgressLog([]);

    try {
      const params = maxEpisodes ? `?maxEpisodes=${maxEpisodes}` : "";
      const res = await fetch(`/api/sync${params}`, { method: "POST" });

      if (!res.body) {
        throw new Error("No response body");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const dataLine = line.replace(/^data: /, "").trim();
          if (!dataLine) continue;

          try {
            const event = JSON.parse(dataLine);

            if (event.type === "progress") {
              setProgressLog((prev) => [...prev, event.message]);
            } else if (event.type === "done") {
              setSyncResult({
                success: event.success,
                newEpisodesProcessed: event.newEpisodesProcessed,
                tracksAdded: event.tracksAdded,
                errors: event.errors ?? [],
              });
            }
          } catch {
            // skip malformed events
          }
        }
      }

      await fetchStatus();
    } catch {
      setSyncResult({
        success: false,
        newEpisodesProcessed: 0,
        tracksAdded: 0,
        errors: ["Failed to connect to sync endpoint"],
      });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-white">
      <div className="mx-auto max-w-2xl px-6 py-16">
        {/* Header */}
        <div className="mb-12 text-center">
          <h1 className="mb-2 text-4xl font-bold tracking-tight">
            Song vs. Song
          </h1>
          <p className="text-lg text-neutral-400">
            Auto-generated Spotify playlist from the podcast
          </p>
        </div>

        {loading ? (
          <div className="text-center text-neutral-500">Loading...</div>
        ) : (
          <div className="space-y-8">
            {/* Auth status card */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-900 p-6">
              <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-neutral-500">
                Spotify Connection
              </h2>
              {status?.authenticated ? (
                <div className="flex items-center gap-3">
                  <div className="h-3 w-3 rounded-full bg-green-500" />
                  <span className="text-green-400">Connected</span>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="h-3 w-3 rounded-full bg-neutral-600" />
                    <span className="text-neutral-400">Not connected</span>
                  </div>
                  <a
                    href="/api/auth/login"
                    className="inline-block rounded-lg bg-green-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-green-500"
                  >
                    Connect Spotify
                  </a>
                </div>
              )}
            </div>

            {/* Sync status card */}
            <div className="rounded-xl border border-neutral-800 bg-neutral-900 p-6">
              <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-neutral-500">
                Playlist Status
              </h2>

              <div className="space-y-3">
                <div className="flex justify-between">
                  <span className="text-neutral-400">Episodes synced</span>
                  <span className="font-mono text-white">
                    {status?.syncState.totalEpisodesSynced ?? 0}
                  </span>
                </div>

                <div className="flex justify-between">
                  <span className="text-neutral-400">Last synced</span>
                  <span className="font-mono text-white">
                    {status?.syncState.lastSyncedAt
                      ? new Date(
                          status.syncState.lastSyncedAt
                        ).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })
                      : "Never"}
                  </span>
                </div>

                {status?.playlistId && (
                  <div className="pt-2">
                    <a
                      href={`https://open.spotify.com/playlist/${status.playlistId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-green-400 underline underline-offset-2 transition-colors hover:text-green-300"
                    >
                      Open playlist on Spotify
                    </a>
                  </div>
                )}
              </div>
            </div>

            {/* Sync action */}
            {status?.authenticated && (
              <div className="rounded-xl border border-neutral-800 bg-neutral-900 p-6">
                <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-neutral-500">
                  Manual Sync
                </h2>
                <div className="flex items-center gap-3">
                  <button
                    onClick={handleSync}
                    disabled={syncing}
                    className="rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-black transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {syncing ? "Syncing..." : "Sync Now"}
                  </button>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="maxEpisodes"
                      className="text-xs text-neutral-500"
                    >
                      Limit
                    </label>
                    <input
                      id="maxEpisodes"
                      type="number"
                      min="1"
                      placeholder="All"
                      value={maxEpisodes}
                      onChange={(e) => setMaxEpisodes(e.target.value)}
                      disabled={syncing}
                      className="w-20 rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-sm text-white placeholder-neutral-600 focus:border-neutral-500 focus:outline-none disabled:opacity-50"
                    />
                  </div>
                </div>

                {/* Live progress log */}
                {progressLog.length > 0 && (
                  <div className="mt-4 max-h-72 overflow-y-auto rounded-lg bg-black p-4 font-mono text-xs leading-relaxed">
                    {progressLog.map((msg, i) => (
                      <div
                        key={i}
                        className={
                          msg.includes("ERROR")
                            ? "text-red-400"
                            : msg.includes("MISS")
                              ? "text-amber-400"
                              : msg.startsWith("[")
                                ? "text-blue-400"
                                : "text-neutral-400"
                        }
                      >
                        {msg}
                      </div>
                    ))}
                    <div ref={logEndRef} />
                  </div>
                )}

                {/* Final result */}
                {syncResult && (
                  <div className="mt-4 rounded-lg bg-neutral-800 p-4 text-sm">
                    {syncResult.success ? (
                      <div className="space-y-1">
                        <p className="text-green-400">Sync complete</p>
                        <p className="text-neutral-400">
                          {syncResult.newEpisodesProcessed} new episode
                          {syncResult.newEpisodesProcessed !== 1 ? "s" : ""}{" "}
                          processed, {syncResult.tracksAdded} track
                          {syncResult.tracksAdded !== 1 ? "s" : ""} added
                        </p>
                        {syncResult.errors.length > 0 && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-amber-400">
                              {syncResult.errors.length} warning
                              {syncResult.errors.length !== 1 ? "s" : ""}
                            </summary>
                            <div className="mt-2 space-y-1">
                              {syncResult.errors.map((err, i) => (
                                <p key={i} className="text-neutral-500">
                                  {err}
                                </p>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    ) : (
                      <p className="text-red-400">
                        Sync failed:{" "}
                        {syncResult.errors.join(", ") || "Unknown error"}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Error display */}
            {status?.error && (
              <div className="rounded-xl border border-red-900 bg-red-950 p-4 text-sm text-red-400">
                {status.error}
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="mt-16 text-center text-xs text-neutral-600">
          <p>
            Powered by the{" "}
            <a
              href="https://art19.com/shows/song-vs-song"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-neutral-400"
            >
              Song vs. Song
            </a>{" "}
            podcast by Todd Nathanson and Alina Morgan
          </p>
        </div>
      </div>
    </div>
  );
}
