import { createFileRoute } from "@tanstack/react-router";
import StatsOverview from "@/components/dashboard/StatsOverview";
import SubmissionsTable from "@/components/dashboard/SubmissionsTable";
import WidgetList from "@/components/dashboard/WidgetList";
import { getStats, listSubmissions, listWidgets } from "@/lib/server-fns";

export const Route = createFileRoute("/_authed/dashboard")({
  ssr: false,
  head: () => ({ meta: [{ title: "Dashboard · Widgetry" }] }),
  loader: async () => {
    const [widgets, stats, recent] = await Promise.all([listWidgets(), getStats(), listSubmissions({ data: {} })]);
    return { widgets, stats, recent };
  },
  component: Dashboard,
});

function Dashboard() {
  const { widgets, stats, recent } = Route.useLoaderData();
  const counts = Object.fromEntries(stats.byWidget.map((r) => [r.widget_id, r.count]));
  const names = Object.fromEntries(widgets.map((w) => [w.id, w.name]));
  return (
    <div className="space-y-8">
      <StatsOverview stats={stats} widgetCount={widgets.length} />
      <WidgetList widgets={widgets} counts={counts} />
      <section>
        <h2 className="mb-3 text-lg font-semibold">Recent submissions</h2>
        <SubmissionsTable submissions={recent} widgetNames={names} />
      </section>
    </div>
  );
}