import { waitUntil } from "base44:runtime";
import { z } from "zod";
import { fail, json, clientIp } from "@/lib/public-http.server";
import { hit } from "@/lib/rate-limit.server";
import { enrich } from "@/lib/geo.server";
import { notifyOwner } from "@/lib/notify.server";

const MAX_BYTES = 8192;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const bodySchema = z.object({
  widget_id: z.string().min(1).max(64),
  data: z.record(z.string().max(64), z.string().max(2000)).refine((d) => Object.keys(d).length <= 20, "too many fields"),
  website: z.string().max(500).optional(),
  idempotency_key: z.string().max(64).optional(),
  page_url: z.string().max(500).optional(),
});

function tooMany(r) {
  return fail(429, "rate_limited", "Too many requests, slow down.", { "Retry-After": String(r.retryAfter) });
}

function validateFields(widget, data) {
  const clean = {};
  const errors = {};
  for (const f of widget.fields || []) {
    const v = String(data[f.name] ?? "").trim();
    if (!v) {
      if (f.required) errors[f.name] = "Required";
      continue;
    }
    if (f.type === "email" && !EMAIL.test(v)) errors[f.name] = "Invalid email";
    else if (v.length > (f.type === "textarea" ? 2000 : 200)) errors[f.name] = "Too long";
    else clean[f.name] = v;
  }
  return { clean, errors };
}

async function loadSettings(svc) {
  try {
    const r = await svc.entities.SystemSetting.list("-created_date", 1);
    return (r.items ?? r)[0] || {};
  } catch {
    return {};
  }
}

export async function handleSubmission({ request, base44 }) {
  try {
    const svc = base44.asServiceRole;
    const ip = clientIp(request);
    if (Number(request.headers.get("content-length") || 0) > MAX_BYTES) {
      return fail(413, "payload_too_large", "Payload exceeds 8 KB.");
    }
    const ipLimit = await hit(svc, `ip:${ip}`, 8, 60);
    if (!ipLimit.allowed) return tooMany(ipLimit);

    const text = await request.text();
    if (text.length > MAX_BYTES) return fail(413, "payload_too_large", "Payload exceeds 8 KB.");
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      return fail(400, "invalid_json", "Body must be valid JSON.");
    }
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return fail(422, "validation_failed", parsed.error.issues[0]?.message || "Invalid payload.");
    }
    const body = parsed.data;

    let widget = null;
    try {
      widget = (await svc.entities.Widget.filter({ id: body.widget_id }, { limit: 1 })).items[0];
    } catch {
      widget = null;
    }
    if (!widget || widget.active === false) return fail(404, "widget_not_found", "Widget not found.");

    if (body.website && body.website.trim()) return json({ ok: true }, 200); // honeypot: silently drop

    const widgetLimit = await hit(svc, `widget:${widget.id}`, 60, 60);
    if (!widgetLimit.allowed) return tooMany(widgetLimit);

    const { clean, errors } = validateFields(widget, body.data);
    if (Object.keys(errors).length) {
      return json({ error: "validation_failed", message: "Please fix the highlighted fields.", fields: errors }, 422);
    }

    if (body.idempotency_key) {
      const dup = await svc.entities.Submission.filter({ widget_id: widget.id, idempotency_key: body.idempotency_key }, { limit: 1 });
      if (dup.items[0]) return json({ ok: true, id: dup.items[0].id, duplicate: true }, 200);
    }

    const settings = await loadSettings(svc);
    const geo = await enrich(ip, settings);
    const sub = await svc.entities.Submission.create({
      widget_id: widget.id,
      owner_id: widget.created_by_id,
      payload: clean,
      source_url: body.page_url || "",
      ip,
      geo_country: geo?.country || "",
      geo_city: geo?.city || "",
      geo_provider: geo?.provider || "",
      idempotency_key: body.idempotency_key || "",
      notify_status: "pending",
    });
    waitUntil(notifyOwner(svc, widget, sub, settings));
    return json({ ok: true, id: sub.id }, 201);
  } catch {
    return fail(500, "internal_error", "Unexpected error.");
  }
}