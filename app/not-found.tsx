import Link from "next/link";

export default function NotFound() {
  return (
    <div className="empty">
      <h1>Not found</h1>
      <p>That page or work item does not exist. It may have changed in a newer pipeline run.</p>
      <p>
        <Link href="/">Back to the work queue</Link>
      </p>
    </div>
  );
}
