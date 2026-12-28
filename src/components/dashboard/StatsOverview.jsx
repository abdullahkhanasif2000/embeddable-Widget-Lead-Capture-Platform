import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function StatsOverview({ stats, widgetCount }) {
  const top = [...stats.byGeo].sort((a, b) => b.count - a.count).slice(0, 6);
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card>
        <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Totals</CardTitle></CardHeader>
        <CardContent className="flex gap-8">
          <div><div className="text-3xl font-semibold">{stats.total}</div><div className="text-sm sm:text-xs text-muted-foreground">submissions</div></div>
          <div><div className="text-3xl font-semibold">{widgetCount}</div><div className="text-sm sm:text-xs text-muted-foreground">widgets</div></div>
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Submissions per day</CardTitle></CardHeader>
        <CardContent className="h-40">
          {stats.byDay.length === 0 ? <p className="text-sm text-muted-foreground">No data yet.</p> : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.byDay}>
                <XAxis dataKey="date" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} fontSize={11} width={24} tickLine={false} axisLine={false} />
                <Tooltip />
                <Bar dataKey="count" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
      <Card className="lg:col-span-3">
        <CardHeader><CardTitle className="text-sm font-medium text-muted-foreground">Geo breakdown</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {top.length === 0 && <p className="text-sm text-muted-foreground">No data yet.</p>}
          {top.map((g) => (
            <span key={g.name} className="rounded-full border bg-card px-3 py-1 text-sm">{g.name} <b>{g.count}</b></span>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}