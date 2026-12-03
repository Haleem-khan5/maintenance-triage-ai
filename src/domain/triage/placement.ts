/**
 * Step 2 of triage: put each assessed message on a work item. Messages arrive oldest first, so a
 * message can only join an item opened by an earlier one.
 */
import { findMatches, sameAddress, type Match, type OpenItem } from "../linking";
import { ROUTES, type Responsibility } from "../taxonomy";
import { moreUrgent, type WorkItemFacts } from "../work-item";
import type { Assessment } from "./assess";
import type { Correction, LinkType } from "./types";

export type BoardItem = { id: string; facts: WorkItemFacts; open: OpenItem };
export type Placement = { item: BoardItem | null; linkType: LinkType; linkReason: string };

const isHeld = (a: Assessment) => a.flags.some((f) => f.code === "emergency_on_hold");

const combine = (a: Responsibility, b: Responsibility): Responsibility => (a === b ? a : "unclear");

export class WorkItemBoard {
  readonly items: BoardItem[] = [];

  place(a: Assessment, linkFix: Correction | undefined): Placement {
    // A person's grouping decision comes before any automatic matching.
    const chosen = linkFix?.kind === "link" ? this.itemOpenedBy(linkFix.value) : undefined;
    if (chosen) return this.placeByPerson(a, chosen, linkFix!);
    if (linkFix?.kind === "split") return this.placeSeparately(a, linkFix);

    const routedElsewhere = a.type !== "maintenance" && a.type !== "other";
    if (a.resolved && !routedElsewhere) return this.placeResolution(a);
    if (a.type === "maintenance" || (a.type === "other" && a.reading.refers_to_earlier)) return this.placeReport(a);
    // "Other" is never dropped: someone has to look at a message nothing else claimed.
    if (a.flags.length || a.type === "other") {
      return this.openNew(a, "routing_review", `Routed to ${ROUTES[a.type]}; needs a person because of review flags.`);
    }
    return { item: null, linkType: "none", linkReason: "Routed elsewhere; no work item." };
  }

  private placeByPerson(a: Assessment, item: BoardItem, fix: Correction): Placement {
    const linkReason = `Linked by ${fix.actor}: ${fix.note}`;
    if (a.resolved && !a.hazards.length) {
      this.close(item, a);
      this.attach(item, a);
      return { item, linkType: "closure", linkReason };
    }
    const escalates = !a.resolved && this.isMoreUrgent(a, item);
    if (escalates) this.flagIfNowEmergency(a, item);
    this.absorb(item, a, escalates);
    return { item, linkType: "follow_up", linkReason };
  }

  private placeSeparately(a: Assessment, fix: Correction): Placement {
    if (a.resolved) {
      a.flags.push({
        code: "closure_unmatched",
        message: "Separated by a person; nothing was closed by this message.",
      });
    }
    const kind = a.type === "maintenance" && !a.resolved ? "maintenance" : "routing_review";
    return this.openNew(a, kind, `Separated by ${fix.actor}: ${fix.note}`);
  }

  /** A message saying the problem is over closes an item only when there is exactly one safe match. */
  private placeResolution(a: Assessment): Placement {
    const { strong, weak } = this.match(a);
    if (strong.length === 1) return this.resolveOne(a, this.itemFor(strong[0]), strong[0].why);

    if (strong.length > 1 || weak.length) {
      const candidates = [...strong, ...weak].map((m) => m.item.id).join(", ");
      a.flags.push({
        code: "closure_ambiguous",
        message: `Says something is resolved; could be ${candidates}. Nothing was closed.`,
      });
      return this.openNew(a, "routing_review", `Resolution notice with no single match (${candidates}).`);
    }
    a.flags.push({ code: "closure_unmatched", message: "Says something is resolved, but no open work item matches." });
    return this.openNew(a, "routing_review", "Resolution notice with no matching work item.");
  }

  private resolveOne(a: Assessment, item: BoardItem, why: string): Placement {
    const doubt = this.reasonNotToClose(a, item);
    if (!doubt) {
      this.close(item, a);
      this.attach(item, a);
      return { item, linkType: "closure", linkReason: `Reports ${item.id} resolved (${why}).` };
    }
    a.flags.push({
      code: "closure_needs_confirmation",
      message: `Says it is resolved, but ${doubt}. Confirm before closing.`,
    });
    this.attach(item, a);
    const linkReason = `Resolution notice for ${item.id}; not closed automatically because ${doubt}.`;
    return { item, linkType: "follow_up", linkReason };
  }

  private reasonNotToClose(a: Assessment, item: BoardItem): string | null {
    if (a.reading.contains_instructions) return "the message also contains instructions";
    const knownParty =
      a.signal.senders.some((key) => item.open.senders.includes(key)) ||
      sameAddress(a.signal.address, item.open.address);
    // Front-desk notes relay other people's reports, so only emergencies require a known sender.
    if (item.facts.urgency === "emergency" && !knownParty) {
      return "it is an emergency and the sender is not someone who reported it";
    }
    return a.hazards.length ? "the message also describes a hazard" : null;
  }

  /** A report of a problem joins an existing item, or opens one. Doubt opens a new item and says so. */
  private placeReport(a: Assessment): Placement {
    const { strong, weak } = this.match(a);
    if (strong.length === 1) return this.joinExisting(a, this.itemFor(strong[0]), strong[0].why);

    if (a.type !== "maintenance") {
      a.flags.push({ code: "follow_up_unmatched", message: "Refers to an earlier report that cannot be identified." });
      return this.openNew(a, "routing_review", "Follow-up with no matching work item.");
    }
    const candidates = [...strong, ...weak];
    if (!candidates.length) return this.openNew(a, "maintenance", "First report of this issue.");

    const list = candidates.map((m) => `${m.item.id} (${m.why})`).join(", ");
    a.flags.push({ code: "possible_duplicate", message: `May repeat ${list}. Check before dispatching.` });
    return this.openNew(a, "maintenance", "Opened separately; possible duplicate flagged.");
  }

  private joinExisting(a: Assessment, item: BoardItem, why: string): Placement {
    const sameSender = a.signal.senders.some((key) => item.open.senders.includes(key));
    const escalates = this.isMoreUrgent(a, item);
    const linkType = sameSender || a.reading.refers_to_earlier || escalates ? "follow_up" : "duplicate";
    const nowEmergency = escalates && this.flagIfNowEmergency(a, item);
    const effect = nowEmergency ? "Escalates it to an emergency." : "No new dispatch.";
    this.absorb(item, a, escalates);
    return { item, linkType, linkReason: `Same issue as ${item.id}: ${why}. ${effect}` };
  }

  private match(a: Assessment) {
    return findMatches(
      a.signal,
      this.items.map((item) => item.open),
    );
  }

  private itemFor(match: Match): BoardItem {
    return this.items.find((item) => item.id === match.item.id)!;
  }

  private itemOpenedBy(requestId: string | null): BoardItem | undefined {
    return this.items.find((i) => i.facts.kind === "maintenance" && i.facts.requestIds[0] === requestId);
  }

  private isMoreUrgent(a: Assessment, item: BoardItem): boolean {
    return moreUrgent(a.urgency.urgency, item.facts.urgency) !== item.facts.urgency;
  }

  private flagIfNowEmergency(a: Assessment, item: BoardItem): boolean {
    if (a.urgency.urgency !== "emergency") return false;
    a.flags.push({
      code: "escalated_to_emergency",
      message: `This follow-up turns ${item.id} into an emergency. Act now and check that the vendor already knows.`,
    });
    return true;
  }

  private openNew(a: Assessment, kind: WorkItemFacts["kind"], linkReason: string): Placement {
    const { request, reading, association, signal } = a;
    const id = `${kind === "maintenance" ? "WI" : "RV"}-${request.id}`;
    const item: BoardItem = {
      id,
      facts: {
        kind,
        title: (reading.summary_en || request.message).slice(0, 140),
        associationCode: association.code,
        associationConflict: association.conflict,
        associationReason: association.reason,
        category: reading.category,
        categoryReason: a.categoryReason,
        component: reading.component,
        urgency: a.urgency.urgency,
        urgencyReason: a.urgency.reason,
        dispatchHeld: isHeld(a),
        responsibility: kind === "maintenance" ? a.responsibility.value : "not_applicable",
        responsibilityReason: a.responsibility.reason,
        estimates: [],
        flags: [],
        requestIds: [request.id],
        closedByRequestId: null,
      },
      open: {
        id,
        associationCode: signal.associationCode,
        category: reading.category,
        component: reading.component,
        address: association.address,
        senders: [...signal.senders],
        messages: [request.message],
        lastAt: signal.at,
        closed: kind !== "maintenance",
      },
    };
    this.addFlags(item, a);
    this.items.push(item);
    return { item, linkType: "new", linkReason };
  }

  private close(item: BoardItem, a: Assessment) {
    item.facts.closedByRequestId = a.request.id;
    item.open.closed = true;
  }

  private attach(item: BoardItem, a: Assessment) {
    item.facts.requestIds.push(a.request.id);
    item.open.senders = [...new Set([...item.open.senders, ...a.signal.senders])];
    item.open.messages.push(a.request.message);
    item.open.lastAt = a.signal.at ?? item.open.lastAt;
    this.addFlags(item, a);
  }

  /** Attaches a follow-up and lets what it adds update the item. */
  private absorb(item: BoardItem, a: Assessment, escalates: boolean) {
    if (a.type === "maintenance") this.mergeFacts(item, a, escalates);
    this.attach(item, a);
  }

  private mergeFacts(item: BoardItem, a: Assessment, escalates: boolean) {
    const { facts, open } = item;
    const { request, reading, responsibility } = a;
    if (escalates) {
      facts.urgency = a.urgency.urgency;
      facts.urgencyReason = `Raised by ${request.id}. ${a.urgency.reason}`;
    }
    // A confirmed emergency from any message releases the hold; a doubtful one that raises the item sets it.
    if (a.urgency.urgency === "emergency") {
      if (!isHeld(a)) facts.dispatchHeld = false;
      else if (escalates) facts.dispatchHeld = true;
    }
    if (facts.component === "unknown" && reading.component !== "unknown") {
      // The follow-up identifies what failed, so ownership can now be read from it.
      facts.component = open.component = reading.component;
      facts.responsibility = responsibility.value;
      facts.responsibilityReason = `From ${request.id}: ${responsibility.reason}`;
    } else if (reading.component !== "unknown" && facts.responsibility !== responsibility.value) {
      facts.responsibility = combine(facts.responsibility, responsibility.value);
      facts.responsibilityReason = `Messages disagree about ownership (${request.id}).`;
    }
    if (facts.category === "unknown" && reading.category !== "unknown") {
      facts.category = open.category = reading.category;
      facts.categoryReason = `From ${request.id}: ${a.categoryReason}`;
    }
  }

  private addFlags(item: BoardItem, a: Assessment) {
    for (const { code, message } of a.flags) {
      item.facts.flags.push({ code, message: `${a.request.id}: ${message}` });
    }
  }
}
