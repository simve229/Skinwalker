import { createFileRoute } from "@tanstack/react-router";
import { FILTER_PROMPT, filterLine } from "@/game/filter";

export const Route = createFileRoute("/api/voice-filter")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let text = "";
        try {
          const body = (await request.json()) as { text?: unknown };
          text = String(body?.text ?? "").slice(0, 400);
        } catch {
          return Response.json({ keep: false, type: "reakce", score: 0 }, { status: 400 });
        }
        return Response.json({ ...filterLine(text), prompt: FILTER_PROMPT });
      },
    },
  },
});
