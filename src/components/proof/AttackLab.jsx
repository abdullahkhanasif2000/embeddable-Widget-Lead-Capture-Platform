import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const URL_PATH = "/api/public-routes/submissions";
const post = (body, raw) =>
  fetch(URL_PATH, { method: "POST", headers: { "Content-Type": "application/json" }, body: raw ?? JSON.stringify(body) });

export default function AttackLab({ widgets }) {
  const [id, setId] = useState(widgets[0]?.id || "");
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState(false);

  const widget = widgets.find((w) => w.id === id);
  const valid = () => {
    const data = {};
    (widget?.fields || []).forEach((f) => (data[f.name] = f.type === "email" ? "probe@example.com" : "probe"));
    return { widget_id: id, data, idempotency_key: crypto.randomUUID() };
  };
  const run = async (label, fn) => {
    setBusy(true);
    const t = await fn();
    setLog((l) => [{ label, t }, ...l].slice(0, 12));
    setBusy(false);
  };
  const one = (label, make) => run(label, async () => {
    const r = await make();
    return `${r.status} ${(await r.text()).slice(0, 140)}`;
  });
  const burst = () => run("Burst x15", async () => {
    const codes = await Promise.all(Array.from({ length: 15 }, () => post({ ...valid(), idempotency_key: crypto.randomUUID() }).then((r) => r.status)));
    const tally = codes.reduce((a, c) => ({ ...a, [c]: (a[c] || 0) + 1 }), {});
    return JSON.stringify(tally);
  });

  if (widgets.length === 0) return <p className="text-sm text-muted-foreground">Create a widget first to run probes.</p>;
  const tests = [
    ["Valid submission", () => post(valid())],
    ["Malformed JSON", () => post(null, "{oops")],
    ["Oversized payload", () => post(null, JSON.stringify({ widget_id: id, data: { x: "a".repeat(9000) } }))],
    ["Missing required field", () => post({ widget_id: id, data: {} })],
    ["Honeypot filled", () => post({ ...valid(), website: "http://spam.example" })],
  ];
  return (
    <div className="space-y-4">
      <Select value={id} onValueChange={setId}>
        <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
        <SelectContent>{widgets.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent>
      </Select>
      <div className="flex flex-wrap gap-2">
        {tests.map(([l, fn]) => <Button key={l} size="sm" variant="outline" disabled={busy} onClick={() => one(l, fn)}>{l}</Button>)}
        <Button size="sm" disabled={busy} onClick={burst}>Burst x15</Button>
      </div>
      <pre className="min-h-24 overflow-x-auto rounded-xl bg-hero p-4 text-xs text-hero-foreground">
        {log.length ? log.map((e) => `${e.label}\n  → ${e.t}`).join("\n") : "Results appear here."}
      </pre>
    </div>
  );
}