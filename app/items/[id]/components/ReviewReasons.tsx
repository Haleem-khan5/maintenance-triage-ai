import type { WorkItemDecision } from "../../../../src/domain/work-item";

export function ReviewReasons({ decision }: { decision: WorkItemDecision }) {
  if (decision.status !== "needs_review") return <p className="panel">{decision.statusReason}</p>;
  const reasons = [...new Set([...decision.blockers, ...decision.flags.map((f) => f.message)])];
  return (
    <section className="panel review">
      <h2>Why a person needs to look</h2>
      <ul>
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </section>
  );
}
