"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";
import { when } from "../../src/web/format";
import type { Notification } from "../../src/web/queries";
import { submitSent, type ActionState } from "../actions";

const TITLE = { owner_reply: "Reply to the owner", manager_emergency: "Emergency notice to the manager" };

function Notice({ notice, actor, showItem }: { notice: Notification; actor: string; showItem: boolean }) {
  const [state, submit, pending] = useActionState<ActionState, FormData>(submitSent, {});
  const waiting = notice.status === "not_sent";
  return (
    <article className="notice">
      <div className="notice-head">
        <strong>{TITLE[notice.kind]}</strong>
        <span className={`badge ${waiting ? "status-needs_review" : "status-approved"}`}>
          {waiting ? "Not sent" : "Sent outside this app"}
        </span>
        {showItem && notice.work_item_id && (
          <Link href={`/items/${encodeURIComponent(notice.work_item_id)}`}>{notice.work_item_id}</Link>
        )}
      </div>
      <div className="muted">
        To: {notice.recipient ?? "no contact on record"} · from {notice.request_id}
      </div>
      <blockquote>{notice.body}</blockquote>
      {waiting ? (
        <form
          method="post"
          className="notice-form"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            startTransition(() => submit(data));
          }}
        >
          <input type="hidden" name="notificationId" value={notice.id} />
          <input
            name="actor"
            aria-label="Your name"
            placeholder="Your name"
            required
            minLength={2}
            defaultValue={actor}
          />
          <button className="button ghost" disabled={pending}>
            I sent this myself
          </button>
          {state.error && (
            <p className="error" role="alert">
              {state.error}
            </p>
          )}
        </form>
      ) : (
        <div className="muted">
          Marked sent by {notice.sent_by} on {when(notice.sent_at)}.
        </div>
      )}
    </article>
  );
}

export function Notices({
  notices,
  actor,
  showItem = false,
}: {
  notices: Notification[];
  actor: string;
  showItem?: boolean;
}) {
  return (
    <>
      {notices.map((n) => (
        <Notice key={n.id} notice={n} actor={actor} showItem={showItem} />
      ))}
    </>
  );
}
