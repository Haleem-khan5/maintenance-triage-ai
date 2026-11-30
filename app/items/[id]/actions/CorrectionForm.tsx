"use client";

import { useActionState, useState } from "react";
import { submitCorrection, type ActionState } from "../../../actions";
import { Identity, Outcome, Select, submitKeepingInput, type Common } from "./fields";

export type CorrectionOptions = {
  messages: { id: string; type: string; first: boolean }[];
  types: [string, string][];
  targets: { id: string; title: string }[];
};

/** Fixes how a message was understood or grouped. The rules then decide again. */
export function CorrectionForm({
  common,
  options,
  hidden,
}: {
  common: Common;
  options: CorrectionOptions;
  hidden: boolean;
}) {
  const [state, submit, pending] = useActionState<ActionState, FormData>(submitCorrection, {});
  const later = options.messages.filter((m) => !m.first);
  const kinds: [string, string][] = [["set_type", "A message has the wrong request type"]];
  if (later.length) kinds.push(["split", "A message does not belong here"]);
  if (options.targets.length) kinds.push(["merge", "This is the same issue as another item"]);
  const [chosen, setKind] = useState("set_type");
  const kind = kinds.some(([key]) => key === chosen) ? chosen : "set_type";

  return (
    <form method="post" className="action" hidden={hidden} onSubmit={submitKeepingInput(submit)}>
      <Identity common={common} />
      <label>
        What is wrong?
        <Select name="kind" choices={kinds} value={kind} onChange={(e) => setKind(e.target.value)} />
      </label>
      {kind === "set_type" && <TypeFields options={options} />}
      {kind === "split" && (
        <label>
          Message to separate
          <Select name="splitMessage" choices={later.map((m) => [m.id, m.id])} />
        </label>
      )}
      {kind === "merge" && (
        <>
          <label>
            Move everything here into
            <Select
              name="targetItemId"
              choices={options.targets.map((t) => [t.id, `${t.id}: ${t.title.slice(0, 50)}`])}
            />
          </label>
          <p className="muted">Overrides made on this item do not carry over to the other one.</p>
        </>
      )}
      <label>
        Why? (required)
        <textarea name="note" rows={2} required />
      </label>
      <button className="button wide" disabled={pending}>
        {pending ? "Applying…" : "Apply correction"}
      </button>
      <Outcome state={state} />
      {state.done && (
        <p className="done" role="status">
          {state.done}
        </p>
      )}
    </form>
  );
}

function TypeFields({ options }: { options: CorrectionOptions }) {
  const [messageId, setMessageId] = useState(options.messages[0]?.id);
  const message = options.messages.find((m) => m.id === messageId) ?? options.messages[0];
  return (
    <>
      <label>
        Message
        <Select
          name="typeMessage"
          choices={options.messages.map((m) => [m.id, m.id])}
          value={message?.id}
          onChange={(e) => setMessageId(e.target.value)}
        />
      </label>
      <label>
        It is really
        <Select key={message?.id} name="requestType" choices={options.types.filter(([t]) => t !== message?.type)} />
      </label>
    </>
  );
}
