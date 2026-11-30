"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { applyCorrection, type CorrectionInput } from "../src/services/manager-corrections";
import { markSent } from "../src/services/notifications";
import { ActionRefused } from "../src/services/errors";
import { applyAction, type ActionInput } from "../src/services/manager-actions";
import { checkAuth } from "../src/web/auth";
import { db } from "../src/web/db";

export type ActionState = { error?: string; done?: string };

const KINDS = ["approve", "override", "close", "reopen"] as const;

export async function submitAction(_: ActionState, form: FormData): Promise<ActionState> {
  // Checked again here so a server action is never reachable without the login.
  if (checkAuth((await headers()).get("authorization")) !== "ok") return { error: "Sign in required." };
  const text = (k: string) => String(form.get(k) ?? "").slice(0, 1000);
  const action = KINDS.find((k) => k === text("action"));
  if (!action) return { error: "Unknown action." };
  const input: ActionInput = {
    workItemId: text("workItemId"),
    action,
    actor: text("actor"),
    note: text("note"),
    field: text("field"),
    newValue: text("newValue").trim(),
    vendorId: text("vendorId"),
    boardReference: text("boardReference"),
    seenSignature: text("signature"),
  };
  try {
    await applyAction(db(), input);
  } catch (err) {
    if (err instanceof ActionRefused) return { error: err.message };
    console.error(err);
    return { error: "Something went wrong and nothing was saved." };
  }
  (await cookies()).set("actor", input.actor.trim(), { maxAge: 60 * 60 * 24 * 30, sameSite: "strict" });
  revalidatePath("/", "layout");
  return { done: "Saved and recorded in the history." };
}

const signedIn = async () => checkAuth((await headers()).get("authorization")) === "ok";
const remember = async (actor: string) =>
  (await cookies()).set("actor", actor.trim(), { maxAge: 60 * 60 * 24 * 30, sameSite: "strict" });

export async function submitCorrection(_: ActionState, form: FormData): Promise<ActionState> {
  if (!(await signedIn())) return { error: "Sign in required." };
  const text = (k: string) => String(form.get(k) ?? "").slice(0, 1000);
  const base = {
    workItemId: text("workItemId"),
    actor: text("actor"),
    note: text("note"),
    seenSignature: text("signature"),
  };
  const kind = text("kind");
  let input: CorrectionInput;
  if (kind === "set_type") input = { ...base, kind, requestId: text("typeMessage"), requestType: text("requestType") };
  else if (kind === "split") input = { ...base, kind, requestId: text("splitMessage") };
  else if (kind === "merge") input = { ...base, kind, targetItemId: text("targetItemId") };
  else return { error: "Unknown correction." };

  let now: string | null;
  try {
    now = await applyCorrection(db(), input);
  } catch (err) {
    if (err instanceof ActionRefused || (err as Error).name === "PipelineError")
      return { error: (err as Error).message };
    console.error(err);
    return { error: "Something went wrong and nothing was saved." };
  }
  await remember(base.actor);
  revalidatePath("/", "layout");
  // The message may now live on a different item, and this one may no longer exist.
  if (now !== base.workItemId) redirect(now ? `/items/${encodeURIComponent(now)}` : "/messages");
  return { done: "Corrected. The rules were applied again and the change is in the history." };
}

export async function submitSent(_: ActionState, form: FormData): Promise<ActionState> {
  if (!(await signedIn())) return { error: "Sign in required." };
  const actor = String(form.get("actor") ?? "")
    .trim()
    .slice(0, 100);
  const id = Number(form.get("notificationId"));
  if (actor.length < 2) return { error: "Enter your name." };
  if (!Number.isSafeInteger(id) || !(await markSent(db(), id, actor)))
    return { error: "Already marked, or no longer needed. Reload the page." };
  await remember(actor);
  revalidatePath("/", "layout");
  return { done: "Recorded." };
}
