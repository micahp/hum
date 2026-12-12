# Creativity pilot and Spitfire P0 audit

Audited snapshot: `941cc9f`, branch `research/workstreams-abc`. Status: open findings, source inspection; not a runtime certification.

This records the independent review previously delivered in chat. It is the actionable audit for the next coding-agent pass. Read [CREATIVITY-PILOT.md](CREATIVITY-PILOT.md), [CREATIVITY-BENCHMARK.md](CREATIVITY-BENCHMARK.md), [SPITFIRE-P0-STATUS.md](SPITFIRE-P0-STATUS.md), [SPITFIRE-ROADMAP.md](SPITFIRE-ROADMAP.md), and the prior [research specification](RESEARCH-SPEC.md). Source links below are pinned to the audited commit so that line numbers remain stable.

## A. Research evaluation defects

### A1 — High: discovery metric measures lexical overlap, not correct analogy

Source: [bench/creativity/run.js:71–75](https://github.com/micahp/hum/blob/941cc9f/bench/creativity/run.js#L71-L75); [metrics.js:7–8](https://github.com/micahp/hum/blob/941cc9f/bench/creativity/metrics.js#L7-L8); [lyrics/discover.js:1–9,21–30,62–84](https://github.com/micahp/hum/blob/941cc9f/lyrics/discover.js#L1-L9).

The existing 1/20 inventory and 0/20 gloss results count whether a returned ground word overlaps reference vocabulary (including correspondence vocabulary). They are not semantic accuracy estimates. Valid alternative relationships may fail; invalid ones can pass. Discovery currently returns ground words, not relational correspondences.

Required:
- Preserve the old metric and results as lexical-match diagnostics.
- Define separate production, association, analogy validity/aptness and correspondence accuracy metrics. Evaluate the actual two operands and their relationship; permit alternative valid answers. Include literal, generic, strained, unrelated and meaningful novel relationships.
- Use independently authored judgments, blinded where feasible; identify AI judges explicitly and do not treat them as human evidence. Count abstentions and missing answers in end-to-end outcomes.
- Add adversarial fixtures where a correct paraphrase has no reference-word overlap and an incorrect relationship shares a reference word. Report disagreement and uncertainty. Do not tune against sealed families.

### A2 — High: unfair concept-map end-to-end constraint comparison

Source: [bench/creativity/run.js:102–105](https://github.com/micahp/hum/blob/941cc9f/bench/creativity/run.js#L102-L105).

The old concept-map composer receives a subject-pair prompt but not the required rhyme anchor or syllable window. A line is extracted from its song and scored against those constraints after generation. Its 0% joint form result cannot establish its constrained-generation capability.

Required: preserve this as an unconstrained diagnostic; create an explicitly constrained adapter/condition that actually receives both requirements, or mark the baseline unsupported for T3. Use equivalent information, output unit, selection protocol and reported budget. Do not cherry-pick a successful line from a longer song. Test that changing either constraint reaches the actual generation path, and show failure when no output is feasible.

### A3 — High: missing-output bias in ratings

Source: [bench/creativity/rate.js:40–46](https://github.com/micahp/hum/blob/941cc9f/bench/creativity/rate.js#L40-L46); [tally-ratings.js:45–79](https://github.com/micahp/hum/blob/941cc9f/bench/creativity/tally-ratings.js#L45-L79).

The trigram condition produced 11 of 20 bars; the other nine are omitted from the rating round. Ratings of produced lines are legitimate conditional quality measures, but cannot stand for overall performance. The paired rating comparisons also restrict to families with outputs from both systems.

Required: retain conditional ratings, report denominator and coverage for every system, and add an all-assigned-family outcome (e.g. valid output satisfying constraints and minimum human quality thresholds, no-output counted as failure). Predefine how abstention, ties, technical errors and missing outputs are handled; do not fabricate grammar scores for nonexistent text. Report conditional and unconditional results and paired-family denominators. Test 11/20 output coverage and a system that abstains on all families. Rebuild the rating round with new identity if its inputs change; never reuse ballots under a changed key.

### A4 — Medium: joint operand aggregation is mathematically wrong; semantic operand validity is separate

Source: [bench/creativity/run.js:115–123](https://github.com/micahp/hum/blob/941cc9f/bench/creativity/run.js#L115-L123); [metrics.js:10–25](https://github.com/micahp/hum/blob/941cc9f/bench/creativity/metrics.js#L10-L25); compare [score-references.js:24–26](https://github.com/micahp/hum/blob/941cc9f/bench/creativity/score-references.js#L24-L26).

**Specific bug:** Math.min(total_tenor_present, total_vehicle_present) / n is not the joint per-output presence rate. If output A contains only the tenor and B only the vehicle, the current aggregate yields 50% instead of 0%. The LLM reference scorer already uses a per-row conjunction, so the two scores are not directly comparable.

Required: count `tenor_present && vehicle_present` per row, aggregate using all assigned rows with failures included, use the same implementation for references and Hum, and add the disjoint-presence counterexample regression test. Separately preserve/label literal lexical presence as a diagnostic; add a human-validated semantic operand/mapping fidelity measure that accepts implicit references and paraphrases without rewarding incoherent mentions. Do not conflate the mathematical fix with semantic evaluation.

### A5 — Medium: incomplete manifest input hashing

Source: [bench/creativity/run.js:39–61](https://github.com/micahp/hum/blob/941cc9f/bench/creativity/run.js#L39-L61).

The pilot records training filenames and token count, not exact content hashes for the 25 books and song corpus. WordNet noun-data hash alone does not cover every resource used by morphology/discovery. Implementation dependencies and reference prompt/answer provenance are incomplete.

Required: hash the exact bytes of every consumed training text and corpus file, all loaded WordNet dictionaries/indexes/exceptions, simile harvest, complete dev tasks, reference prompts and fixed reference answers, transitive implementation/config/dependency lock inputs. Record runtime, versions, candidate budgets, seeds and selection protocol. Separate immutable generation manifests from evaluation/reference manifests where appropriate. Ensure a content change with identical filename/token count invalidates equivalence. Preserve historical manifests; version new results rather than rewriting old ones.

### A6 — High: compatibility is not grammatical realization

Source: [lyrics/realize.js:174–177,181–206](https://github.com/micahp/hum/blob/941cc9f/lyrics/realize.js#L174-L206).

The compat variant still permits appending a related rhyme noun after a comma. Semantic association is not evidence that a word is grammatically or semantically licensed in the sentence. This partly recreates the shortcut removed from legacy.

Required: isolate a no-detached-tag baseline and a condition that realizes rhyme-bearing words in a licensed grammatical/semantic role. Compare under the same oracle inputs and constraints. Test that a related but disconnected suffix is rejected. Report form, fidelity, fluency, aptness and originality separately. Do not expand handwritten templates to memorize dev examples.

## B. Spitfire P0 product defects

### B1 — Refresh is deterministic

Source: [lyrics/nextline.js:58–78](https://github.com/micahp/hum/blob/941cc9f/lyrics/nextline.js#L58-L78); [public/spitfire.js:94–115](https://github.com/micahp/hum/blob/941cc9f/public/spitfire.js#L94-L115).

Refresh resubmits identical inputs and returns the same ordered candidates. Implement meaningful next-page/previously-shown exclusion or explicitly seeded alternative sampling; preserve rhyme constraints. If exhausted, explain rather than silently repeat. Test multiple refreshes and exhaustion.

### B2 — Stale draft responses

Source: [public/spitfire.js:48–61,94–119,138–164](https://github.com/micahp/hum/blob/941cc9f/public/spitfire.js#L138-L164).

Fill checks empty slots by numerical index but cannot distinguish a cleared/reordered/replaced draft. Candidate selection also retains an old slot index. Clear/add/remove or edit during requests can apply results to changed context. Use stable line identities and draft revision/snapshot validation or abort/discard on conflicting mutations; preserve user edits and prevent stale result insertion after clear. Add browser tests with deliberately delayed/reordered responses and cancellation.

### B3 — Corpus ordering bias

Source: [lyrics/nextline.js:21–35](https://github.com/micahp/hum/blob/941cc9f/lyrics/nextline.js#L21-L35).

The first 4,000 recombinations are selected by nested corpus-order loops, which may exclude most later cadence phrases. Use bounded, reproducible diversified sampling across eligible phrases, or indexed ranking; measure coverage/latency and sensitivity to corpus reordering. Keep a small baseline; avoid enumerating the entire Cartesian product.

### B4 — Research-local access not enforced

Source: [server/spitfire.js:45–52](https://github.com/micahp/hum/blob/941cc9f/server/spitfire.js#L45-L52); [server/index.js:11](https://github.com/micahp/hum/blob/941cc9f/server/index.js#L11); [server/config.js:46–47](https://github.com/micahp/hum/blob/941cc9f/server/config.js#L46-L47).

The SPITFIRE_RESEARCH_LOCAL flag allows research-only responses but does not itself restrict clients to local access. Default listen call does not specify loopback. Fail closed for public deployments; use a genuinely isolated local research server with loopback binding and appropriate access control, accounting for proxies and forged forwarding headers. Do not expose research-only candidates or fill responses to unauthenticated remote clients. Test actual server binding and access, not only configuration flags. Review the existing Hum research-mode API and export pathways for the same boundary. Rights registry metadata is not independent legal clearance; ensure required obligations are respected in actual downstream usage.

## C. Remaining verification and next research work

- P0 acceptance remains open: real microphone start/listen/rhyme/insert/stop; permission denied/unsupported browser and stale speech tests; artist pilot; representative latency measurement (p95, not ten-call mean or range). Typed API and headless UI verification were reported by the agent, not independently rerun by this reviewer.
- Fix A1–A5 before opening any sealed confirmatory families. Address A6 through a controlled realization ablation. Preserve E0–E2, X1, dev1, existing tests/criteria and sealed data. Publish corrected development results alongside original results; no retroactive pass criteria.
- Investigate structure-mapping, relational similarity and conceptual blending as alternatives to shared-gloss words. Research first; compare a minimal relational approach to current discovery methods. Distinguish association from structural analogy; a comprehensive knowledge graph is not required.
- Establish an independent C04 wordplay/polysemy baseline in parallel, rather than treating C03 as the entire research objective.
- Obtain the GPT-6.2 High reference using frozen prompts, recording exact configuration and limitations. Preserve Claude's cohort. Rebuild the blind round only after evaluation corrections and before any votes. Collect independent human ratings; three raters are a pilot minimum, not sufficient by themselves to establish architectural superiority.
- Keep Spitfire P0 narrow and independent from the research architecture. Do not merge into main without owner approval.

## D. Audit limits

Source inspection at 941cc9f verified the nine commits following 409581c and examined the discovery, realization, benchmark, rights, provenance, frontend/API and selected test paths. The 104 passing tests, local run artifacts/checksums, headless browser results, human ratings and real microphone behavior were not independently reproduced. Sealed confirmatory families were not opened. Root AGENTS.md and CLAUDE.md were unavailable. Findings are source-based, not claims of reproduced failures or exhaustive review. This file does not alter experimental code, results or preregistered criteria.

For each fix, report exact commit, source location, new regression tests, actual runtime verification, remaining blockers and whether the result changes any prior interpretation. No implementation is accepted solely because tests pass or a component exists.
