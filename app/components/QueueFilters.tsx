"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { filterQuery, parseFilter, type QueueFilter } from "../../src/web/filters";

/** Search and association apply as soon as they change. Without JavaScript the form still works. */
export function QueueFilters({ values, associations }: { values: QueueFilter; associations: [string, string][] }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [pending, start] = useTransition();

  const apply = () => {
    clearTimeout(timer.current);
    const query = filterQuery(parseFilter(Object.fromEntries(new FormData(form.current!))));
    start(() => router.replace(query ? `/?${query}` : "/", { scroll: false }));
  };

  // Buttons and "Clear" change the URL from outside; keep the controls in step without disturbing typing.
  useEffect(() => {
    for (const [name, value] of [
      ["q", values.search],
      ["association", values.association],
      ["status", values.status],
      ["urgency", values.urgency],
    ]) {
      const field = form.current?.elements.namedItem(name) as HTMLInputElement | null;
      if (field && field !== document.activeElement) field.value = value;
    }
  }, [values]);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <form
      ref={form}
      className="filters"
      role="search"
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <input
        type="search"
        name="q"
        aria-label="Search"
        placeholder="Search address, vendor, ID…"
        defaultValue={values.search}
        maxLength={100}
        onChange={() => {
          clearTimeout(timer.current);
          timer.current = setTimeout(apply, 350);
        }}
      />
      <select name="association" aria-label="Association" defaultValue={values.association} onChange={apply}>
        <option value="">All associations</option>
        {associations.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
      <input type="hidden" name="status" defaultValue={values.status} />
      <input type="hidden" name="urgency" defaultValue={values.urgency} />
      <noscript>
        <button>Apply</button>
      </noscript>
    </form>
  );
}
