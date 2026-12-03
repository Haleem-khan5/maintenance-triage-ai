import Link from "next/link";
import { gapReport, type OpenWorkItem } from "../../src/domain/review-causes";
import { itemHref, parseFilter } from "../../src/web/filters";
import { queue, reference } from "../../src/web/queries";

export const dynamic = "force-dynamic";

const view = parseFilter({});

function ItemLinks({ items }: { items: { item: OpenWorkItem; onlyThis?: boolean }[] }) {
  return (
    <ul className="gap-items">
      {items.map(({ item, onlyThis }) => (
        <li key={item.id}>
          <Link href={itemHref(item.id, view)}>{item.id}</Link>{" "}
          <span className={`badge ${item.decision.urgency}`}>{item.decision.urgency}</span>{" "}
          <span>{item.facts.title}</span>
          {onlyThis === false && <span className="muted"> · also needs something else</span>}
        </li>
      ))}
    </ul>
  );
}

export default async function Why() {
  const report = gapReport(await queue(view), await reference());
  const settled = [
    { title: "Ready: only approval is left", items: report.ready },
    { title: "Read the flags, then approve", items: report.checkOnly },
  ];

  return (
    <>
      <h1>Why a person is still needed</h1>
      <p className="result-line">
        {report.total} unfinished items: {report.waiting.length} waiting on information or a decision,{" "}
        {report.checkOnly.length} with only flags to read, {report.ready.length} ready to approve. Nothing is approved
        automatically.
      </p>

      {report.gaps.length === 0 ? (
        <p className="empty">Nothing is waiting on missing information or a decision.</p>
      ) : (
        <table className="stack">
          <colgroup>
            <col style={{ width: "38%" }} />
            <col style={{ width: "14%" }} />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th>What would resolve it</th>
              <th>Effect</th>
              <th>Items</th>
            </tr>
          </thead>
          <tbody>
            {report.gaps.map((gap) => (
              <tr key={gap.key}>
                <td className="main">
                  <strong>{gap.title}</strong>
                  <div className="muted">
                    {gap.kind === "information" ? "Missing information. " : "A person’s decision. "}
                    {gap.how}
                  </div>
                </td>
                <td data-label="Effect">
                  {gap.clears > 0 ? (
                    <>
                      <strong>{gap.clears}</strong> ready for approval after this
                    </>
                  ) : (
                    <span className="muted">Other steps remain</span>
                  )}
                </td>
                <td className="main">
                  <ItemLinks items={gap.items} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {settled.map(
        ({ title, items }) =>
          items.length > 0 && (
            <section className="panel" key={title}>
              <h2>
                {title} ({items.length})
              </h2>
              <ItemLinks items={items.map((item) => ({ item }))} />
            </section>
          ),
      )}
    </>
  );
}
