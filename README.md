# Maintenance request triage

HOA Simplified AI Engineer case study, **Option A**. Turns a month of homeowner messages into a triaged, routed
work queue, processed as of **2026-11-01**, with a web app for the property manager.

Live app: https://maintenance-triage-ai.vercel.app (reviewer login supplied with the submission)

> **Status.** Run on the official Option A files (`shared/` and the Option A folder; Option B is not used and its
> folder is skipped). The raw files were not edited. The result is [`triage_output.csv`](triage_output.csv): 36
> requests, 27 work items, 26 rows flagged for a person. Messages were read once by `gpt-4o-mini`; none fell back
> to the keyword reader. The first pass showed wrong decisions, which were fixed with general rules in code and
> re-applied to the **same saved readings** (see [AI use](AI_USE.md)). Because those rules were written after seeing
> these messages, this output is not evidence of accuracy on new ones.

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

Put the four raw files, unedited, anywhere under `data/` (its contents are ignored by git). Copy `.env.example` to `.env`, set
`DATABASE_URL` to a database that has never held synthetic data, and set `OPENAI_API_KEY`. Then:

```bash
npm run pipeline
```

This creates or upgrades the tables, loads the files, writes `docs/data_problems.md`, triages, and writes
`triage_output.csv`.

| Command | Does |
|---|---|
| `npm run app:real` | Starts the app on the local database holding the official data |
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
4. **Act** (`app`): a queue sorted by urgency that shows how long each unfinished item has waited, item detail with a reason for every decision, approve, override and
   close with who and when, corrections for wrong grouping or type, and a record of replies and manager notices.
   **Why a person** (`/why`) groups unfinished items by what would resolve them (a missing limit, estimate or insured
   vendor, or a judgement call) and counts those that would be ready for approval once the missing data arrived.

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
16. A message for another department needs no person, and opens no work item, when the model and the keyword check
    name the same destination and nothing in it points to a repair, even if the model reports low confidence.
17. The brief says emergencies **may** be dispatched at once. When the only ground is the model's claim of damage
    still getting worse, and the wording does not show it, the item stays an emergency but dispatch waits until a
    person confirms it (by overriding urgency). This can delay a real emergency, which is why it applies to nothing
    else.

## Data problems found

The loader's full log, with the file, row, raw value and what was done, is in
**[docs/data_problems.md](docs/data_problems.md)** (23 entries) and in the app under **Data problems**. In short:

| Problem in the files | What happens |
|---|---|
| Aqua Pro Plumbing / AquaPro Plumbing Inc.; Bright Spark Electric twice; Orange County Pest Pros / OC Pest Pros | Merged (16 rows, 13 vendors) |
| Greenline Landscaping and Green Line Landscape Co look alike but have different contacts | Kept as two companies |
| Pacific Gate & Access has no insurance date; Rapid Rooter expired 2026-10-15 | Not eligible |
| Manager limit is `N/A` for SM-03 and blank for WB-05 | Unknown; spending goes to a person |
| One estimate is `TBD` | Unknown |
| Code written `MC-6`; blank codes; blank addresses | Normalized, or inferred from the street, or flagged |
| A CO-02 record has an MC-06 street (47 Mesa Crest Way) | Flagged; no vendor or approval until confirmed |
| `11/10/2026` would be after the processing date if read month-first | Read as 11 October and flagged |
| County-wide coverage written three ways; cities and money in mixed formats | Normalized |

Problems the loader does not log, handled by the triage rules: request ids are not in time order (R024 and R036 are
earlier than their neighbours), so linking uses received time; one message carries instructions aimed at an AI
(R010); one is in Spanish (R009); several repeat or resolve earlier ones.

## Judgement calls on the official data

| Request | Decision | Why, and what to question |
|---|---|---|
| R017, leaks "whenever it rains" | Normal, board approval, flagged | Not described as leaking now. If it is, it is an emergency |
| R026, person was trapped and is now out | High, flagged | No longer an active risk; the lift is out of service |
| R006, sprinklers flooding a walkway | Emergency, flagged | Water is escaping. The model's "near electrical" claim was removed as unsupported |
| R009, Spanish leak in a common area | Emergency, **no eligible vendor** | The one plumber serving Anaheim has expired insurance. Water-damage restoration is not plumbing |
| R012, gas near the barbecue area | Emergency, plumbing, flagged | Gas lines are treated as plumbing. Someone should also call the gas utility or 911 |
| R027, porch light "attached to my unit" | Responsibility unclear | Lighting is common property, but the fixture is described as the unit's |
| R030, open box with exposed wires | High, flagged, landscaping | The only estimate is from an electrician (`TBD`), so confirm the trade |
| R010 and R031, gate remote | Injection ignored; closed by R031 | R031 says a new battery fixed it. The model labelled the remote as a pool gate |

Further rules added to the assumptions above: a light on one unit's porch, patio or balcony is `unclear`; a problem
the message places in a shared area belongs to the association even if the exact part is not named; exposed wiring
is high; a vendor holding only water-damage restoration never matches plumbing or roofing.

## Known limitations

- A message routed to another department without a work item cannot be corrected from the app. It rests on the
  model and keyword check agreeing.
- **Nothing is sent.** Owner replies and emergency notices are written and tracked, but sending needs a messaging
  service and manager contact details, which the data does not include. This only partly meets "the owner gets a
  reply" and "the manager is notified".
- "Who" in the history is a typed name behind a shared reviewer password, not a verified identity.
- Instruction detection is pattern based. Unfamiliar wording could still reach the model. The model has no field
  for urgency, vendor or approval, but it could be led to misreport hazards.
- A message can state false facts ("I smell gas") and raise urgency. Emergency dispatch is capped at $5,000.
- The keyword fallback is basic. A message with two problems is flagged, not split.
- Overrides on an item that is merged away do not move to the other item.
