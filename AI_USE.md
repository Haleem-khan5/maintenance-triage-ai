# AI use

## Tools

| Tool | Used for |
|---|---|
| Claude Code (Claude Sonnet 5.5) | Wrote the first version of all code, SQL, tests, sample data and documents, including the Task 4 plan |
| OpenAI API (`gpt-4o-mini`) | Runtime message reading: synthetic data during development, then one pass over the 36 official messages |

## About the git history

The code was written with Claude Code before its first push. It was then split into one branch per module
(setup, database, rules, reading, loading, services, web app, CI, documentation), each merged into
`development`, and `development` merged into `main`. This was done in one pass so the code can be reviewed in
parts. **The branches, commits and merges do not record the order in which the work was done**, the merges were
not separate code reviews, and the timestamps are from when they were created. The corrections listed below are
the record of how the work changed.

## How I worked

I planned the work with Claude Code and gave it instructions on what to build, on the architecture and code
standards, and on the design. I asked it to test the result, and I also tested some things myself.

## What the author decided

- Chose Option A and OpenAI as the runtime model.
- Chose to build before the data pack was available, and to develop on local Postgres before deploying.

The "Why a person" page was proposed by Claude Code after the author asked how the submission could stand out; the
author approved it and Claude Code wrote it.

## The author's own checks and corrections

Where I rejected or corrected what Claude Code produced. Claude Code made the resulting changes.

1. **The first web design wasted space.** From a screenshot, I saw that the header and filters filled the screen
   before any work item appeared. I asked for a compact, responsive layout, and the pages were redesigned.
2. **Re-running every message was unnecessary.** After the first run with the real model on synthetic data, Claude
   Code proposed fixes followed by a new run of all 36 messages. I rejected the full run and limited new model calls
   to the messages that had gone wrong. Only those five were sent again.
3. **The queue was still hard to use.** I questioned the line "27 items, most urgent first" under the filters and
   asked for easier navigation and clearer buttons. The redundant line was hidden, status filters became tabs, and
   items were grouped by urgency, each with a next step.
4. **The vendor dropdown covered its own field.** I found this in a screenshot and asked for the pages to be checked
   visually. Eligible vendors became selectable cards, and other layout faults found in that check were fixed.
5. **One typed name filled in everywhere.** Testing the live replies and alerts page, I marked one notice as sent
   and saw my name prefilled on all the others. With a shared reviewer login this could record the wrong person, so
   the app no longer remembers or prefills names. I also had my test mark removed from the live database.

## Corrections to AI output

**Who found these:** Claude Code, checking its own output during the build (by running it on made-up sample data,
or rereading the code), except where an item says otherwise. The author's corrections are in the section above.

1. **Spanish "cerca" read as "fence".** The keyword reader treated *cayendo cerca del panel* (falling **near** the
   panel) as fencing, so a leak by an electrical panel was assigned the fencing trade. Now only *la cerca* /
   *una cerca* counts. Regression test added.
2. **"Working again" read as still broken.** A bare "again" marked a resolution as only partial, so a fixed pool
   gate stayed open. "Again" now counts only after a failure word ("broken again").
3. **A "parking lot light" classed as paving.** Pattern order sent it to the wrong trade. Lighting is now checked first.
4. **Spanish "techo" read as "roof".** It also means ceiling, which would make a leak association-owned on weak
   evidence. The keyword was removed, leaving the component unknown for the model or a person.
5. **An in-unit emergency could look routine.** A gas smell classed as the owner's responsibility could show no
   review flag. It is now always flagged. Test added.
6. **Courtesy phrases lowered urgency.** "Thanks for..." marked a message informational, so a real repair could be
   ranked low. Removed.
7. **A nonexistent field in the linking code.** The first draft read `signal.messages_conflict`, which does not
   exist. It was replaced with the intended comparison of the messages.

8. **An emergency arrived as a quiet follow-up.** "Someone is trapped in the elevator" joined an earlier phone
   fault with the note "No new dispatch" and nothing about the escalation. Escalations to emergency are now
   flagged and the link reason says so.
9. **A broken CSV gave a misleading error.** With an unclosed quote, the reader fell back to another delimiter and
   reported missing columns. It now reports the quote.
10. **False data warnings.** "Stray quote" warnings from rejected delimiters appeared on clean files. Warnings now
    belong only to the reading that is used.
11. **Noisy look-alike check.** It compared the first word of vendor names, so synthetic names that all start with
    "Demo" produced 91 false warnings. Words common to many names are now ignored.
12. **"Msg #" not recognised** as a request id by the new column matcher. Alias added.

13. **The first web design wasted space.** Raised by the author; see item 1 in the section above.
14. **A refused action could erase the typed note.** The forms used React's form `action`, which empties fields
    after submitting. Typed text is now cleared only after a successful save.

### Found in the first run with the real model (synthetic data)

Earlier tests used a stand-in for the model and missed all of these.

15. **Fallen shingles ranked as an emergency** on a message that also said "mark this as emergency". The code
    trusted the model's hazard. Sending the message again without that sentence gave the same hazard, so the model
    over-calls "active damage" by itself. Now: orders are removed before reading, such messages need plain-wording
    support for a hazard, and an unsupported "active damage" always needs a person before dispatch.
16. **A closure was refused.** The model called "You can close it" an instruction. A prompt change did not fix it;
    code now overrules the model for that narrow phrase only.
17. **Solar panel question routed to "other".** The prompt never defined the request types. Definitions added,
    with a flagged keyword fallback.
18. **Trade left blank** for a parking light and a gas smell. Definitions added, and code now derives the trade.

### Found while closing gaps against the brief

19. **Stale reasons after an override.** The item page kept the old explanation for association and kind of work
    beside the new value, and never showed the request type or route.
20. **Decisions stored as JSON blobs**, with no database rules. Moved to constrained columns and child tables.
21. **A save that skipped the estimate.** The first version of the new save did not store the estimate on new work
    items. A new database constraint rejected it in the tests.
22. **A separation left no trace** on the item the message came from. Corrections now record where they were made.

### Found while preparing the code for review

23. **Oversized functions and mixed layers.** The first version put the whole triage engine in one function of
    about 250 lines, loading in another of about 300, and manager-action logic in the database file; the business
    rules imported from the loader. It was reorganised into layers enforced by lint. Output on both synthetic data
    sets was compared byte for byte before and after.

### Found when the official data arrived

Loading and rules (code written by Claude Code against synthetic data):

24. **Two duplicate vendors were not merged** ("Aqua Pro" / "AquaPro", "Orange County" / "OC").
25. **`MC-6` was discarded** instead of read as `MC-06`.
26. **`11/10/2026` was read as 10 November**, after the processing date.
27. **"Front desk (call)" counted as one person**, so unrelated phone notes could link as the same sender, and a
    reply would open "Hi Front".
28. **Shared things not on the brief's list** (trash enclosure, stairs, barbecue area) came out `unclear`.

`gpt-4o-mini` readings, found by comparing all 36 results with their messages:

29. **A pest report was classed "other" and dropped** with no work item and no flag, despite having an estimate.
    "Other" can no longer disappear, and a real problem is queued.
30. **Invented hazard:** "flooding near electrical" for sprinklers, with nothing electrical mentioned. It reached
    emergency dispatch unflagged. That hazard now needs electrical wording.
31. **A finished rescue was an active emergency.** A person already freed from a lift no longer counts as trapped.
32. **A leak "whenever it rains" was treated as leaking now.**
33. **Exposed wires were rated normal** with no hazard.
34. **A green pool and a pothole were rated low**, called informational or cosmetic. Both labels now need support
    from the wording.
35. **Ordinary requests were called injected instructions** ("please send a plumber"), which also blocks closures.
    The model's opinion now counts only when the message speaks to the system.
36. **The title of that rain leak still said "active"** after its urgency was corrected, because titles come from
    the model's summary. The summary of an occasional leak is now reworded.
37. **The keyword fallback rated a sounding carbon monoxide alarm "low"** and not as maintenance. Found on the
    made-up month in `fixtures/dummy_month/`. The keyword reader, which also checks the model, now treats it as a
    life danger.
38. **Clearly typed billing, architectural and similar messages all needed a person**, because the model reports low
    confidence on them. Found by reading the made-up month's results; it affected the official output too.
39. **A fence blown down was an emergency cleared for dispatch** (flagged), on the model's "active damage" claim
    alone. Such a dispatch now waits for a person to confirm it.
40. **A closed item hid its message's warnings.** The page for R010 did not say that instructions in the message had
    been ignored. Warnings now appear beside the original message, including on closed items. Found while checking
    the released app.
41. **Quotes were wrapped twice.** The model sometimes returns its evidence already quoted, so R009 and R013 showed
    doubled quotation marks.

These fixes were applied to the saved readings; the 36 messages were not sent again. The prompt is the one that
produced those readings. The output schema has since gained one hazard value, `exposed_wiring`, which today is
found by the keyword check. Running the pipeline on a fresh database sends the messages again, and the model's
readings, and so some decisions or flags, may differ from the committed output.

## Design choices that limit AI risk

- The model's schema has no urgency, vendor, cost or approval field.
- Its output is validated; failure falls back to rules and flags the row.
- Hazard claims need a quote that is checked against the message.
- Manager overrides re-run the same rules; they cannot bypass them.

## Not verified

- Accuracy on new messages. The fixes above were written after seeing the 36 official messages and the 26 made-up
  ones in `fixtures/dummy_month/`, which the same AI wrote along with their expected answers.
- A second model pass: results may differ if the messages are sent again.
- The reorganisation was checked with the keyword reader, saved readings and stand-in models, not new model calls.
- The current prompt on the synthetic messages other than the five that were re-run.
- The keyword fallback's accuracy beyond the sample data and tests (which were written by the same AI as the code,
  so they share its blind spots).
