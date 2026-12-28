import { createFileRoute } from "@tanstack/react-router";
import { handleSubmission } from "@/lib/submission.server";
import { corsPreflight } from "@/lib/public-http.server";

export const Route = createFileRoute("/api/public-routes/submissions")({
  server: {
    handlers: {
      OPTIONS: async () => corsPreflight(),
      POST: async ({ request, context }) => handleSubmission({ request, base44: context.getBase44() }),
    },
  },
});