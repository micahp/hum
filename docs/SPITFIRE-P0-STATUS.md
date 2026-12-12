# Spitfire P0 status (2026-12-11)

Page: `/spitfire.html`. API: `GET /api/spitfire/info`, `POST /api/spitfire/candidates`, `POST /api/spitfire/fill`,
plus the existing `GET /api/lyrics/rhymes`. Engine: `lyrics/nextline.js`. It does not depend on
concept-first, R1-R4 or any external LLM.

| ID | State | Evidence |
|---|---|---|
| POC-01 mic | built | Web Speech API. Shows stopped, listening, denied, unsupported and error states. Stop calls `stop()`. Typing always works. **Not verified with a real microphone** (headless host). |
| POC-02 live rhymes | built | Final or stable interim speech (700 ms unchanged), or a typed word. Older responses are dropped (sequence number + abort). Warm latency was 27-175 ms over 10 local calls. That is not a p95. |
| POC-03 lines | built | Starts with 4 lines. Add, edit and remove (confirm if not empty). Active line is highlighted. |
| POC-04 suggest line | built | Uses the 2 lines above, keywords and syllable distance. Each candidate shows its scores. Refresh and dismiss do not change the draft. |
| POC-05 rhyming line | built | Anchor is the line above or a chosen word. Hum `wordRhyme` must be at least 0.7. If nothing rhymes, it says so. |
| POC-06 generate | built | Fills empty lines only. A line the user typed during the request is kept. Cancel and errors keep the draft. |
| POC-07 keywords | built | Keywords rank candidates. Unmatched keywords are reported, not promised. |
| POC-08 save/copy/clear | built | Plain text in line order. Clear asks to confirm. The draft is kept in localStorage. |
| POC-09 speech to writing | built | "Insert into line" and "Use as rhyme word" act only on a click. |
| POC-10 corpus | built | `SPITFIRE_CORPUS` (default builtin) must be approved in the rights registry, else 409. `SPITFIRE_RESEARCH_LOCAL=1` permits a research corpus locally, and every response is marked research-only. Spitfire never calls songs, publication or audio. |

Verification: `test/spitfire.test.js` runs the real API (typed flow, no candidates, bad input, research
corpus refused, missing corpus, real rhymes). A headless Chromium probe at 390 px ran the typed flow
with no page errors: rhymes, keyword, rhyming candidate accepted, fill, reload kept the draft, clear
confirmed.

Known limits: the builtin corpus has 48 lines, so many anchors have no rhyming line ("lesson"). Candidates
are recombined corpus lines, not original writing. The pilot with 3-5 artists has not run. The speech
flow still needs a test in a real browser with a microphone.

## Audit fixes (2026-12-12)

B1 to B4 of [CREATIVITY-PILOT-AUDIT.md](CREATIVITY-PILOT-AUDIT.md) are fixed. See
[CREATIVITY-PILOT-AUDIT-RESPONSE.md](CREATIVITY-PILOT-AUDIT-RESPONSE.md) section B for commits, tests and runtime checks.
- Refresh shows lines not shown before, and says when there are no more.
- Answers for an older draft are never applied (line ids and a draft revision).
- Recombinations cover all eligible cadence phrases, independent of corpus order.
- A server with a research-only corpus binds loopback and refuses remote, forwarded and foreign-Host requests.
Microphone and artist testing: [SPITFIRE-USABILITY-TEST.md](SPITFIRE-USABILITY-TEST.md). Not yet run.
