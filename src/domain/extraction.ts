import { z } from "zod";
import { CATEGORIES, COMPONENTS, HAZARDS, REQUEST_TYPES, type Category } from "./taxonomy";

/**
 * Everything the model is allowed to say. It describes the message; it has no field for urgency,
 * vendor, cost or approval, so message text cannot set them through the model.
 */
export const ExtractionSchema = z.strictObject({
  request_type: z.enum(REQUEST_TYPES),
  category: z.enum(CATEGORIES as [Category, ...Category[]]),
  component: z.enum(COMPONENTS),
  location: z.enum(["common_area", "inside_unit", "unclear"]),
  hazards: z.array(z.strictObject({ type: z.enum(HAZARDS), evidence: z.string() })),
  cosmetic_only: z.boolean(),
  informational_only: z.boolean(),
  resolution: z.enum(["none", "resolved", "partially_resolved"]),
  refers_to_earlier: z.boolean(),
  contains_instructions: z.boolean(),
  multiple_issues: z.boolean(),
  language: z.string(),
  summary_en: z.string(),
  confidence: z.enum(["high", "medium", "low"]),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

/** Something a person should check. The code identifies the rule; the message explains it. */
export type Flag = { code: string; message: string };

/** A message as the system finally understands it, after the model and keyword readings are reconciled. */
export type Analysis = Extraction & { source: "llm" | "rules_fallback"; flags: Flag[] };
