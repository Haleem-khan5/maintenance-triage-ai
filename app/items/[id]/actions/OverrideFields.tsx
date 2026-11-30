"use client";

import { useState } from "react";
import { Select } from "./fields";

export type OverrideOptions = Record<string, { label: string; values: [string, string][] | null }>;

export function OverrideFields({ options }: { options: OverrideOptions }) {
  const [field, setField] = useState(Object.keys(options)[0]);
  const { values } = options[field];
  const fields = Object.entries(options).map(([key, o]): [string, string] => [key, o.label]);
  return (
    <>
      <label>
        What is wrong?
        <Select name="field" choices={fields} value={field} onChange={(e) => setField(e.target.value)} />
      </label>
      <label>
        Correct value
        {values ? (
          <Select key={field} name="newValue" choices={values} />
        ) : (
          <input key={field} name="newValue" placeholder="e.g. 1,250.00" inputMode="decimal" required />
        )}
      </label>
      <label>
        Why? (required)
        <textarea name="note" rows={2} required />
      </label>
    </>
  );
}
