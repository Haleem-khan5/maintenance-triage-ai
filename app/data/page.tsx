import Link from "next/link";
import { dataIssues } from "../../src/web/queries";

export const dynamic = "force-dynamic";

export default async function Data({ searchParams }: { searchParams: Promise<{ file?: string }> }) {
  const all = await dataIssues();
  const wanted = (await searchParams).file;
  const files = [...new Set(all.map((i) => i.source_file))];
  const file = files.find((f) => f === wanted);
  const issues = file ? all.filter((i) => i.source_file === file) : all;
  const chip = (key: string | undefined, label: string, n: number) => (
    <Link key={label} href={key ? `/data?file=${encodeURIComponent(key)}` : "/data"} className="chip" aria-current={file === key ? "true" : undefined} scroll={false}>
      <strong>{n}</strong> {label}
    </Link>
  );

  return (
    <>
      <h1 className="sr-only">Data problems found</h1>
      <div className="chips" role="group" aria-label="Filter by file" style={{ textTransform: "none" }}>
        {chip(undefined, "All", all.length)}
        {files.map((f) => chip(f, f.replace(/\.[^.]+$/, ""), all.filter((i) => i.source_file === f).length))}
      </div>
      <p className="result-line">Problems found while loading the files, and what was done. Row numbers count the header as row 1.</p>
      {issues.length === 0 ? <p className="empty">No data problems were recorded.</p> : (
        <table className="stack">
          <colgroup><col style={{ width: "17%" }} /><col style={{ width: "12%" }} /><col style={{ width: "17%" }} /><col style={{ width: "27%" }} /><col /></colgroup>
          <thead><tr><th>Where</th><th>Field</th><th>Raw value</th><th>Problem</th><th>What we did</th></tr></thead>
          <tbody>{issues.map((i) => (
            <tr key={i.id}>
              <td>{i.source_file} <span className="muted">{i.source_row ? `row ${i.source_row}` : "whole file"}</span></td>
              <td data-label="Field">{i.source_row || i.field !== "file" ? i.field : "—"}</td>
              <td data-label="Raw">{i.raw_value || "(blank)"}</td>
              <td className="main"><strong>{i.problem}</strong></td>
              <td className="main">{i.resolution}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </>
  );
}
