import { z } from "zod";

export const fieldSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/).refine((n) => n !== "website", "reserved"),
  label: z.string().min(1).max(60),
  type: z.enum(["text", "email", "textarea"]),
  required: z.boolean(),
});

export const widgetInput = z.object({
  name: z.string().min(1).max(80),
  type: z.enum(["signup_form", "contact_form", "cta_popover"]),
  title: z.string().min(1).max(120),
  description: z.string().max(400).default(""),
  fields: z.array(fieldSchema).min(1).max(10),
  button_text: z.string().min(1).max(40),
  theme_color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  delay_seconds: z.number().int().min(0).max(60),
  active: z.boolean().optional(),
});