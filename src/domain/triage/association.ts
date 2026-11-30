/** Which of the associations a message belongs to, and whether the record can be trusted. */
import type { Association } from "../policy";
import { parseAddress, type ParsedAddress } from "../values";
import type { RequestInput } from "./types";

export type ResolvedAssociation = {
  code: string | null;
  address: ParsedAddress;
  /** Set when the stated code and the street disagree; nothing is dispatched until a person confirms. */
  conflict: string | null;
  reason: string;
};

export function resolveAssociation(request: RequestInput, associations: Association[]): ResolvedAssociation {
  const allStreets = associations.flatMap((a) => a.streets);
  // Only the address column is used to check the code. The message body is untrusted text.
  const address = parseAddress(request.address, allStreets);
  const byStreet = address.street ? associations.filter((a) => a.streets.includes(address.street!)) : [];
  const stated = associations.find((a) => a.code === request.associationCode);
  const resolved = (code: string | null, reason: string, conflict: string | null = null) => ({
    code,
    address,
    reason,
    conflict,
  });

  if (stated) {
    if (byStreet.length && !byStreet.some((a) => a.code === stated.code)) {
      const other = byStreet.map((a) => a.code).join("/");
      return resolved(
        stated.code,
        `Record says ${stated.code}; address points to ${other}. Not trusted until confirmed.`,
        `Association conflict: the record says ${stated.code} but the street belongs to ${other}.`,
      );
    }
    return resolved(
      stated.code,
      byStreet.length
        ? `Code ${stated.code} on the record matches the street.`
        : `Code ${stated.code} on the record (street could not be checked).`,
    );
  }
  if (byStreet.length === 1) {
    const problem = request.associationCodeRaw
      ? `Unrecognized code "${request.associationCodeRaw}"`
      : "No code on the record";
    return resolved(byStreet[0].code, `${problem}; only ${byStreet[0].code} has this street.`);
  }
  return resolved(
    null,
    byStreet.length > 1 ? "No code, and several associations have this street." : "No usable code or street.",
  );
}
