import type { EstimateFact } from "./types";

/** Which amount applies. Two different quotes, or one that cannot be read, is a question for a person. */
export function resolveEstimate(estimates: EstimateFact[], override: number | null) {
  if (override !== null) return { cents: override, conflict: false };
  const amounts = [...new Set(estimates.map((e) => e.amountCents).filter((c): c is number => c !== null))];
  const hasUnreadable = estimates.some((e) => e.amountCents === null);
  const conflict = amounts.length > 1 || (amounts.length === 1 && hasUnreadable);
  return { cents: conflict ? null : (amounts[0] ?? null), conflict };
}
