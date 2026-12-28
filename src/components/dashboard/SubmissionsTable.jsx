import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function SubmissionsTable({ submissions, widgetNames = {} }) {
  if (submissions.length === 0) {
    return <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">No submissions yet.</p>;
  }
  return (
    <div className="scroll-inner overflow-x-auto rounded-lg border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead><TableHead>Widget</TableHead><TableHead>Data</TableHead>
            <TableHead>Location</TableHead><TableHead>Email</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {submissions.map((s) => (
            <TableRow key={s.id}>
              <TableCell className="whitespace-nowrap text-sm sm:text-xs">{new Date(s.created_date).toLocaleString("en-US", { timeZone: "UTC" })}</TableCell>
              <TableCell className="text-sm">{widgetNames[s.widget_id] || s.widget_id}</TableCell>
              <TableCell className="max-w-xs select-text text-sm sm:text-xs">
                {Object.entries(s.payload || {}).map(([k, v]) => (<div key={k} className="truncate"><b>{k}:</b> {v}</div>))}
              </TableCell>
              <TableCell className="text-sm">{s.geo_country ? `${s.geo_city || "?"}, ${s.geo_country}` : <span className="text-muted-foreground">none</span>}
                {s.geo_provider && <div className="text-[10px] text-muted-foreground">{s.geo_provider}</div>}</TableCell>
              <TableCell><Badge variant={s.notify_status === "failed" ? "destructive" : "secondary"}>{s.notify_status || "n/a"}</Badge></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}