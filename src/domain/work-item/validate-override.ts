/** A manager may correct these facts, and nothing else. */
import { CATEGORIES, URGENCIES } from "../taxonomy";
import { parseMoney } from "../values";
import type { Reference } from "./types";

export const OVERRIDABLE = ["association_code", "category", "urgency", "responsibility", "estimate"] as const;
export type OverrideField = (typeof OVERRIDABLE)[number];

/** Returns an error message, or null when the override value is acceptable. */
export function validateOverride(field: string, value: string, reference: Reference): string | null {
  switch (field) {
    case "association_code":
      return reference.associations.some((a) => a.code === value) ? null : "Unknown association.";
    case "category":
      return value !== "unknown" && (CATEGORIES as readonly string[]).includes(value) ? null : "Unknown category.";
    case "urgency":
      return (URGENCIES as readonly string[]).includes(value) ? null : "Unknown urgency.";
    case "responsibility":
      return value === "association" || value === "owner" ? null : "Choose association or owner.";
    case "estimate":
      return parseMoney(value).value === null ? "Enter a single amount such as 1250 or $1,250.00." : null;
    default:
      return "That field cannot be overridden.";
  }
}
