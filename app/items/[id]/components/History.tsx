import { when } from "../../../../src/web/format";
import type { timeline } from "../view-model";

export function History({ entries }: { entries: ReturnType<typeof timeline> }) {
  return (
    <section className="panel detail-log">
      <h2>History</h2>
      {entries.length === 0 ? (
        <p className="muted">No one has acted on this item yet.</p>
      ) : (
        <ol className="log">
          {entries.map((entry, i) => (
            <li key={i}>
              <strong>{entry.actor}</strong> {entry.what} on {when(entry.at)}.{entry.note && ` Note: ${entry.note}`}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
