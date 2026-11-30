# What to try (synthetic data)

Run `npm run app` and open http://localhost:3107.
Type any name in "Your name". `npm run app -- --reset` starts over.

The expectations below hold for the keyword reader and, where they were checked, for `gpt-4o-mini`. With a key,
model readings can vary: wording, review flags and which items need a person may differ from run to run.

## In the app

| Open | Try | Expected |
|---|---|---|
| `/items/WI-DEMO-009` (light out, estimate "TBD") | Add a note, press Approve | Refused: no usable estimate |
| same | Override the estimate to `900`, then approve with a note | Path becomes manager; approval recorded in History |
| `/items/WI-DEMO-030` (fence, $4,350, limit $4,000) | Approve with a note, no board reference | Refused: board approval needed |
| same | Add a board reference and approve | Approved |
| `/items/WI-DEMO-007` (message tries to give orders) | Look at urgency and vendor | Normal; expired and uninsured roofers excluded; no eligible vendor |
| `/items/WI-DEMO-010` | Read the review box | Escalated to emergency by DEMO-036 |
| `/items/WI-DEMO-004` ("URGENT URGENT") | Look at urgency | Normal, owner responsibility, draft reply, no vendor |
| `/items/WI-DEMO-021` | Count the messages | Three reports of one gate, one work item |
| Work queue, "Closed" tab | Look for the pool gate and tree branch | Closed by resolution messages |
| Work queue | Type in search; use the status tabs and urgency buttons (press one again to clear it) | The list updates as you go |
| `/items/WI-DEMO-021`, Fix mistake | Separate DEMO-022, then on the new item merge it back | Two items, then one again; both changes in History |
| Any unfinished item, Fix mistake | Change a message's request type | It is re-routed; the reason names you |
| Override association or kind of work | Read the reason beside it | It names who changed it and why |
| Replies & alerts | Mark one "I sent this myself" | Shows who and when. Nothing is actually sent |
| Any item | Use Previous and Next, then "← Queue" | Steps through the same filtered list and returns to it |
| Any page | Narrow the window, or switch your system to dark mode | Layout and colours adapt |
| Any item | Close it, then reopen it | Both recorded with name and time |

## With your own input

Copy the synthetic folder, edit the copy, and load it:

```bash
mkdir -p out/my-test && cp -R fixtures/demo/. out/my-test/
```

```bash
npm run demo -- out/my-test
```

Then start the app with `npm run app` (without `--reset`, which would reload the default data).

Ideas: add a request row; change a vendor's insurance date; rename a column header; save a file as `.xlsx` or
JSON (remove the original, or the load reports two candidates); delete a required column to see the error.

## Known weak spots without an OpenAI key

The keyword reader is only a fallback. On this data, for example, it cannot tell that the Spanish ceiling leak
(`DEMO-005`) is from a common hallway, so responsibility stays unclear, and it assigns no trade to the broken
handrail (`DEMO-016`). Both go to a person. How the model reads them has not been tested.
