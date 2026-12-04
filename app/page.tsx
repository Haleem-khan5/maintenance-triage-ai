import Link from "next/link";
import { URGENCIES } from "../src/domain/taxonomy";
import { itemHref, parseFilter, queueHref, type QueueFilter, type StatusFilter } from "../src/web/filters";
import { mainReason, nextStep, waiting, when, words } from "../src/web/format";
import { counts, queue, reference, type ItemRow } from "../src/web/queries";
import { QueueFilters } from "./components/QueueFilters";

export const dynamic = "force-dynamic";

const VIEWS: [StatusFilter, string][] = [
  ["active", "All open"],
  ["needs_review", "Needs review"],
  ["open", "Ready"],
  ["approved", "Approved"],
  ["closed", "Closed"],
];
const IN_VIEW: Record<StatusFilter, string[]> = {
  active: ["needs_review", "open", "approved"],
  needs_review: ["needs_review"],
  open: ["open"],
  approved: ["approved"],
  closed: ["closed"],
};

function Row({ item, filter }: { item: ItemRow; filter: QueueFilter }) {
  const { id, facts, decision: d, opened_at } = item;
  const step = nextStep(d);
  const reason = mainReason(d);
  const age = waiting(d.status, opened_at);
  return (
    <li>
      <Link href={itemHref(id, filter)} className={`row item-row u-${d.urgency}`}>
        <span className="c-issue">
          <span className="title">{facts.title || id}</span>
          <span className="meta">
            {d.kind === "routing_review" ? "routing check" : words(d.category)} · {when(opened_at)}
            {age && (
              <>
                {" "}
                · <b className="nowrap">{age}</b>
              </>
            )}
            {facts.requestIds.length > 1 && (
              <>
                {" "}
                · <b>{facts.requestIds.length} messages</b>
              </>
            )}{" "}
            · <span className="nowrap">{id}</span>
          </span>
        </span>
        <span className="c-where">{d.associationCode ?? "Unknown"}</span>
        <span className="c-need">
          <span className={`step step-${step.tone}`}>{step.label}</span>
          {reason !== step.label && <span className="why">{reason}</span>}
        </span>
        <span className={`c-vendor ${d.vendorText === "no eligible vendor" ? "warn" : ""}`}>{d.vendorText}</span>
        <span className="c-go" aria-hidden="true">
          ›
        </span>
      </Link>
    </li>
  );
}

export default async function Queue({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filter = parseFilter(await searchParams);
  const [items, ref, totals] = await Promise.all([queue(filter), reference(), counts(filter.association)]);
  const sum = (keep: (r: (typeof totals)[number]) => boolean) => totals.filter(keep).reduce((n, r) => n + r.n, 0);
  const narrowed = Boolean(filter.association || filter.urgency || filter.search);
  const groups = URGENCIES.map((u) => ({ urgency: u, items: items.filter((i) => i.decision.urgency === u) })).filter(
    (g) => g.items.length,
  );
  const everything: QueueFilter = { association: "", status: filter.status, urgency: "", search: "" };

  return (
    <>
      <h1 className="sr-only">Work queue</h1>

      <nav className="views" aria-label="Status">
        {VIEWS.map(([status, label]) => (
          <Link
            key={status}
            href={queueHref({ ...filter, status })}
            aria-current={filter.status === status ? "page" : undefined}
            scroll={false}
          >
            <span>{label}</span> <b>{sum((r) => IN_VIEW[status].includes(r.status))}</b>
          </Link>
        ))}
      </nav>

      <div className="toolbar">
        <div className="urgencies" role="group" aria-label="Urgency">
          {URGENCIES.map((u) => {
            const on = filter.urgency === u;
            return (
              // Pressing the selected urgency again switches it off.
              <Link
                key={u}
                href={queueHref({ ...filter, urgency: on ? "" : u })}
                className={`urgency u-${u}`}
                aria-current={on ? "true" : undefined}
                scroll={false}
              >
                <i aria-hidden="true" />
                <span>{u}</span> <b>{sum((r) => r.urgency === u && IN_VIEW[filter.status].includes(r.status))}</b>
                {on && <em aria-hidden="true">×</em>}
              </Link>
            );
          })}
        </div>
        <QueueFilters values={filter} associations={ref.associations.map((a) => [a.code, `${a.code} – ${a.name}`])} />
      </div>

      {/* The count is only worth screen space when filters hide something; screen readers always hear it. */}
      <p className={narrowed ? "result-line" : "sr-only"} role="status">
        {items.length} matching item{items.length === 1 ? "" : "s"}
        {narrowed && (
          <Link href={queueHref(everything)} className="button ghost small">
            Clear filters
          </Link>
        )}
      </p>

      {items.length === 0 ? (
        <div className="empty">
          <p>Nothing here{narrowed ? " matches these filters" : ""}.</p>
          <Link href="/" className="button ghost">
            Show all open items
          </Link>
        </div>
      ) : (
        <div className="list">
          <div className="row row-head" aria-hidden="true">
            <span>Issue</span>
            <span>Where</span>
            <span>Next step</span>
            <span>Vendor</span>
            <span />
          </div>
          {groups.map((group) => (
            <section key={group.urgency} aria-labelledby={`group-${group.urgency}`}>
              <h2 id={`group-${group.urgency}`} className={`group u-${group.urgency}`}>
                {group.urgency} <b>{group.items.length}</b>
              </h2>
              <ul>
                {group.items.map((item) => (
                  <Row key={item.id} item={item} filter={filter} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
