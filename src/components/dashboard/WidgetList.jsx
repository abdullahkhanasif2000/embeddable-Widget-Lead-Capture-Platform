import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import WidgetForm from "@/components/dashboard/WidgetForm";

export default function WidgetList({ widgets, counts }) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-semibold">Your widgets</h2>
        <WidgetForm trigger={<Button size="sm"><Plus className="mr-1 h-4 w-4" />New widget</Button>} />
      </div>
      {widgets.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">Create your first widget to get an embed snippet.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {widgets.map((w) => (
            <Link key={w.id} to="/widgets/$id" params={{ id: w.id }} className="rounded-xl border bg-card p-4 transition hover:shadow-md">
              <div className="flex items-center justify-between">
                <span className="font-medium">{w.name}</span>
                <Badge variant={w.active === false ? "outline" : "secondary"}>{w.active === false ? "off" : w.type.replace("_", " ")}</Badge>
              </div>
              <p className="mt-1 truncate text-sm text-muted-foreground">{w.title}</p>
              <p className="mt-3 text-2xl font-semibold">{counts[w.id] || 0}<span className="ml-1 text-sm sm:text-xs font-normal text-muted-foreground">leads</span></p>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}