import { createHash, timingSafeEqual } from "node:crypto";

// Hashing first gives equal lengths, so the comparison takes the same time whatever was sent.
const digest = (value: string) => createHash("sha256").update(value).digest();

/** Shared reviewer login (HTTP Basic). A Vercel deployment with no password refuses to serve. */
export function checkAuth(header: string | null): "ok" | "denied" | "unconfigured" {
  const password = process.env.APP_PASSWORD;
  if (!password) return process.env.VERCEL ? "unconfigured" : "ok";
  const credentials = `${process.env.APP_USER || "reviewer"}:${password}`;
  const expected = `Basic ${Buffer.from(credentials).toString("base64")}`;
  return header && timingSafeEqual(digest(header), digest(expected)) ? "ok" : "denied";
}
