import { useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import FieldsEditor from "@/components/dashboard/FieldsEditor";
import { createWidget, updateWidget } from "@/lib/server-fns";

const blank = {
  name: "", type: "signup_form", title: "", description: "", button_text: "Subscribe",
  theme_color: "#10b981", delay_seconds: 0,
  fields: [{ label: "Email", type: "email", required: true }],
};

const slug = (label, i) => {
  const s = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28);
  return /^[a-z]/.test(s) ? s : `field_${i + 1}`;
};

export default function WidgetForm({ widget, trigger }) {
  const router = useRouter();
  const create = useServerFn(createWidget);
  const update = useServerFn(updateWidget);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState(blank);
  const set = (patch) => setF((p) => ({ ...p, ...patch }));

  const onOpen = (o) => {
    if (o) setF(widget ? { ...blank, ...widget } : blank);
    setOpen(o);
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const names = new Set();
    const fields = f.fields.map((x, i) => {
      let name = slug(x.label, i);
      while (names.has(name) || name === "website") name = `${name}_${i}`;
      names.add(name);
      return { name, label: x.label || name, type: x.type, required: !!x.required };
    });
    const data = {
      name: f.name, type: f.type, title: f.title, description: f.description || "", fields,
      button_text: f.button_text, theme_color: f.theme_color, delay_seconds: Number(f.delay_seconds) || 0,
    };
    try {
      if (widget) await update({ data: { id: widget.id, ...data } });
      else await create({ data });
      toast.success(widget ? "Widget updated" : "Widget created");
      setOpen(false);
      router.invalidate();
    } catch {
      toast.error("Could not save. Check the fields and try again.");
    }
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="scroll-inner max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>{widget ? "Edit widget" : "New widget"}</DialogTitle></DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div><Label>Internal name</Label><Input required maxLength={80} value={f.name} onChange={(e) => set({ name: e.target.value })} /></div>
            <div><Label>Type</Label>
              <Select value={f.type} onValueChange={(v) => set({ type: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="signup_form">Signup form</SelectItem>
                  <SelectItem value="contact_form">Contact form</SelectItem>
                  <SelectItem value="cta_popover">CTA popover</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div><Label>Title</Label><Input required maxLength={120} value={f.title} onChange={(e) => set({ title: e.target.value })} /></div>
          <div><Label>Description</Label><Textarea maxLength={400} value={f.description} onChange={(e) => set({ description: e.target.value })} /></div>
          <div><Label>Form fields</Label><FieldsEditor fields={f.fields} onChange={(fields) => set({ fields })} /></div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div><Label>Button text</Label><Input required maxLength={40} value={f.button_text} onChange={(e) => set({ button_text: e.target.value })} /></div>
            <div><Label>Color</Label><Input type="color" value={f.theme_color} onChange={(e) => set({ theme_color: e.target.value })} /></div>
            <div><Label>Popover delay (s)</Label><Input type="number" min={0} max={60} value={f.delay_seconds} onChange={(e) => set({ delay_seconds: e.target.value })} /></div>
          </div>
          <Button type="submit" disabled={busy} className="w-full">{busy ? "Saving..." : "Save widget"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}