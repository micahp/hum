# Response to the creativity pilot and Spitfire P0 audit

Audit: [CREATIVITY-PILOT-AUDIT.md](CREATIVITY-PILOT-AUDIT.md) (snapshot 941cc9f). Branch
`research/workstreams-abc`. Date: 2026-12-12. Nothing was merged into main. The sealed confirmatory
families were not opened. E0 to E2, X1, dev1, rating round r1, the Claude reference cohort and the
preregistered criteria are unchanged.

Verification: `npm test` 138 tests, 131 pass, 7 skipped (the browser tests, which need
`HUM_PLAYWRIGHT`). With `HUM_PLAYWRIGHT=/root/legendarypicks/node_modules/playwright/index.js`:
138 of 138 pass.

## A. Research evaluation

| Finding | Commit | Source | Regression tests | Runtime verification |
|---|---|---|---|---|
| A1 discovery metric | b0fe3f7, c565b27, 73b3f59 | `bench/creativity/metrics-v2.js` (`lexicalMatchDiag`, `operandAssociation`, `discoveryOutcomes`), `bench/creativity/discovery-eval.js`, `lyrics/discover.js` (`discoverRelational`) | `test/creativity-v2.test.js` "A1 adversarial" (a valid paraphrase with no reference word fails lexical match; a wrong relation sharing "round" passes it; judged outcome reverses both; missing proposals count as failures; AI labels are not human), "A1 relational"; `test/rating-v2.test.js` "discovery packet" | dev2 run; blind discovery round `c03-disc-r1-5aeae49141` (94 items: 15 method proposals, 59 authored relations, 20 foreign controls); AI diagnostic labels by Sonnet 5.5 |
| A2 unfair concept-map comparison | 2a1cff5, b0fe3f7 | `lyrics/concept.js` (`searchLine`, `composeConceptLine`), `bench/creativity/run-v2.js` | "A2: the old composer still reproduces dev1 exactly", "A2: both constraints reach the generation path", "A2: an infeasible window is reported as a failure" | dev2: `concept-map:constrained` 60 rows; dev1 extraction kept as `T3-diag`, outside T3 |
| A3 missing-output bias | c565b27, 1bc5510 | `bench/creativity/rate-v2.js`, `bench/creativity/tally-ratings-v2.js`, `metrics-v2.js` (`aggregate`) | "A3: 11 of 20 outputs", "A3: a system that abstains on every family", `test/rating-v2.test.js` (statuses, outcome rule, below-threshold, ties, AI vs human, new round id refuses old ballots) | Round r2 `c03c08-r2-8d22b0273d` (GPT pending); round r3 `c03c08-r3-7a4faf562d` (both references, 123 items + 8 repeats, 9 no-output rows counted) |
| A4 joint operand aggregate | b0fe3f7 | `metrics-v2.js` (`aggregate`, `measureLine`), `bench/creativity/reaggregate-dev1.js` | "A4: disjoint presence counterexample" (dev1 formula 0.5, per-row 0), "A4: references and Hum use the same per-line measure" | `results/dev2/dev1-reaggregated.json`: only concept-map changed, 0.45 to 0.10 |
| A5 manifest hashing | b0fe3f7 | `bench/creativity/manifest.js`, `run-v2.js` | "A5: a content change with the same name and size changes the hash", "A5: the implementation closure covers transitive imports" | `results/dev2/manifest.json`: 25 books, songs, 9 WordNet files, similes, dev families, 20 implementation files (transitive import closure), package versions, runtime, budgets, selection protocol |
| A6 compat is not grammatical | 2a1cff5 | `lyrics/realize.js` (`licensedSynonym`, variant `licensed`) | "A6: dev1 variants reproduce dev1 exactly", "A6: a related but disconnected word is not licensed", "A6: licensed never appends a detached addition" | dev2 T3 for all five variants; r3 rates morph, compat and licensed separately on five dimensions |

Not done under A: a semantic operand-fidelity measure validated by humans (A4, second part). The
fidelity dimension in r3 is that measure; it has AI ratings only. No human ratings exist for r1, r2, r3
or the discovery round.

## B. Spitfire P0

| Finding | Commit | Source | Regression tests | Runtime verification |
|---|---|---|---|---|
| B1 deterministic refresh | 2559ee2, 8f21048 | `lyrics/nextline.js` (`exclude`, `exhausted`), `server/spitfire.js`, `public/spitfire.js` | `test/spitfire-access.test.js` "B1: refresh returns new lines until exhausted" (rhyme kept on every page); browser "B1: Refresh in the page shows lines not shown before" | headless Chromium |
| B2 stale draft responses | 8f21048 | `public/spitfire.js` (line ids, `rev`, `draftChanged`) | `test/spitfire-browser.test.js`: 6 B2 tests with held responses (edit during search, stale list pick, pick by id, Generate then Clear, Generate then edit, out-of-order answers). 5 of the 7 browser tests fail on the old page | headless Chromium 148 via Playwright |
| B3 corpus-order bias | 2559ee2 | `lyrics/nextline.js` (`candidatesFor`, `textHash`) | "B3: candidates depend on the phrase set, not on corpus order; budget spread over all cadences" | `bench/spitfire/sampling.js` on 3000 PG song lines: cadence coverage 0.0003 (1 of 3731) before, 0.998 after |
| B4 research-local access | 2559ee2, 8f21048 | `server/access.js`, `server/app.js`, `server/index.js`, `server/config.js` (`HOST`) | `test/spitfire-access.test.js`: loopback bind, public HOST refused, forwarded headers (4 kinds) refused, foreign Host refused, a real non-loopback socket refused, approved corpus still served behind a proxy | real sockets on 127.0.0.1 and on the host's external interface |

B4 also covers the Hum writer: when `LYRICS_CORPUS` is research-only, the whole server is local-only.
This changes behaviour: a server with a research-only corpus behind a tunnel or proxy now refuses every
request. Rights registry metadata is still not legal clearance.

Latency (p95 over 200 HTTP calls, builtin corpus): rhymes 130 ms, candidates 190 ms, rhyming candidates
71 ms, fill 105 ms. Protocol for microphone and artist tests: [SPITFIRE-USABILITY-TEST.md](SPITFIRE-USABILITY-TEST.md).
No real microphone test and no artist session has been run.

## C. Research work

- GPT-6.2 High reference: collected (1bc5510). Codex with the ChatGPT account refused `gpt-6.2`. The
  owner chose `openai/gpt-6.2-sol` with reasoning effort high via OpenRouter. 60 of 60 answers,
  first attempt, $0.42. Details: `bench/creativity/references/README.md`.
- Alternative mechanisms and C04: [CREATIVITY-MECHANISMS.md](CREATIVITY-MECHANISMS.md).

## D. Corrected dev results (dev2, T3, 20 families; rates over all assigned rows)

| Condition | Assigned | Produced | Rhyme | Syllables | Both | Literal operands (diagnostic) |
|---|---|---|---|---|---|---|
| realize:legacy [oracle] | 60 | 60 | 0.95 | 0.72 | 0.67 | 1.00 |
| realize:compat [oracle] | 60 | 60 | 0.50 | 0.83 | 0.43 | 0.68 |
| realize:morph [oracle] (no-tag baseline) | 60 | 60 | 0.23 | 0.82 | 0.18 | 0.72 |
| realize:licensed [oracle] | 60 | 60 | 0.23 | 0.82 | 0.18 | 0.72 |
| realize:notags [oracle] | 60 | 60 | 0.10 | 0.60 | 0.05 | 1.00 |
| ngram [none] | 20 | 11 | 0.50 | 0.55 | 0.50 (0.91 of produced) | 0.55 |
| ngram [oracle] | 20 | 0 | 0 | 0 | 0 | 0 |
| concept-map: constrained | 60 | 60 | 0.60 | 0.88 | 0.48 | 0.23 |
| concept-map: unconstrained (dev1, diagnostic only) | 20 | 20 | 0 | 0.30 | 0 | 0.10 |
| Claude Opus 5.5 | 20 | 20 | 0.95 | 0.75 | 0.75 | 0.05 |
| GPT-6.2 High | 20 | 20 | 0.95 | 0.45 | 0.40 | 0.30 |

AI diagnostic (Sonnet 5.5, r3; not human evidence), all-family success per the predefined rule (both
constraints met and median grammar and fidelity at least 3): Opus 0.75, GPT-6.2 High 0.35, compat 0.45,
morph 0.20, licensed 0.15, legacy 0.05, ngram 0.05, concept-map constrained 0.

## E. Changes to prior interpretation

- dev1 said the concept-map system met both constraints 0%. That number came from an unfair test. With the
  constraints given, it meets both in 48% of lines. Its AI-judged fidelity is the lowest of all systems.
- dev1 said concept-map had both operands in 45% of lines. The per-line rate is 10% (constrained: 23%).
  No other dev1 operand number changed.
- dev1 discovery "1/20 inventory, 0/20 gloss" was lexical overlap. Under the AI judge, no non-LLM method
  produced a valid analogy (0/20 each). This is lower than dev1 suggested for the inventory.
- The compat gain over morph (0.43 vs 0.18 both constraints) comes from detached additions. The licensed
  variant, which only rhymes through a synonym in the same slot, equals morph (0.18). So, without
  detached tags, the realizer's constrained success is 0.18. The prior "compat 0.43" is not a grammatical
  realization result.
- The trigram's 0.50 was already over all 20 families in dev1. Its conditional rate (0.91 of produced)
  is now reported next to it.

## F. Remaining blockers

1. Human ratings: none for r3 or the discovery round. Three raters are the pilot minimum. No quality
   claim is made until they exist.
   Raters need no repository or server: `node bench/creativity/serve-rating.js` serves only the two
   blind pages (`/r3/`, `/discovery/`), never a key, and stores submitted ballots in
   `bench/runs/human-ballots/<round>/` (outside git, they hold rater names). With `--proxy`, it passes all other
   paths to the Spitfire server, so one Cloudflare quick tunnel serves Spitfire and both rounds. Ballots are checked against the page's own round id and item ids, and must be human.
2. Real microphone and artist sessions (protocol ready).
3. A sealed confirmatory C04 set does not exist. Author and seal one before any C04 claim.
4. The composition pool itself changes slightly with corpus order (13 of 7788 phrases on PG songs). The
   candidate set is order-independent for a fixed pool only.
5. Sealed C03 families stay sealed until human ratings confirm the corrected evaluation.
