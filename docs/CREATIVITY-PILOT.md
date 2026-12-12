# C03/C08 development pilot 1: discovery vs realization

Date: 2026-12-11. Branch: research/workstreams-abc. Spec: docs/CREATIVITY-BENCHMARK.md (C03 analogical
and semantic creativity, C08 joint creativity). **Development split only.** The confirmatory families
in `bench/creativity/sealed/test-families.jsonl.gz` (24 families, sha256
abf5d9576f41d9a5a9d3edc7a55b219a526069feecf29e4ca59ccfe9722abe99) were not opened. X1, E0-E2, the
comparison test split and the preregistered criteria are unchanged; their checksums verify.

**Status: no architectural claim.** Human ratings: 0 raters so far (3 needed). GPT-6.2 High: pending (no
key on this host). Everything below is development evidence for iteration.

> **Corrected evaluation (2026-12-12).** The audit ([CREATIVITY-PILOT-AUDIT.md](CREATIVITY-PILOT-AUDIT.md))
> found errors in this pilot's evaluation. The results below are dev1 and are kept unchanged. Corrected,
> versioned results (dev2), the changes in interpretation and the remaining blockers are in
> [CREATIVITY-PILOT-AUDIT-RESPONSE.md](CREATIVITY-PILOT-AUDIT-RESPONSE.md). Read that first.

## 1. What was separated

| Task | Input | Output | Measured |
|---|---|---|---|
| T1 discovery | subject pair | a ground (shared trait) | produced?, matches an oracle ground word |
| T2 realization | a relation (tenor, vehicle, ground, correspondences) | one bar | fidelity, grammar, aptness, originality, flow |
| T3 constrained realization | the relation + frozen rhyme anchor + syllable window | one bar | the T2 measures + rhyme + syllables |

Relation sources (frames): **oracle** (independently authored relations in `dev-families.jsonl`,
see `AUTHORING-NOTE.md`), **inventory** (the existing hand mapping inventory, `lyrics/mappings.js`),
**gloss** (data-driven: WordNet 3.0 gloss, synonym and hypernym overlap plus the simile harvest; no hand
entries). Calibration of the dev labels: 50 items, two labelers, kappa 1.0. Both labelers are AI agents
and the items are clear cases, so this agreement says little about hard items.

## 2. Resources investigated before building

| Resource | Kind | Licence | Used? |
|---|---|---|---|
| WordNet 3.0 (Princeton) | lexical database: synsets, glosses, hypernyms, irregular forms | WordNet licence (permissive) | yes: `lyrics/wordnet.js`, `lyrics/morph.js`, gloss discovery, compat check |
| Veale and Hao "as ADJ as a NOUN" simile harvesting | method for property norms of vehicles | method (paper) | yes, re-run on 92 US-PD Gutenberg books: 908 instances, 555 vehicles, 337 properties (`corpus/harvest-similes.js`). Sparse. |
| RosaeNLG | rule-based JS surface realizer (Apache-2.0) | Apache-2.0 | surveyed; not added (no new dependency); its english-verbs-irregular data is the same as WordNet exceptions |
| SimpleNLG | Java realizer | MPL | surveyed; JVM dependency, not added |
| Buchanan et al. feature norms | property norms | licence unclear | not used |
| Word trigram LM, stupid backoff (Brants et al. 2007) | statistical baseline | own code | yes: `lyrics/ngram.js`, 4.2 M tokens of US-PD text, constrained beam search |

## 3. Realizer conditions (`lyrics/realize.js`)

- **legacy**: concept-first v1.0.0 clause logic. Raw ground pasted in, rule-only articles, arbitrary rhyme
  tags "in/on/with/by the X".
- **notags**: legacy without the rhyme tags.
- **morph**: notags + WordNet morphology, agreement, mass nouns, and templates fitted to the ground's
  phrase type.
- **compat**: morph + a rhyme word is allowed only if WordNet or the simile harvest relates it to the frame.
- **ngram**: trigram LM with the tenor and vehicle forced in order ("none": no relation;
  "oracle": oracle ground words also forced).
- **concept-map-e2e**: the shipped concept-first system end to end, given only the subject pair.

## 4. Results (dev, 20 families; T3 = 3 seeds, k = 64)

### 4.1 Discovery (T1)

| Method | Produced a ground | Matches an oracle ground |
|---|---|---|
| inventory | 5/20 | 1/20 (d17 "holds") |
| gloss (WordNet + harvest) | 5/20 | 0/20 |

Grounds found: "tall" (immigration/grafting), "possession", "process", "cause", "urban", "boundary".
**Neither automatic method generalizes to these new subjects.** The inventory has no domain for most
tenors and vehicles. WordNet glosses share only hypernym-level words. The harvest covers few modern
vehicles. Discovery, not realization, is the binding limit of the current architecture.

### 4.2 Form (automatic, T3)

| Condition | rhyme ok | syllables in window | both |
|---|---|---|---|
| legacy [oracle] | 0.95 | 0.72 | 0.67 |
| notags [oracle] | 0.10 | 0.60 | 0.05 |
| morph [oracle] | 0.23 | 0.82 | 0.18 |
| compat [oracle] | 0.50 | 0.83 | 0.43 |
| compat [inventory] | 0.20 | 0.35 | 0.15 |
| compat [gloss] | 0.20 | 0.40 | 0.15 |
| ngram [none] | 0.50 | 0.55 | 0.50 (9/20 produced nothing) |
| ngram [oracle] | 0 | 0 | 0 (no output: forced ground words leave no path) |
| concept-map-e2e | 0 | 0.30 | 0 |
| Claude Opus 5.5 (T3) | 0.95 | 0.75 | 0.75 |

Legacy's rhyme rate comes almost entirely from the arbitrary tags (0.95 -> 0.10 without them).
Semantic compatibility recovers about half of it with related words only.

### 4.3 Judge diagnostic (not evidence of quality)

Blind, one LLM judge (Claude Sonnet 5.5), 71 bars, 1-5 per dimension, scored separately:

| System (T3, seed 1) | n | grammar | fidelity | aptness | originality | flow |
|---|---|---|---|---|---|---|
| legacy [oracle] | 20 | 1.80 | 2.75 | 2.70 | 1.65 | 2.10 |
| compat [oracle] | 20 | 3.25 | 3.90 | 3.70 | 2.50 | 3.25 |
| ngram [none] | 11 | 1.45 | 2.36 | 2.45 | 1.45 | 1.73 |
| Claude Opus 5.5 | 20 | 3.70 | 4.15 | 4.25 | 3.80 | 3.60 |

Read with care: compat's fidelity uses the oracle's own words (18% of its 3-grams are copied from the
supplied relation text, Opus 2%). It shows that grammar repair helps realization. It does not show that
the system can find or express a relation by itself. The judge and the Opus reference are the same
model family.

### 4.4 Originality proxies (`rating-r1/overlap.json`)

Share of 4-grams found in 4.2 M tokens of US-PD text: ngram 0.21 (82% of bars have at least one),
compat 0.013, legacy 0, Opus 0. Overlap with the dev example bars: Opus 0.016 (d01 ends "left
standing", like the example; the prompt did not show the example).

### 4.5 Examples (T3, seed 1)

| d09 grief / tides | |
|---|---|
| legacy | My grief returns on a predictable schedule as tides by the potion |
| morph, compat | Calendar of anniversaries is the tide table |
| ngram | And the grief which she had never like tides emotion |
| concept-map-e2e | Still I still carry the tide, my grief is a flood |
| Opus | Her birthday's high tide, the date's the moon dragging my emotion |

| d11 rent / toll bridge | |
|---|---|
| legacy | And now the rent is an a toll bridge with the recording |
| compat [oracle] | Rent is like a toll bridge: paying to reach your own bed, crossing |
| compat [gloss] | And now rent is a toll bridge, crossing |
| Opus | Landlord's booth, lease bridge, monthly toll just to make my bedroom crossing |

Failure shapes seen: double article from the legacy realizer ("an a toll bridge"); a rhyme word tacked on
after a colon ("..., crossing"); verbatim oracle correspondences as the whole bar; n-gram fragments
("which she had never like").

## 5. Conclusions for iteration (dev only)

1. The current architecture does **not** generalize to new subjects at the discovery step (1/20).
2. Given a correct relation, corrected grammar plus semantic compatibility is the best non-LLM realizer
   here. It still fails form on more than half the items and leans on the supplied wording.
3. Legacy's high structural conformance is produced by meaningless rhyme tags. Structural conformance is
   not a quality proxy.
4. The simple trigram baseline meets form about as often as compat [oracle], with much worse grammar and
   fidelity.

## 6. Open before any claim

- Human ratings: `bench/creativity/rating-r1/rate.html` (round c03c08-r1-9805c8fb1e, 71 bars + 8
  repeats). Tally: `node bench/creativity/tally-ratings.js bench/creativity/rating-r1/key.json votes-*.json`.
  It validates ballots, excludes repeats from means, and sets `claims_allowed` false below 3 raters.
- GPT-6.2 High answers (see `bench/creativity/references/README.md`).
- The confirmatory run on the sealed families, after the protocol is frozen.

## 7. Reproduce

```
node bench/creativity/run.js --out bench/runs/creativity-dev1   # needs WordNet + similes + PG books (data/, gitignored)
node bench/creativity/score-references.js bench/creativity/references/claude-opus-5-5.answers.jsonl
node bench/creativity/rate.js
node bench/creativity/overlap.js bench/creativity/rating-r1
```
Manifest with input and implementation hashes: `bench/creativity/results/dev1/manifest.json`.
