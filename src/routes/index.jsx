import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Code2, ShieldCheck, Globe2, BarChart3 } from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Widgetry: embeddable lead-capture widgets" }, { name: "description", content: "Create a widget, paste one script tag, and safely collect leads from any website." }] }),
  component: Home,
});

const features = [
  { icon: Code2, t: "One-line embed", d: "Paste a single script tag on any site." },
  { icon: ShieldCheck, t: "Hardened intake", d: "CORS, validation, rate limits and honeypot spam control." },
  { icon: Globe2, t: "Geo enrichment", d: "Provider fallback chain that degrades, never fails." },
  { icon: BarChart3, t: "Owner dashboard", d: "Counts over time, per-widget stats, geo breakdown." },
];

function Home() {
  return (
    <div className="min-h-screen bg-hero text-hero-foreground">
      <div className="mx-auto max-w-5xl px-6 py-24">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-hero-accent">Lead-capture platform</p>
        <h1 className="mt-4 max-w-3xl text-5xl font-semibold leading-tight tracking-tight md:text-6xl">Define a widget. Paste one line. Catch every lead.</h1>
        <p className="mt-6 max-w-xl text-lg text-hero-foreground/70">Embeddable forms that load fast, survive the open internet, and land in your dashboard validated, spam-filtered and enriched.</p>
        <div className="mt-10 flex gap-3">
          <Button asChild size="lg"><Link to="/dashboard">Open dashboard</Link></Button>
          <Button asChild size="lg" variant="outline" className="border-hero-foreground/25 bg-transparent text-hero-foreground hover:bg-hero-foreground/10 hover:text-hero-foreground"><Link to="/test-site">See a customer site</Link></Button>
        </div>
        <div className="mt-20 grid gap-4 sm:grid-cols-2">
          {features.map((f) => (
            <div key={f.t} className="rounded-2xl border border-hero-foreground/15 bg-hero-foreground/5 p-6">
              <f.icon className="h-5 w-5 text-hero-accent" />
              <h3 className="mt-4 font-medium">{f.t}</h3>
              <p className="mt-1 text-sm text-hero-foreground/70">{f.d}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}