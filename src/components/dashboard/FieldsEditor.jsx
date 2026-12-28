import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export default function FieldsEditor({ fields, onChange }) {
  const set = (i, patch) => onChange(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <div className="space-y-2">
      {fields.map((f, i) => (
        <div key={i} className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
          <Input value={f.label} onChange={(e) => set(i, { label: e.target.value })} placeholder="Label" />
          <Select value={f.type} onValueChange={(v) => set(i, { type: v })}>
            <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="text">Text</SelectItem>
              <SelectItem value="email">Email</SelectItem>
              <SelectItem value="textarea">Long text</SelectItem>
            </SelectContent>
          </Select>
          <label className="flex items-center gap-1 text-xs"><Checkbox checked={f.required} onCheckedChange={(v) => set(i, { required: !!v })} />Req</label>
          <Button type="button" variant="ghost" size="icon" disabled={fields.length === 1} onClick={() => onChange(fields.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      {fields.length < 10 && (
        <Button type="button" variant="outline" size="sm" onClick={() => onChange([...fields, { label: "", type: "text", required: false }])}><Plus className="mr-1 h-4 w-4" />Add field</Button>
      )}
    </div>
  );
}