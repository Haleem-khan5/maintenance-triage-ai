"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/", "Work queue", "Queue"],
  ["/why", "Why a person", "Why"],
  ["/messages", "All messages", "Messages"],
  ["/outbox", "Replies & alerts", "Outbox"],
  ["/data", "Data problems", "Data"],
];

export function Nav({ label }: { label?: string }) {
  const path = usePathname();
  const current = (href: string) => (href === "/" ? path === "/" || path.startsWith("/items") : path.startsWith(href));
  return (
    <header className="topbar">
      <div className="topbar-in">
        <Link href="/" className="brand">
          Maintenance triage
        </Link>
        <nav aria-label="Main">
          {LINKS.map(([href, long, short]) => (
            <Link key={href} href={href} aria-current={current(href) ? "page" : undefined}>
              <span className="long">{long}</span>
              <span className="short">{short}</span>
            </Link>
          ))}
        </nav>
        <div className="topbar-meta">
          {label && <span className="badge status-needs_review">{label}</span>}
          <span className="muted">As of Nov 1, 2026</span>
        </div>
      </div>
    </header>
  );
}
