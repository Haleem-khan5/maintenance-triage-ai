import type { RequestDecision } from "../../../../src/domain/triage/types";
import { unshownWarnings, when, words } from "../../../../src/web/format";
import type { ItemDetail } from "../../../../src/web/queries";
import { Warnings } from "../../../components/Warnings";

type Message = ItemDetail["messages"][number];

export function Messages({ messages, item }: { messages: Message[]; item: ItemDetail["item"]["decision"] }) {
  return (
    <section className="panel">
      <h2>Original messages ({messages.length})</h2>
      {messages.map((m) => (
        <article key={m.id} className="message">
          <MessageHeader message={m} />
          {/* Rendered as text: message content is untrusted. */}
          <blockquote>{m.message || "(empty message)"}</blockquote>
          {m.decision && (
            <>
              <Warnings reasons={unshownWarnings(m.id, m.decision.reviewReasons, item)} />
              {m.decision.extraction.summary_en && <p>In English: {m.decision.extraction.summary_en}</p>}
              <p className="muted">
                {words(m.decision.linkType)}: {m.decision.linkReason} Read by{" "}
                {m.decision.extractionSource === "llm" ? "AI model, checked by rules" : "keyword rules only"}.
              </p>
              <MessageDecisions decision={m.decision} />
            </>
          )}
        </article>
      ))}
    </section>
  );
}

function MessageHeader({ message: m }: { message: Message }) {
  const contact = [m.sender_email, m.sender_phone].filter(Boolean).join(", ");
  const parts = [
    when(m.received_at),
    m.channel ? words(m.channel) : "channel unknown",
    `${m.sender_name ?? "sender unknown"}${contact ? ` (${contact})` : ""}`,
    m.address ?? "no address",
  ];
  return (
    <div className="muted">
      <strong>{m.id}</strong> · {parts.join(" · ")}
    </div>
  );
}

function MessageDecisions({ decision: d }: { decision: RequestDecision }) {
  const rows: [string, string, string][] = [
    ["Request type", words(d.requestType), d.typeReason],
    ["Send to", words(d.routeTo), "Follows from the request type."],
    ["Association", d.associationCode ?? "unknown", d.associationReason],
    ["Kind of work", words(d.category), d.categoryReason],
    ["Urgency", d.urgency, d.urgencyReason],
    ["Responsibility", words(d.responsibility), d.responsibilityReason],
    ["Linked item", d.workItemId ?? "none", d.linkReason],
    ["Vendor", d.vendor, d.vendorReason],
    ["Approval", words(d.approvalPath), d.approvalReason],
  ];
  return (
    <details>
      <summary>All decisions for this message</summary>
      <p className="muted">As the pipeline decided them, before any approval or override on the item.</p>
      <dl className="message-facts">
        {rows.map(([label, value, why]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <strong>{value}</strong> {why}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
