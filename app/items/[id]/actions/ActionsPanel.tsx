"use client";

import { useState } from "react";
import type { ActionState } from "../../../actions";
import { ActionForm } from "./ActionForm";
import { ApproveFields, type ApproveOptions } from "./ApproveFields";
import { CorrectionForm, type CorrectionOptions } from "./CorrectionForm";
import type { Common } from "./fields";
import { OverrideFields, type OverrideOptions } from "./OverrideFields";

type Props = {
  common: Common;
  closed: boolean;
  approve: ApproveOptions | null;
  options: OverrideOptions;
  corrections: CorrectionOptions | null;
};

export function ActionsPanel({ common, closed, approve, options, corrections }: Props) {
  const tabs = [
    ...(approve ? [["approve", "Approve"]] : []),
    ...(closed ? [] : [["override", "Override"]]),
    ...(corrections ? [["fix", "Fix mistake"]] : []),
    ["close", closed ? "Reopen" : "Close"],
  ];
  const [chosen, setChosen] = useState(tabs[0][0]);
  const tab = tabs.some(([key]) => key === chosen) ? chosen : tabs[0][0];
  // Kept here so the confirmation survives when a saved action removes its own tab.
  const [saved, setSaved] = useState<string>();
  const onResult = (state: ActionState) => setSaved(state.done);
  const open = (key: string) => {
    setChosen(key);
    setSaved(undefined);
  };

  return (
    <>
      <h2>Your actions</h2>
      {saved && (
        <p className="done" role="status">
          {saved}
        </p>
      )}
      {tabs.length > 1 && (
        <div className="tabs" role="tablist">
          {tabs.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => open(key)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {/* Forms stay mounted and are only hidden, so switching tabs does not lose what was typed. */}
      {approve && (
        <>
          {tab === "approve" && approve.blockers.length > 0 && (
            <p className="hint">
              <strong>Resolve before approving:</strong> {approve.blockers.join(" ")}
            </p>
          )}
          <ActionForm
            key={`approve-${common.signature}`}
            common={common}
            action="approve"
            hidden={tab !== "approve"}
            onResult={onResult}
            button={approve.owner ? "Confirm owner reply" : "Approve"}
          >
            <ApproveFields approve={approve} />
          </ActionForm>
        </>
      )}
      {!closed && (
        <ActionForm
          common={common}
          action="override"
          button="Save change"
          hidden={tab !== "override"}
          onResult={onResult}
        >
          <OverrideFields options={options} />
        </ActionForm>
      )}
      {corrections && (
        <CorrectionForm key={common.signature} common={common} options={corrections} hidden={tab !== "fix"} />
      )}
      <ActionForm
        key={`close-${closed}`}
        common={common}
        action={closed ? "reopen" : "close"}
        button={closed ? "Reopen item" : "Close item"}
        hidden={tab !== "close"}
        onResult={onResult}
      >
        <label>
          {closed ? "Note (optional)" : "Why are you closing it? (required)"}
          <textarea name="note" rows={2} required={!closed} />
        </label>
      </ActionForm>
    </>
  );
}
