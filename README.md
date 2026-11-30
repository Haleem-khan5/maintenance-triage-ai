# Maintenance request triage

HOA Simplified AI Engineer case study, **Option A**. Turns a month of homeowner messages into a triaged, routed
work queue, processed as of **2026-11-01**, with a web app for the property manager.

Live app: not deployed yet

> **Status.** The official data pack has not been received yet. Everything here is built and tested on
> **synthetic data** shaped like the brief (`fixtures/demo/`: 6 associations, 16 vendor rows, 36 requests,
> 7 estimates). Results from it say nothing about accuracy on the real files, so there is no `triage_output.csv`
> yet. `gpt-4o-mini` has been run on the synthetic data; after fixing five wrong readings, only those five
> messages were sent again.

## Contents

| Document | What is in it |
|---|---|
| [Architecture](docs/architecture.md) | How the code is organised, the data flow, the database and the safety design |
| [Deployment](docs/deployment.md) | Supabase and Vercel, step by step |
| [Testing guide](docs/testing_guide.md) | What to click in the app and what should happen |
| [AI use](AI_USE.md) | Tools used, and where AI output was corrected |
| [Embedded engineer plan](docs/embedded_engineer_plan.md) | Task 4 |

## Run it locally

Needs Node 20.9+ and PostgreSQL (macOS: `brew install postgresql`).

```bash
npm install
```

```bash
npm run app
```

Open http://localhost:3107. The first start creates a private local database, loads the synthetic data and triages
it. Later starts keep what you did in the app. `npm run app -- --reset` starts over.

`OPENAI_API_KEY` in `.env` is optional. With it, loading sends message text to OpenAI. Without it, a keyword reader
is used and **every row is flagged for review**.

## Run it on the real files

Put the four raw files, unedited, in `data/` (its contents are ignored by git). Copy `.env.example` to `.env`, set
`DATABASE_URL` to a database that has never held synthetic data, and set `OPENAI_API_KEY`. Then:

```bash
npm run pipeline
```

This creates or upgrades the tables, loads the files, writes `docs/data_problems.md`, triages, and writes
`triage_output.csv`.

| Command | Does |
|---|---|
| `npm run check` | Formatting, lint, types and tests |
| `npm run test:all` | Tests including the database tests, on a local throwaway database |
| `npm run deploy:check` | Lists what is still missing before submitting |
| `npm run rebuild` | Re-applies the rules to saved readings **without calling OpenAI** |
| `npm run data-report` | Writes the data problem log to Markdown |

The database tests **drop the `public` schema** of `TEST_DATABASE_URL`. Never point it at Supabase.

## Branches

| Branch | Purpose |
|---|---|
| `main` | Release branch. Vercel deploys production from it |
| `development` | Where finished module branches are combined and checked |
| `feature/*` | One branch per module or change, started from `development` |

A change goes `feature/*` → `development` → `main`, each merge kept as a merge commit. CI runs on pushes to
`development` and `main` and on pull requests. The first set of module branches was split from finished code in one
pass; see [AI use](AI_USE.md#about-the-git-history).

## What it does

1. **Load** (`src/ingest`): cleans dates, money, phones, emails and cities, merges duplicate vendors, keeps unknown
   values `NULL`, and records every problem. Running it twice changes nothing.
2. **Read** (`src/reading`): the model describes each message in a strict schema. A keyword reader is the fallback
   and the safety cross-check.
3. **Decide** (`src/domain`): code, not the model, decides urgency, responsibility, linking, vendor eligibility and
   approval. An independent check re-tests the results before anything is saved.
4. **Act** (`app`): a queue sorted by urgency, item detail with a reason for every decision, approve, override and
   close with who and when, corrections for wrong grouping or type, and a record of replies and manager notices.

## Input files

CSV, TSV, pipe or semicolon text, JSON, JSON Lines and `.xlsx`, in UTF-8, UTF-16 or Windows-1252. PDF, old `.xls`,
HTML and binary files are rejected with a message.

Files are found by words in their names. Columns are matched by exact alias
([`columns.ts`](src/ingest/columns.ts)), then by the same words reordered or abbreviated; every inexact match is
logged. Cell values are never used to guess a column. To settle a name by hand, without editing the raw files, add
`columns.override.json` to the data folder:

```json
{
  "files": { "requests": "export/inbox_oct.xlsx" },
  "columns": { "requests": { "message": "Resident Note" } }
}
```

| Problem | What happens |
|---|---|
| Missing, ambiguous, empty, corrupt or unsupported file; unclosed quote; bad JSON | Load stops, nothing is written, every bad file is named |
| Required column missing, or empty on every row; repeated association code | Load stops with the columns it found |
| Database holds a different data set | Load refused |
| Bad value in a row | Stored as unknown and logged |
| Zero estimate; date after 2026-11-01; very long message; control characters | Handled, logged, and flagged where it affects a decision |

## Assumptions

1. Insurance expiring **on** 2026-11-01 is still valid that day.
2. Vendor records merge when the normalized name matches (unless phone and email both differ), or when a phone or
   email matches and one name contains the other. A similar name alone never merges.
3. Merged vendors combine trades and cities. If their insurance dates disagree about validity, the vendor is not
   eligible. If both give the same answer, the earlier date is kept.
4. "All Orange County" means the vendor serves every association city.
5. Trade must match exactly. A pool **gate** is gate work. Lighting is electrical. Gas lines are plumbing.
6. Times without a zone are Pacific. Slash dates are month/day.
7. A street that contradicts the association code is not resolved by guessing: no vendor and no approval until a
   person confirms. A missing code is inferred only when exactly one association has the street.
8. Linking looks back 45 days within one association. Same address or sender with the same kind of problem links;
   so do reports of a shared pool, pool gate, entry gate or elevator, unless they name different ones. Anything
   weaker opens a separate item marked as a possible duplicate.
9. A resolution message closes an item only on a single clear match. It does not auto-close an emergency for
   someone who did not report it, or when it carries other instructions or a hazard.
10. Several different estimates on one item are a conflict for a person to resolve.
11. The emergency exception needs no estimate or limit, but association and responsibility must be known.
12. A manager cannot approve past a blocker. A board item needs a board approval reference. With a known estimate
    and an unknown limit, a board reference is also enough.
13. Non-maintenance messages use responsibility `not_applicable` and approval `none`, values beyond the brief's
    lists, because forcing a listed value would mislead. Their urgency is `low`. One that describes a hazard is
    queued as maintenance, except a vendor invoice, which is only flagged.
14. `needs_human_review` is its own column, so an emergency can show `emergency_dispatch` and still need a person.
15. Without a model reading, every row is flagged.

## Data problems found

The list for the official files will be generated into `docs/data_problems.md` by the first real run, and is shown
in the app under **Data problems**. The loader checks for: unreadable or missing money, dates, phones and emails;
city spelling variants; duplicate and look-alike vendors; conflicting, missing or expired insurance; unknown
trades; unknown or non-canonical association codes; addresses on no community street; duplicate rows and reused
ids; estimates pointing to unknown requests or vendors; implausible amounts; unused or renamed columns; and rows
with the wrong number of columns.

## Known limitations

- **Nothing is sent.** Owner replies and emergency notices are written and tracked, but sending needs a messaging
  service and manager contact details, which the data does not include. This only partly meets "the owner gets a
  reply" and "the manager is notified".
- "Who" in the history is a typed name behind a shared reviewer password, not a verified identity.
- Instruction detection is pattern based. Unfamiliar wording could still reach the model. The model has no field
  for urgency, vendor or approval, but it could be led to misreport hazards.
- A message can state false facts ("I smell gas") and raise urgency. Emergency dispatch is capped at $5,000.
- The keyword fallback is basic. A message with two problems is flagged, not split.
- Overrides on an item that is merged away do not move to the other item.
