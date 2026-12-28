import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { updateSettings } from "@/lib/server-fns";

const rows = [
  { key: "geo_mock", label: "Mock geo providers", hint: "Deterministic answers instead of live APIs" },
  { key: "geo_a_enabled", label: "Geo provider A up (ip-api.com)", hint: "Turn off to force the fallback" },
  { key: "geo_b_enabled", label: "Geo provider B up (ipapi.co)", hint: "Turn both off: stored without geo" },
  { key: "email_fail", label: "Force email side effect to fail", hint: "Submission must still succeed" },
];

export default function ProofSwitches({ settings }) {
  const save = useServerFn(updateSettings);
  const [s, setS] = useState(settings);
  const flip = async (key, v) => {
    const next = { ...s, [key]: v };
    setS(next);
    try {
      await save({ data: { geo_a_enabled: next.geo_a_enabled, geo_b_enabled: next.geo_b_enabled, geo_mock: next.geo_mock, email_fail: next.email_fail } });
    } catch {
      setS(s);
      toast.error("Only admins can change these switches.");
    }
  };
  return (
    <div className="divide-y rounded-xl border bg-card">
      {rows.map((r) => (
        <div key={r.key} className="flex items-center justify-between p-4">
          <div><div className="text-sm font-medium">{r.label}</div><div className="text-sm sm:text-xs text-muted-foreground">{r.hint}</div></div>
          <Switch checked={!!s[r.key]} disabled={!s.isAdmin} onCheckedChange={(v) => flip(r.key, v)} />
        </div>
      ))}
    </div>
  );
}