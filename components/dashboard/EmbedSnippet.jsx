import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function EmbedSnippet({ widgetId }) {
  const [origin, setOrigin] = useState("https://your-domain.com");
  useEffect(() => setOrigin(window.location.origin), []);
  const snippet = `<script src="${origin}/api/public-routes/widget/v1.js?id=${widgetId}"></script>`;
  return (
    <div className="rounded-xl border border-border bg-hero p-4 text-hero-foreground">
      <div className="mb-2 text-xs uppercase tracking-widest text-hero-foreground/60">Embed snippet</div>
      <code className="block select-text break-all text-sm">{snippet}</code>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard.writeText(snippet); toast.success("Copied"); }}><Copy className="mr-1 h-3 w-3" />Copy</Button>
        <Button size="sm" variant="secondary" asChild><Link to="/test-site" search={{ id: widgetId }}>Preview on test site</Link></Button>
      </div>
    </div>
  );
}