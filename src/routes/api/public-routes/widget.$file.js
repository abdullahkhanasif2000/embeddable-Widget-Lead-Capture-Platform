import { createFileRoute } from "@tanstack/react-router";
import { CORS, corsPreflight, json } from "@/lib/public-http.server";
import { WIDGET_JS, WIDGET_FILE } from "@/lib/widget-bundle";

// Versioned bundle: /widget/v1.js is immutable. A new release ships as /widget/v2.js.
export const Route = createFileRoute("/api/public-routes/widget/$file")({
  server: {
    handlers: {
      OPTIONS: async () => corsPreflight(),
      GET: async ({ params }) => {
        if (params.file !== WIDGET_FILE) return json({ error: "not_found", message: "Unknown widget version." }, 404);
        return new Response(WIDGET_JS, {
          status: 200,
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "public, max-age=31536000, immutable",
            ...CORS,
          },
        });
      },
    },
  },
});