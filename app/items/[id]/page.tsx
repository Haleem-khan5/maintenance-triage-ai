import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { STATUS_LABEL } from "../../../src/web/format";
import { parseFilter } from "../../../src/web/filters";
import { itemDetail, queue } from "../../../src/web/queries";
import { Notices } from "../../components/Notices";
import { ActionsPanel } from "./actions/ActionsPanel";
import { DecisionFacts } from "./components/DecisionFacts";
import { History } from "./components/History";
import { Messages } from "./components/Messages";
import { Pager } from "./components/Pager";
import { ReviewReasons } from "./components/ReviewReasons";
import { approveProps, correctionProps, decisionFacts, overrideOptions, timeline } from "./view-model";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> };

export default async function ItemPage({ params, searchParams }: Props) {
  const detail = await itemDetail(decodeURIComponent((await params).id));
  if (!detail) notFound();

  // "from" carries the queue filters. It is parsed, never used as a link target as written.
  const { from } = await searchParams;
  const view = parseFilter(Object.fromEntries(new URLSearchParams(typeof from === "string" ? from : "")));
  const ids = (await queue(view)).map((row) => row.id);

  const { item, messages, reference, notifications } = detail;
  const decision = item.decision;
  const association = reference.associations.find((a) => a.code === decision.associationCode);
  const actor = (await cookies()).get("actor")?.value ?? "";

  return (
    <>
      <Pager ids={ids} current={item.id} view={view} />
      <div className="item-head">
        <h1>{item.facts.title || item.id}</h1>
        <span className={`badge ${decision.urgency}`}>{decision.urgency}</span>
        <span className={`badge status-${decision.status}`}>{STATUS_LABEL[decision.status]}</span>
        <span className="muted">{item.id}</span>
        <a href="#actions" className="button small jump">
          Go to actions ↓
        </a>
      </div>

      <div className="detail">
        <div className="detail-main">
          <ReviewReasons decision={decision} />
          <DecisionFacts facts={decisionFacts(detail, association)} estimates={item.facts.estimates} />
          <Messages messages={messages} item={decision} />
          {notifications.length > 0 && (
            <section className="panel">
              <h2>Replies and alerts</h2>
              <p className="muted">This app does not send them.</p>
              <Notices notices={notifications} actor={actor} />
            </section>
          )}
        </div>

        <aside className="panel detail-side" id="actions">
          <ActionsPanel
            common={{ workItemId: item.id, signature: decision.signature, actor }}
            closed={decision.status === "closed"}
            approve={approveProps(detail)}
            options={overrideOptions(reference)}
            corrections={correctionProps(detail)}
          />
        </aside>

        <History entries={timeline(detail)} />
      </div>
    </>
  );
}
