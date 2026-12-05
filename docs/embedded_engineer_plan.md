# Embedded with the maintenance team

## First two weeks: what I want to learn
- **Follow real work.** Sit with the manager and front desk through intake, dispatch, approval and close-out. Where do requests get lost, and what lives only in someone's head? If requirements or pain points have already been gathered, we start from those, confirm them against what I see, fix the most painful first, and improve the system gradually.
- **Test my rules against theirs.** Review a sample of queue decisions together. Every override is either a bug, a missing rule or bad data; I want to know which.
- **Emergencies and after hours.** Who is called, how fast, by what channel? Today the queue notifies nobody.
- **How work really ends.** Who confirms completion, how long vendors take to respond, and how often "fixed" is not fixed.
- **Data ownership.** Who keeps vendor insurance and approval limits current, and how a renewal reaches us.
- **Baseline.** Time from message to triage and to dispatch, repeat contacts, and misroutes, measured before changing anything.

## Next two automations
1. **Emergency intake and escalation.** Triage each message as it arrives, then page the on-call manager with the reading, its quote and eligible vendors; escalate if unacknowledged. *Why first:* delay here means injury or property damage, and a batch queue cannot meet it. A person still makes the call until the data earns more.
2. **Vendor insurance and approval-data upkeep.** Request renewal certificates before they expire, capture them for human confirmation, and chase missing limits, estimates and vendor replies. *Why second:* "no eligible vendor" and "needs review" caused by stale data block automation no matter how well messages are read.

Later, once audits support it: acknowledgements, status updates and the owner replies drafted today, sent to residents in their language, first with a manager's click. No automatic message promises a vendor, date or cost, or replaces a person in an emergency.

## How I will measure success
| Measure | Target direction |
|---|---|
| Real emergencies ranked below emergency (weekly audit, including a sample of low and normal) | Zero; any miss gets a written review |
| Median time from message to correct first action | Down from baseline |
| Items finished with no human correction, by decision type | Up, without more misses |
| Override rate and reasons | Down; each recurring reason becomes a fix or a test |
| Wrong or duplicate dispatches, and ineligible vendors dispatched | Zero ineligible; duplicates down |
| Repeat "any update?" messages | Down |

Auto-approval share alone is not a goal: it can rise while quality falls.

## Biggest risk: a quiet miss
The worst failure is a real hazard read as routine: vague wording, mixed languages, or a second problem buried in a follow-up. Nobody reviews what looks fine, so the error stays invisible. Prompt injection matters too, but code already stops message text from setting urgency, vendors or approvals. It cannot stop a model from under-reading a real danger.

**Containment**
- A keyword safety net can raise urgency over the model, and disagreement goes to a person.
- Doubt, invalid output or an outage means review, never silent defaults.
- A labelled set built from real, corrected messages gates every prompt or model change; emergency recall must not drop.
- Weekly blind audit of items the system did **not** flag.
- Autonomy expands one decision type at a time, only after audit evidence, with a switch back to full review.
- Always tell residents to call 911 or the utility for immediate danger; the queue is never the emergency line.
