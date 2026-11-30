import { money } from "../../../../src/domain/policy";
import type { EstimateFact } from "../../../../src/domain/work-item";
import type { Fact } from "../view-model";

export function DecisionFacts({ facts, estimates }: { facts: Fact[]; estimates: EstimateFact[] }) {
  return (
    <section aria-label="Decisions">
      <dl className="facts">
        {facts.map(({ label, value, why, wide }) => (
          <div key={label} className={wide ? "wide" : ""}>
            <dt>{label}</dt>
            <dd>
              <strong>{value}</strong>
              <div className="because">{why}</div>
            </dd>
          </div>
        ))}
        {estimates.length > 0 && (
          <div className="wide">
            <dt>Estimates received</dt>
            {estimates.map((e) => (
              <dd key={e.id}>
                {e.id}: {money(e.amountCents)} from {e.vendorName ?? "unknown vendor"}
              </dd>
            ))}
          </div>
        )}
      </dl>
    </section>
  );
}
