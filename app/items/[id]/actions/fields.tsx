"use client";

/** Pieces shared by the action forms. */
import { startTransition, type FormEvent } from "react";
import type { ActionState } from "../../../actions";

export type Common = { workItemId: string; signature: string };

/** Submitted by hand: with action={...} React empties the form, so a refusal would lose the typed note. */
export const submitKeepingInput = (submit: (data: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  startTransition(() => submit(data));
};

export function Identity({ common }: { common: Common }) {
  return (
    <>
      <input type="hidden" name="workItemId" value={common.workItemId} />
      <input type="hidden" name="signature" value={common.signature} />
      {/* Never prefilled: the reviewer login is shared, so a remembered name could record the wrong person. */}
      <label>
        Your name
        <input name="actor" required minLength={2} autoComplete="off" placeholder="Recorded with this action" />
      </label>
    </>
  );
}

export function Outcome({ state }: { state: ActionState }) {
  if (state.error) {
    return (
      <p className="error" role="alert">
        {state.error}
      </p>
    );
  }
  return null;
}

export function Select({ name, choices, ...rest }: { name: string; choices: [string, string][] } & SelectProps) {
  return (
    <select name={name} {...rest}>
      {choices.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}

type SelectProps = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "name">;
