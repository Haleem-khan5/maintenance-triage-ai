import Link from "next/link";
import { itemHref, queueHref, type QueueFilter } from "../../../../src/web/filters";

/** Back to the list the manager came from, and step through it. */
export function Pager({ ids, current, view }: { ids: string[]; current: string; view: QueueFilter }) {
  const at = ids.indexOf(current);
  return (
    <nav className="pager" aria-label="Item navigation">
      <Link href={queueHref(view)} className="button ghost small">
        ← Queue
      </Link>
      {/* An action can move the item out of that list; then there is nothing to step through. */}
      {at >= 0 && (
        <span className="pager-steps">
          <span className="muted">
            {at + 1} of {ids.length}
          </span>
          <Step to={ids[at - 1]} view={view} arrow="‹" label="Previous" />
          <Step to={ids[at + 1]} view={view} arrow="›" label="Next" />
        </span>
      )}
    </nav>
  );
}

function Step({ to, view, arrow, label }: { to?: string; view: QueueFilter; arrow: string; label: string }) {
  const body = (
    <>
      <span aria-hidden="true">{arrow}</span>
      <span className="pager-label">{label}</span>
    </>
  );
  if (!to) {
    return (
      <span className="button ghost small disabled" aria-disabled="true">
        {body}
      </span>
    );
  }
  return (
    <Link href={itemHref(to, view)} className="button ghost small" aria-label={`${label} item`}>
      {body}
    </Link>
  );
}
