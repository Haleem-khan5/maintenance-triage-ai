export type ApproveOptions = {
  vendors: { id: string; name: string }[];
  suggested: string | null;
  needsBoard: boolean;
  needsNote: boolean;
  owner: boolean;
  blockers: string[];
};

export function ApproveFields({ approve }: { approve: ApproveOptions }) {
  return (
    <>
      {/* Listed in the open rather than in a dropdown: there are only a few, and nothing can cover them. */}
      {!approve.owner && (
        <fieldset className="choices">
          <legend>Vendor (only eligible vendors are listed)</legend>
          {approve.vendors.length === 0 && <p className="none">No eligible vendor, so nothing can be dispatched.</p>}
          {approve.vendors.map((v) => (
            <label key={v.id} className="choice">
              <input type="radio" name="vendorId" value={v.id} defaultChecked={v.id === approve.suggested} />
              <span>{v.name}</span>
            </label>
          ))}
        </fieldset>
      )}
      {approve.needsBoard && (
        <label>
          Board approval reference
          <input name="boardReference" placeholder="Meeting date or resolution" />
        </label>
      )}
      <label>
        {approve.needsNote ? "Note (required: how did you check the review flags?)" : "Note (optional)"}
        <textarea name="note" rows={2} required={approve.needsNote} />
      </label>
    </>
  );
}
