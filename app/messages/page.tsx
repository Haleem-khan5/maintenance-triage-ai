import Link from "next/link";
import { ROUTES, type RequestType } from "../../src/domain/taxonomy";
import { SHORT_STATUS, when, words } from "../../src/web/format";
import { allMessages } from "../../src/web/queries";
import { Warnings } from "../components/Warnings";

export const dynamic = "force-dynamic";

export default async function Messages({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const all = await allMessages();
  const wanted = (await searchParams).type;
  const types = (Object.keys(ROUTES) as RequestType[]).filter((t) => all.some((r) => r.decision.requestType === t));
  const type = types.find((t) => t === wanted);
  const rows = type ? all.filter((r) => r.decision.requestType === type) : all;
  const chip = (key: string | undefined, label: string, n: number) => (
    <Link
      key={label}
      href={key ? `/messages?type=${key}` : "/messages"}
      className="chip"
      aria-current={type === key ? "true" : undefined}
      scroll={false}
    >
      <strong>{n}</strong> {label}
    </Link>
  );

  return (
    <>
      <h1 className="sr-only">All messages</h1>
      <div className="chips" role="group" aria-label="Filter by type">
        {chip(undefined, "All", all.length)}
        {types.map((t) => chip(t, words(t), all.filter((r) => r.decision.requestType === t).length))}
      </div>
      <p className="result-line">Every inbound message, including those routed away from maintenance.</p>
      <table className="stack">
        <colgroup>
          <col />
          <col style={{ width: "19%" }} />
          <col style={{ width: "17%" }} />
          <col style={{ width: "14%" }} />
        </colgroup>
        <thead>
          <tr>
            <th>Message</th>
            <th>Send to</th>
            <th>Work item</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.item_status === "needs_review" ? "flagged" : ""}>
              <td className="main">
                <strong>{r.id}</strong>{" "}
                <span className="muted">
                  {when(r.received_at)} · {words(r.decision.requestType)}
                </span>
                <div>{r.message || "(empty message)"}</div>
                {/* Items waiting for review already list these on their own page. */}
                {r.item_status !== "needs_review" && <Warnings reasons={r.decision.reviewReasons} />}
              </td>
              <td data-label="Send to">{words(r.decision.routeTo)}</td>
              <td data-label="Item">
                {r.work_item_id ? (
                  <Link href={`/items/${encodeURIComponent(r.work_item_id)}`}>{r.work_item_id}</Link>
                ) : (
                  "none"
                )}{" "}
                <span className="muted">{words(r.decision.linkType)}</span>
              </td>
              <td>
                {r.item_status ? (
                  <span className={`badge status-${r.item_status}`}>{SHORT_STATUS[r.item_status]}</span>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
