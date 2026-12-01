import type { Urgency } from "./taxonomy";
import { isDeskSender } from "./text";

/** Drafts the reply for a problem that is the owner's responsibility. It is a draft: nothing is sent. */
export function ownerReply(request: { senderName: string | null }, urgency: Urgency, hazards: string[]): string {
  const firstName = isDeskSender(request.senderName) ? undefined : request.senderName?.split(" ")[0];
  return [
    `Hi${firstName ? ` ${firstName}` : ""}, thanks for your message.`,
    "From what you described, this is inside your unit and is the owner's responsibility, " +
      "so the association will not send a vendor.",
    `Please contact a licensed contractor.${safetyAdvice(urgency, hazards)}`,
    "If you believe shared plumbing, the roof or another common area is involved, reply and tell us what you see.",
  ].join(" ");
}

function safetyAdvice(urgency: Urgency, hazards: string[]): string {
  if (hazards.includes("gas")) {
    return " If you smell gas, leave the home now and call 911 or your gas utility from outside.";
  }
  if (urgency !== "emergency") return "";
  return (
    " Because this sounds active, please make the area safe, shut off the water or power at its source if you " +
    "can do so safely, and call 911 if anyone is at risk."
  );
}
