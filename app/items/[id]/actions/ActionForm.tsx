"use client";

import { useActionState, useRef } from "react";
import { submitAction, type ActionState } from "../../../actions";
import { Identity, Outcome, submitKeepingInput, type Common } from "./fields";

type Props = {
  common: Common;
  action: "approve" | "override" | "close" | "reopen";
  button: string;
  hidden: boolean;
  onResult: (state: ActionState) => void;
  children?: React.ReactNode;
};

const TYPED_FIELDS = 'textarea, input[name="newValue"], input[name="boardReference"]';
const BUTTON_STYLE: Partial<Record<Props["action"], string>> = { approve: "go", close: "danger" };

/** The shell of every change to a work item: who, what, and the server's answer. */
export function ActionForm({ common, action, button, hidden, onResult, children }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const [state, submit, pending] = useActionState<ActionState, FormData>(async (previous, data) => {
    const result = await submitAction(previous, data);
    // Clear what was typed only once it is saved, so a second click cannot record the same change again.
    if (result.done) {
      form.current?.querySelectorAll<HTMLInputElement>(TYPED_FIELDS).forEach((field) => {
        field.value = "";
      });
    }
    onResult(result);
    return result;
  }, {});

  return (
    <form method="post" ref={form} className="action" hidden={hidden} onSubmit={submitKeepingInput(submit)}>
      <Identity common={common} />
      <input type="hidden" name="action" value={action} />
      {children}
      <button className={`button wide ${BUTTON_STYLE[action] ?? ""}`} disabled={pending}>
        {pending ? "Saving…" : button}
      </button>
      <Outcome state={state} />
    </form>
  );
}
