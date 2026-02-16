import { syncPlaylist } from "@/lib/sync";

/**
 * Manual sync trigger endpoint.
 * Streams progress updates as Server-Sent Events so the UI
 * can show real-time feedback.
 */
export async function POST() {
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      function sendEvent(data: Record<string, unknown>) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(data)}\n\n`)
        );
      }

      try {
        const result = await syncPlaylist((message) => {
          sendEvent({ type: "progress", message });
        });

        sendEvent({ type: "done", ...result, success: true });
      } catch (err) {
        console.error("Manual sync error:", err);
        sendEvent({
          type: "done",
          success: false,
          newEpisodesProcessed: 0,
          tracksAdded: 0,
          errors: [String(err)],
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
