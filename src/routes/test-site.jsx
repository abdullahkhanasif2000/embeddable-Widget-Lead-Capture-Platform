import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import EmbedHost from "@/components/EmbedHost";

export const Route = createFileRoute("/test-site")({
  validateSearch: (s) => ({ id: typeof s.id === "string" ? s.id : undefined }),
  head: () => ({ meta: [{ title: "Customer test site" }] }),
  component: TestSite,
});

function TestSite() {
  const { id } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [val, setVal] = useState(id || "");
  return (
    <div className="min-h-screen bg-card p-8">
      <div className="mx-auto max-w-xl space-y-6">
        <div>
          <h1 className="font-serif text-3xl">Acme Bakery</h1>
          <p className="text-sm text-muted-foreground">A pretend customer website that only pastes one script tag. Enter a widget id from your dashboard.</p>
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); navigate({ search: { id: val.trim() || undefined } }); }}>
          <Input value={val} onChange={(e) => setVal(e.target.value)} placeholder="Widget id" />
          <Button type="submit">Load</Button>
        </form>
        {id ? <EmbedHost key={id} widgetId={id} /> : <p className="text-sm">No widget loaded.</p>}
      </div>
    </div>
  );
}