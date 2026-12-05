/** Step 1 of triage: decide what one message says on its own, before looking at any other message. */
import type { Analysis, Flag } from "../extraction";
import { senderKeys, type Signal } from "../linking";
import { responsibilityFor, urgencyFor, type Association } from "../policy";
import { AS_OF, type Hazard, type RequestType, type Responsibility, type Urgency } from "../taxonomy";
import { resolveAssociation, type ResolvedAssociation } from "./association";
import type { Correction, RequestInput } from "./types";

export type Assessment = {
  request: RequestInput;
  reading: Analysis;
  association: ResolvedAssociation;
  type: RequestType;
  typeReason: string;
  categoryReason: string;
  /** The sender says the problem is over. */
  resolved: boolean;
  hazards: Hazard[];
  urgency: { urgency: Urgency; reason: string };
  responsibility: { value: Responsibility; reason: string };
  /** What a person should check. Placement may add more. */
  flags: Flag[];
  /** What is compared when looking for an existing work item. */
  signal: Signal;
};

// Midnight Pacific at the end of the processing date, expressed in UTC.
const END_OF_AS_OF = `${AS_OF.slice(0, 8)}02T08`;
const label = (value: string) => value.replace(/_/g, " ");
// A model sometimes returns its quote already wrapped in quotation marks.
const unquoted = (value: string) => value.trim().replace(/^["“«]+(.*?)["”»]+$/s, "$1");

export function assessMessage(
  request: RequestInput,
  reading: Analysis,
  associations: Association[],
  typeFix: Correction | undefined,
): Assessment {
  const association = resolveAssociation(request, associations);
  const flags = initialFlags(request, reading, association, typeFix);
  const resolved = reading.resolution === "resolved";
  const hazards = [...new Set(reading.hazards.map((h) => h.type))];

  const { type, typeReason, flag } = decideType(reading, hazards, resolved, typeFix);
  if (flag) flags.push(flag);
  if (reading.resolution === "partially_resolved") {
    flags.push({
      code: "partially_resolved",
      message: "Reported as only partly or temporarily resolved; left open.",
    });
  }

  const isActiveMaintenance = type === "maintenance" && !resolved;
  const urgency = isActiveMaintenance
    ? urgencyFor({ hazards, cosmetic: reading.cosmetic_only, informational: reading.informational_only })
    : {
        urgency: "low" as Urgency,
        reason: resolved ? "Reports that the problem is over." : "Not a maintenance request.",
      };
  const quotes = reading.hazards.map((h) => `"${unquoted(h.evidence)}"`).join(", ");
  if (quotes && isActiveMaintenance) urgency.reason += ` Quoted: ${quotes}.`;

  const responsibility =
    type === "maintenance"
      ? responsibilityFor(reading.component, reading.location)
      : { value: "not_applicable" as Responsibility, reason: "Not a maintenance request." };

  // No vendor is sent to an owner item, but a person must still see an emergency inside a home.
  if (urgency.urgency === "emergency" && responsibility.value === "owner") {
    flags.push({
      code: "emergency_in_unit",
      message:
        "Emergency inside a unit. Contact the owner now and check whether neighbours or common property are at risk.",
    });
  }

  return {
    request,
    reading,
    association,
    type,
    typeReason,
    categoryReason: explainCategory(reading, type, resolved),
    resolved,
    hazards,
    urgency,
    responsibility,
    flags,
    signal: toSignal(request, reading, association),
  };
}

function initialFlags(
  request: RequestInput,
  reading: Analysis,
  association: ResolvedAssociation,
  typeFix: Correction | undefined,
): Flag[] {
  // A person settling the type answers the model's doubts about it.
  const flags = reading.flags.filter(
    (f) => !(typeFix && (f.code === "type_disagreement" || f.code === "type_from_keywords")),
  );
  if (request.receivedAt && request.receivedAt >= END_OF_AS_OF) {
    flags.push({ code: "received_after_as_of", message: "Received after the processing date; check the date." });
  }
  if (request.receivedNote) flags.push({ code: "received_time_interpreted", message: request.receivedNote });
  if (!request.receivedAt) {
    flags.push({ code: "no_received_time", message: "Received time unknown; linking order may be wrong." });
  }
  if (!association.code) flags.push({ code: "association_unknown", message: association.reason });
  return flags;
}

function decideType(
  reading: Analysis,
  hazards: Hazard[],
  resolved: boolean,
  typeFix: Correction | undefined,
): { type: RequestType; typeReason: string; flag?: Flag } {
  const type = reading.request_type;
  if (typeFix) return { type: typeFix.value as RequestType, typeReason: `Set by ${typeFix.actor}: ${typeFix.note}` };

  const typeReason = reading.summary_en
    ? `Read as ${label(type)}: ${reading.summary_en}`
    : `Wording indicates ${label(type)}.`;
  if (type === "maintenance" || !hazards.length || resolved) return { type, typeReason };

  // An invoice describes work already done, so a hazard in it does not open a dispatch.
  if (type === "vendor_invoice") {
    const message = "A vendor invoice mentions a hazard. Confirm nothing is still active.";
    return { type, typeReason, flag: { code: "mixed_message", message } };
  }
  return {
    type: "maintenance",
    typeReason: `Describes a hazard, so it is queued as maintenance; it also reads as ${label(type)}.`,
    flag: { code: "mixed_message", message: `Reads as ${label(type)} but also describes a hazard. Handle both.` },
  };
}

function explainCategory(reading: Analysis, type: RequestType, resolved: boolean): string {
  if (type !== "maintenance" && !resolved) return "Not a maintenance request.";
  if (reading.category === "unknown") return "The message does not say what kind of work is needed.";
  const subject = reading.component === "unknown" ? reading.category : label(reading.component);
  return `Concerns ${subject}: ${reading.category} work.`;
}

function toSignal(request: RequestInput, reading: Analysis, association: ResolvedAssociation): Signal {
  return {
    associationCode: association.conflict ? null : association.code,
    category: reading.category,
    component: reading.component,
    address: association.address,
    senders: senderKeys({ name: request.senderName, email: request.senderEmail, phone: request.senderPhone }),
    message: request.message,
    at: request.receivedAt ? Date.parse(request.receivedAt) : null,
    isUpdate: reading.refers_to_earlier || reading.resolution !== "none",
  };
}
