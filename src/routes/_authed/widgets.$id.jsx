import { useState } from "react";
import { createFileRoute, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import EmbedSnippet from "@/components/dashboard/EmbedSnippet";
import SubmissionsTable from "@/components/dashboard/SubmissionsTable";
import WidgetForm from "@/components/dashboard/WidgetForm";
import { deleteWidget, getWidget, listSubmissions, updateWidget } from "@/lib/server-fns";

export const Route = createFileRoute("/_authed/widgets/$id")({
  ssr: false,
  head: () => ({ meta: [{ title: "Widget · Widgetry" }] }),
  loader: async ({ params }) => {
    const widget = await getWidget({ data: { id: params.id } });
    if (!widget) throw notFound();
    const submissions = await listSubmissions({ data: { widgetId: params.id } });
    return { widget, submissions };
  },
  component: WidgetPage,
});

function WidgetPage() {
  const { widget, submissions } = Route.useLoaderData();
  const router = useRouter();
  const navigate = useNavigate();
  const update = useServerFn(updateWidget);
  const remove = useServerFn(deleteWidget);

  const [active, setActive] = useState(widget.active !== false);

  const toggle = async (next) => {
    setActive(next);
    try {
      await update({ data: { id: widget.id, active: next } });
      router.invalidate();
    } catch {
      setActive(!next);
      toast.error("Could not update the widget status.");
    }
  };
  const del = async () => {
    if (!window.confirm("Delete this widget and all its submissions?")) return;
    await remove({ data: { id: widget.id } });
    toast.success("Widget deleted");
    navigate({ to: "/dashboard" });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{widget.name}</h1>
          <p className="text-sm text-muted-foreground">{widget.title}</p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><Switch checked={active} onCheckedChange={toggle} />Active</label>
          <WidgetForm widget={widget} trigger={<Button variant="outline" size="sm">Edit</Button>} />
          <Button variant="destructive" size="sm" onClick={del}>Delete</Button>
        </div>
      </div>
      <EmbedSnippet widgetId={widget.id} />
      <section>
        <h2 className="mb-3 text-lg font-semibold">Submissions ({submissions.length})</h2>
        <SubmissionsTable submissions={submissions} widgetNames={{ [widget.id]: widget.name }} />
      </section>
    </div>
  );
}