import { createFileRoute } from "@tanstack/react-router";
import { CORS, corsPreflight, json } from "@/lib/public-http.server";

export const Route = createFileRoute("/api/public-routes/config/$id")({
  server: {
    handlers: {
      OPTIONS: async () => corsPreflight(),
      GET: async ({ request, params, context }) => {
        const svc = context.getBase44().asServiceRole;
        let w = null;
        try {
          w = (await svc.entities.Widget.filter({ id: params.id }, { limit: 1 })).items[0];
        } catch {
          w = null;
        }
        if (!w || w.active === false) {
          return json({ error: "widget_not_found", message: "Widget not found." }, 404, { "Cache-Control": "public, max-age=30" });
        }
        const etag = `W/"${w.id}-${w.updated_date}"`;
        const cache = { "Cache-Control": "public, max-age=60, stale-while-revalidate=300", ETag: etag };
        if (request.headers.get("if-none-match") === etag) {
          return new Response(null, { status: 304, headers: { ...CORS, ...cache } });
        }
        return json(
          {
            id: w.id,
            type: w.type,
            title: w.title,
            description: w.description || "",
            fields: (w.fields || []).map((f) => ({ name: f.name, label: f.label, type: f.type, required: !!f.required })),
            button_text: w.button_text,
            theme_color: w.theme_color || "#10b981",
            delay_seconds: w.delay_seconds || 0,
          },
          200,
          cache,
        );
      },
    },
  },
});