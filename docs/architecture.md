# Architecture

## The idea

**The model reads. Code decides.** Turning free text into structured facts is where a language model helps.
Everything with consequences (urgency, who pays, which vendor, who must approve) is ordinary, tested code.

## Data flow

```
raw files ──ingest──▶ Postgres ──▶ read each message ──▶ rules ──▶ independent check ──▶ Postgres ──▶ web app
            clean,                 model + keywords      decide     refuses a bad run                  manager acts
            dedupe, log            (reconciled)                                                        (logged)
```

The pipeline runs on a computer or a scheduled job. **The web app never calls a model**: it reads stored results,
so it needs no OpenAI key.

## Layers

Dependencies point inwards. ESLint enforces this ([`eslint.config.mjs`](../eslint.config.mjs)).

| Folder | Responsibility | May depend on |
|---|---|---|
| `src/domain` | Business rules. Pure: no database, network, model or framework | itself |
| `src/reading` | Model client, keyword reader, and reconciling the two | domain |
| `src/db` | SQL, one file per kind of record | domain |
| `src/ingest` | Reading, cleaning and loading the raw files | domain, db |
| `src/services` | Use cases. Each one owns its transaction | domain, reading, db |
| `src/web` | Login, queries and formatting for pages | domain, db, services |
| `app` | Next.js pages, components and server actions | web, services, domain |

## Where to find each business rule

| Rule from the brief | Code |
|---|---|
| 1. Common area or owner | [`policy.ts`](../src/domain/policy.ts) `responsibilityFor` |
| 2. Not every message is maintenance | [`assess.ts`](../src/domain/triage/assess.ts), routes in [`taxonomy.ts`](../src/domain/taxonomy.ts) |
| 3. Urgency | [`policy.ts`](../src/domain/policy.ts) `urgencyFor` |
| 4. Vendor eligibility | [`policy.ts`](../src/domain/policy.ts) `eligibleVendors`, and a database trigger |
| 5 and 6. Approval and the emergency exception | [`policy.ts`](../src/domain/policy.ts) `approvalFor` |
| 7. Duplicates, follow-ups, closures | [`linking.ts`](../src/domain/linking.ts), [`placement.ts`](../src/domain/triage/placement.ts) |
| 8. Message text is data | [`reconcile.ts`](../src/reading/reconcile.ts), [`keywords.ts`](../src/reading/keywords.ts) |

## The engine in three steps

[`run-triage.ts`](../src/domain/triage/run-triage.ts) processes messages oldest first:

1. **Assess** one message on its own: association, type, urgency, responsibility, things to check.
2. **Place** it: a new work item, an existing one, a closure, or none.
3. **Report**: one output row combining the message with its work item's decision.

A **work item's decision** ([`decide.ts`](../src/domain/work-item/decide.ts)) is its facts, with the manager's
actions replayed on top, run through the same rules. A manager corrects facts. They cannot type in an approval
path or choose an ineligible vendor. If anything an approver relied on changes, the approval is marked stale.

## When the model is wrong, unsure or unavailable

| Situation | Behaviour |
|---|---|
| No key, timeout, HTTP error, refusal, or output that fails the schema | Retry, then keyword reading, flagged |
| Rejected key or unknown model | Stop calling; flag the rest with the same reason |
| Hazard quote not found in the message | Flagged |
| Keywords see an emergency the model missed | Kept as a hazard, flagged |
| "Active damage" is the only emergency claim and the wording does not show it | Stays an emergency; dispatch held until a person confirms |
| "Active damage" unsupported, beside another emergency claim | Flagged |
| Instructions in a message | Removed before the model reads it. A model hazard then needs support from the remaining wording |
| Trade left blank | Taken from the broken item, otherwise from keywords and flagged |
| "Near electrical" with nothing electrical in the message | Treated as a water leak, flagged |
| "Person trapped" when the message says they are out | Treated as an equipment safety fault, flagged |
| A leak described as happening only at times | Not counted as active, flagged to check |
| "Informational" or "cosmetic" without support in the wording | Ignored, so a defect stays at least normal |
| "Other" for a message that names a real problem | Queued as maintenance, flagged. No "other" is ever dropped |
| Model says a message holds instructions, but it does not speak to the system | Ignored |
| Low confidence, or disagreement on type or trade | Flagged, except low confidence on a message for another department where the keywords agree and nothing points to a repair |

## Database

[Migrations](../supabase/migrations) are applied in order and recorded in `schema_migrations`.

| Tables | Hold |
|---|---|
| `associations`, `association_streets`, `vendors`, `vendor_trades`, `vendor_cities`, `vendor_source_rows` | Reference data and vendor merge lineage |
| `requests`, `estimates`, `data_issues` | What was loaded, and every problem found |
| `request_triage`, `request_triage_vendors` | Every per-message decision and reason, in constrained columns |
| `work_items`, `work_item_vendors`, `work_item_flags` | Current decisions, eligible and rejected vendors, blockers and flags |
| `work_item_actions`, `request_corrections` | Append-only record of what people did |
| `notifications` | Replies and manager notices, with sent status |
| `llm_cache` | Validated model output |

Money is integer cents and unknown is `NULL`. The database itself rejects an ineligible vendor marked eligible or
approved, a manager or board path without an estimate, emergency dispatch for anything but an association
emergency, dispatch for an owner item, a route that does not match the request type, and edits to either log.

Some JSON is kept on purpose: `work_items.facts` (rule input that overrides are replayed on),
`work_items.decision` (a display snapshot written in the same transaction as the columns),
`request_triage.extraction` (the reading, for audit and rebuilds) and the raw file rows.

## Concurrency and idempotency

- Each load, triage run, manager action and correction is one transaction.
- Triage and corrections take the same lock, so they cannot interleave.
- An approval carries the signature of what the manager saw, and is refused if the item has changed.
- Loads upsert on natural keys. A test loads twice and compares the tables.
- A load and its triage are separate stages: if triage fails, new data is loaded and earlier decisions remain.

## Security

- The app is behind a shared reviewer login, checked in the proxy and again in every server action. A Vercel
  deployment without a password refuses to serve.
- Row-level security is on with no policies, so Supabase's public REST API exposes nothing.
- SQL values are always parameters. Message text is rendered as text, and CSV cells that a spreadsheet would run
  as formulas are escaped.
- Secrets live in `.env`, which git ignores. Only message text is sent to OpenAI, without the sender columns,
  though a message may itself contain personal details.
- Without `DATABASE_CA_CERT`, the database connection is encrypted but the server certificate is not verified.
