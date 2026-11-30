// A form that submits before React has loaded must never put typed text into the address bar.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sources(path) : path.endsWith(".tsx") ? [path] : [];
  });

describe("forms that change data", () => {
  it("all declare method post (the search filters are the one read-only exception)", () => {
    const forms = sources("app").flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/<form\b[\s\S]*?>/g)].map((m) => ({ file, tag: m[0] })),
    );
    expect(forms.length).toBeGreaterThanOrEqual(4);
    const unsafe = forms.filter(
      ({ file, tag }) => !file.endsWith("QueueFilters.tsx") && !tag.includes('method="post"'),
    );
    expect(unsafe.map((f) => f.file)).toEqual([]);
  });
});
