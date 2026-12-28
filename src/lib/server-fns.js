import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/lib/auth-middleware";
import { widgetInput } from "@/lib/widget-schema";

const idInput = z.object({ id: z.string().min(1).max(64) });

async function ownWidget(context, id) {
  const r = await context.getBase44().entities.Widget.filter({ id, created_by_id: context.user.id }, { limit: 1 });
  return r.items[0] || null;
}

export const listWidgets = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const r = await context.getBase44().entities.Widget.filter({ created_by_id: context.user.id }, { sort: "-created_date", limit: 100 });
    return r.items;
  });

export const getWidget = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(idInput)
  .handler(async ({ data, context }) => ownWidget(context, data.id));

export const createWidget = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(widgetInput)
  .handler(async ({ data, context }) => context.getBase44().entities.Widget.create({ ...data, active: data.active ?? true }));

export const updateWidget = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(widgetInput.partial().extend({ id: z.string().min(1).max(64) }))
  .handler(async ({ data, context }) => {
    const { id, ...patch } = data;
    if (!(await ownWidget(context, id))) throw new Response("Not found", { status: 404 });
    return context.getBase44().entities.Widget.update(id, patch);
  });

export const deleteWidget = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(idInput)
  .handler(async ({ data, context }) => {
    if (!(await ownWidget(context, data.id))) throw new Response("Not found", { status: 404 });
    const b = context.getBase44();
    await b.entities.Submission.deleteMany({ widget_id: data.id, owner_id: context.user.id });
    await b.entities.Widget.delete(data.id);
    return { ok: true };
  });

export const deleteAccount = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const b = context.getBase44();
    const uid = context.user.id;
    await b.entities.Submission.deleteMany({ owner_id: uid });
    await b.entities.Widget.deleteMany({ created_by_id: uid });
    return { ok: true };
  });

export const listSubmissions = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .validator(z.object({ widgetId: z.string().max(64).optional() }))
  .handler(async ({ data, context }) => {
    const query = { owner_id: context.user.id };
    if (data.widgetId) query.widget_id = data.widgetId;
    const r = await context.getBase44().entities.Submission.filter(query, { sort: "-created_date", limit: 50 });
    return r.items;
  });

const rowsOf = (r) => r?.rows ?? [];

export const getStats = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const S = context.getBase44().entities.Submission;
    const query = { owner_id: context.user.id };
    const [total, w, g, d] = await Promise.all([
      S.count(query),
      S.aggregate({ query, groupBy: "widget_id" }),
      S.aggregate({ query, groupBy: "geo_country" }),
      S.aggregate({ query, dateBucket: { field: "created_date", unit: "day" } }),
    ]);
    const dayKey = (r) => r.bucket ?? r.date ?? r.created_date ?? r._id ?? Object.values(r).find((v) => typeof v === "string");
    return {
      total: typeof total === "number" ? total : total?.count ?? 0,
      byWidget: rowsOf(w).map((r) => ({ widget_id: r.widget_id, count: r.count })),
      byGeo: rowsOf(g).map((r) => ({ name: r.geo_country || "Unknown", count: r.count })),
      byDay: rowsOf(d)
        .map((r) => ({ date: String(dayKey(r)).slice(0, 10), count: r.count }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    };
  });

const DEFAULTS = { geo_a_enabled: true, geo_b_enabled: true, geo_mock: false, email_fail: false };

export const getSettings = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const r = await context.getBase44().asServiceRole.entities.SystemSetting.list("-created_date", 1);
    const rec = (r.items ?? r)[0];
    return { ...DEFAULTS, ...(rec || {}), isAdmin: context.user.role === "admin" };
  });

export const updateSettings = createServerFn({ method: "POST" })
  .middleware([requireUser])
  .validator(z.object({ geo_a_enabled: z.boolean(), geo_b_enabled: z.boolean(), geo_mock: z.boolean(), email_fail: z.boolean() }))
  .handler(async ({ data, context }) => {
    if (context.user.role !== "admin") throw new Response("Admins only", { status: 403 });
    const E = context.getBase44().asServiceRole.entities.SystemSetting;
    const r = await E.list("-created_date", 1);
    const rec = (r.items ?? r)[0];
    return rec ? E.update(rec.id, data) : E.create(data);
  });