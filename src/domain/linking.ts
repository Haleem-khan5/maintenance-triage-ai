/** Decides which open work item, if any, a new message belongs to. */
import { fold, isDeskSender } from "./text";
import { SHARED_SINGLETONS, type Category, type Component } from "./taxonomy";
import type { ParsedAddress } from "./values";

export const LINK_WINDOW_DAYS = 45;

export type Signal = {
  associationCode: string | null;
  category: Category;
  component: Component;
  address: ParsedAddress;
  senders: string[];
  message: string;
  at: number | null;
  isUpdate: boolean; // follow-up wording or a resolution notice
};

export type OpenItem = {
  id: string;
  associationCode: string | null;
  category: Category;
  component: Component;
  address: ParsedAddress;
  senders: string[];
  messages: string[];
  lastAt: number | null;
  closed: boolean;
};

const GENERIC_SENDERS = /^(resident|homeowner|owner|tenant|unknown|anonymous|management)$/;
const identified = (component: Component): Component => (component === "common_area" ? "unknown" : component);

export function senderKeys(s: { name: string | null; email: string | null; phone: string | null }): string[] {
  const name = s.name?.toLowerCase().trim();
  return [
    s.email ? `e:${s.email}` : null,
    s.phone ? `p:${s.phone}` : null,
    // A bare first name is too common to identify a person.
    name && name.includes(" ") && !GENERIC_SENDERS.test(name) && !isDeskSender(name) ? `n:${name}` : null,
  ].filter((k): k is string => k !== null);
}

export const sameAddress = (a: ParsedAddress, b: ParsedAddress) =>
  a.number !== null && a.street !== null && a.number === b.number && a.street === b.street && a.unit === b.unit;

/** "north gate" vs "south gate", "building A" vs "building C": two different things. */
export function specifiersConflict(a: string, b: string): boolean {
  const read = (text: string) => {
    const t = fold(text);
    const out = new Map<string, Set<string>>();
    const add = (k: string, v: string) => out.set(k, (out.get(k) ?? new Set()).add(v));
    for (const m of t.matchAll(/\b(building|bldg|elevator|lot|phase)\s+#?(\d+|[a-h])\b/g))
      add(m[1].replace("bldg", "building"), m[2]);
    for (const m of t.matchAll(/\b(north|south|east|west)\b/g)) add("direction", m[1]);
    return out;
  };
  const [x, y] = [read(a), read(b)];
  return [...x].some(([k, values]) => y.has(k) && ![...values].some((v) => y.get(k)!.has(v)));
}

export type Match = { item: OpenItem; why: string };
export type Matches = { strong: Match[]; weak: Match[] };

export function findMatches(signal: Signal, items: OpenItem[]): Matches {
  const out: Matches = { strong: [], weak: [] };
  if (!signal.associationCode) return out;
  for (const item of items) {
    if (item.closed || item.associationCode !== signal.associationCode) continue;
    if (signal.at !== null && item.lastAt !== null && signal.at - item.lastAt > LINK_WINDOW_DAYS * 86_400_000) continue;

    const sender = signal.senders.some((k) => item.senders.includes(k));
    const address = sameAddress(signal.address, item.address);
    // "Somewhere shared" does not say what failed, so it can neither match nor contradict.
    const [mine, theirs] = [identified(signal.component), identified(item.component)];
    const sameComponent = mine !== "unknown" && mine === theirs;
    const componentClash = mine !== "unknown" && theirs !== "unknown" && !sameComponent;
    const sameCategory = signal.category !== "unknown" && signal.category === item.category;
    const vague = mine === "unknown" && (signal.category === "unknown" || item.category === "unknown" || sameCategory);
    if (item.messages.some((m) => specifiersConflict(m, signal.message))) continue;

    const differentAddress = !address && signal.address.number !== null && item.address.number !== null;

    if (componentClash) {
      // Same person, same place, same trade, worded differently: ask rather than guess.
      if (signal.isUpdate && sameCategory && (sender || address))
        out.weak.push({ item, why: "same reporter and trade, different wording" });
      continue;
    }
    if (sameComponent && SHARED_SINGLETONS.includes(signal.component)) {
      out.strong.push({ item, why: `same shared ${signal.component.replace(/_/g, " ")} in this community` });
    } else if ((sameComponent || sameCategory) && address) {
      out.strong.push({ item, why: "same address and same kind of problem" });
    } else if ((sameComponent || sameCategory) && sender && !differentAddress) {
      out.strong.push({ item, why: "same sender and same kind of problem" });
    } else if (signal.isUpdate && vague && (sender || address)) {
      out.strong.push({ item, why: `follow-up from the same ${address ? "address" : "sender"}` });
    } else if (sameComponent && (signal.address.street === item.address.street || signal.address.street === null)) {
      out.weak.push({ item, why: `another ${signal.component.replace(/_/g, " ")} report nearby` });
    } else if (signal.isUpdate && sameCategory) {
      out.weak.push({ item, why: "follow-up wording about the same trade" });
    }
  }
  return out;
}
