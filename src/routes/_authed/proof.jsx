import { createFileRoute } from "@tanstack/react-router";
import AttackLab from "@/components/proof/AttackLab";
import ProofSwitches from "@/components/proof/ProofSwitches";
import { getSettings, listWidgets } from "@/lib/server-fns";

export const Route = createFileRoute("/_authed/proof")({
  ssr: false,
  head: () => ({ meta: [{ title: "Proof lab · Widgetry" }] }),
  loader: async () => {
    const [settings, widgets] = await Promise.all([getSettings(), listWidgets()]);
    return { settings, widgets };
  },
  component: Proof,
});

function Proof() {
  const { settings, widgets } = Route.useLoaderData();
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Proof lab</h1>
        <p className="text-sm text-muted-foreground">Attack your own public API and flip failure switches to show that it degrades gracefully. Check results in the dashboard.</p>
      </div>
      <section className="space-y-3"><h2 className="font-semibold">Failure switches</h2><ProofSwitches settings={settings} /></section>
      <section className="space-y-3"><h2 className="font-semibold">Attack tests</h2><AttackLab widgets={widgets} /></section>
    </div>
  );
}