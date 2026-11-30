import { cookies } from "next/headers";
import { notifications } from "../../src/web/queries";
import { Notices } from "../components/Notices";

export const dynamic = "force-dynamic";

export default async function Outbox() {
  const all = await notifications();
  const waiting = all.filter((n) => n.status === "not_sent").length;
  return (
    <>
      <h1>Replies and alerts</h1>
      <p className="hint">
        <strong>This app does not send email or texts.</strong> {waiting} of {all.length} still need to be sent. Send
        them yourself, then mark them so there is a record of who did.
      </p>
      {all.length === 0 ? (
        <p className="empty">Nothing to send.</p>
      ) : (
        <div className="notices">
          <Notices notices={all} actor={(await cookies()).get("actor")?.value ?? ""} showItem />
        </div>
      )}
    </>
  );
}
