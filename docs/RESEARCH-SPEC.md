# Sub-Line Computational Lyricism: Research Specification

## 0. Research mission (2026-12-11)

**Rap is the experimental environment. Computational linguistic creativity is the research subject. Hum is the research engine. Spitfire is the practical application.**

Hum investigates computational linguistic creativity through explicit representation and joint optimization of phonological, prosodic, lexical, semantic, referential, cultural and discourse structures, using rap lyric composition as its primary experimental domain. The objective is to determine whether independently controllable linguistic mechanisms improve originality, creative expression, structural controllability and conceptual coherence relative to retrieval-based and general-purpose language generation systems.

The original research question below remains an important subproblem; it is not the full mission. DeepBeat is a historical baseline, not an architectural destination. Contemporary LLMs and human lyricists are reference systems, and hybrid LLM-plus-explicit-constraint experiments may also establish useful results. The standalone Hum engine remains non-LLM. No architecture or priority claim is assumed.

See [Computational Linguistic Creativity Benchmark](CREATIVITY-BENCHMARK.md) for the proposed task suite, escalating constraints, baselines, evaluation protocol, qualitative GPT-6.2 example and research gates. Existing results and preregistered gates remain unchanged. [Spitfire's product roadmap](SPITFIRE-ROADMAP.md) retains the narrow original-Spitfire-plus-DeepBeat PoC independently of this research.

---

## 1. Research Question

> **Does explicitly modeling sub-line phonological and prosodic graph structure improve form controllability, internal/mosaic rhyme topology, and structural transfer fidelity compared with line-level composition (Malmi et al., 2016) and compute-matched baselines — without relying on large language models?**

Existing non-neural computational lyric systems such as **DeepBeat** (Malmi et al., 2016) operate on **whole lines** as atomic compositional units. However, rap and sung lyricism are organized across sub-line linguistic and musical scales: phonemes, syllables, phonological words, prosodic hemistichs/caesurae, metrical bars, and multi-bar rhyme chains.

This repository implements an end-to-end, **zero-LLM computational linguistics & computational phonology framework** extending the 2015 **Spitfire** lineage into multi-scale lyrical representation, empirical phonological validation, sub-line composition, and structural transfer.

---

## 2. Prior Work: Exact Reproductions vs. Empirical Extensions

| Reference | Original Method | Status in `hum/lyrics` | Module |
|---|---|---|---|
| **Hirjee & Brown (2009, 2010)** *Rhyme Analyzer* | Symmetric phoneme log-odds substitution matrices learned from aligned rap verses | **Empirically fitted on MCFlow** (95 train songs / 36 artists; 29 held-out songs / 9 unseen artists) with 3-pass EM coda alignment + empirical Bayes shrinkage, evaluated side-by-side against a hand-set articulatory heuristic baseline | [`lyrics/fit_phonemes.js`](../lyrics/fit_phonemes.js), [`lyrics/rhyme.js`](../lyrics/rhyme.js), [`lyrics/phoneme_model.json`](../lyrics/phoneme_model.json) |
| **Malmi et al. (2016)** *DopeLearning / DeepBeat & Raplyzer* | Line-level retrieval/ranking + `avg_rhyme_length` over 15-word vowel lookback (`l = 1 -> 0`, line deduplication, identical-word chain stop) | **Exact Raplyzer metric reproduction** (`computeRaplyzerDensity`) + line-level `deepbeat` retrieval baseline | [`lyrics/analyze.js`](../lyrics/analyze.js), [`lyrics/compose.js`](../lyrics/compose.js) |
| **Eastwood & Hinton (2016)** *WSJ Hamilton Algorithm* | Grouping internal, terminal, and multisyllabic rhymes into cross-line phonetic families | **Extended into a 6-scale typed graph** (`phonetic_rhyme`, cross-word `compound_rhyme`, `assonance`, `alliteration`, `metrical_parallel`) | [`lyrics/graph.js`](../lyrics/graph.js), [`lyrics/analyze.js`](../lyrics/analyze.js) |
| **Condit-Schultz (2016)** *MCFlow* | 124 Humdrum `.rap` transcriptions encoding `**recip`, `**stress`, `**tone`, `**break`, `**rhyme`, `**ipa`, `**lyrics` | **Lossless 8-spine ingestion & reconciliation** (`66,407` vocal syllables, `6,399` rests, `392/392` verses beat-conserved, `26,796` distinct-word human rhyme pairs) | [`lyrics/mcflow.js`](../lyrics/mcflow.js) |

---

## 3. Empirical Findings on MCFlow (124 Billboard Rap Songs, 1979–2014)

### 3.1 Dictionary-to-Performance Phonological Divergence (`53,792` CMUdict-aligned words)

Comparing standard American English CMUdict pronunciations against MCFlow's performed `**ipa` transcriptions quantifies why naive dictionary lookup misses real hip-hop rhymes:

- **Velar nasal fronting (`-IH NG -> -IH N`)**: `1,588 / 1,864` (**85.19%**) of dictionary `-ing` endings are performed with alveolar `[n]`.
- **Word-final coronal stop deletion (`-CT / -CD`)**: `1,036 / 4,568` (**22.68%**) delete final `/t, d/`.
- **Post-vocalic `/r/` vocalization**: `821 / 5,305` (**15.48%**) vocalize or drop coda `/r/`.
- **`AO` vowel split**: **48.02%** realized as low back/central `AA` (cot-caught merger) and **27.84%** as `OW` (pre-rhotic *door/more/floor*).
- **Data-emergent consonant equivalences**: Unsupervised EM coda alignment automatically discovers AAE **TH-fronting** (`F ~ TH`: `+2.10` bits, `DH ~ V`: `+0.46` bits) and **unreleased voiceless stop place-neutralization** (`K ~ P`: `+2.48` bits, `P ~ T`: `+1.31` bits), whereas liquids `L ~ R` (`-1.25` bits) and coda voicing mismatches `D ~ T` (`-0.35` bits) are strongly disfavored.

### 3.2 Held-Out Artist Rhyme Detection (9 Unseen Artists, 29 Held-Out Songs)

Held-out test artists: *2pac, Dr. Dre, Jay-Z, LL Cool J, Marky Mark, Notorious B.I.G., Run-D.M.C., Tag Team, Warren G*.

| Phonological Space | Cohort | Pairs (`P` / `N`) | Model | ROC-AUC | PR-AUC | Best-F1 |
|---|---|---|---|---:|---:|---:|
| CMUdict (text-only) | All candidate pairs | `1,826` / `9,947` | Heuristic articulatory | `0.9543` | `0.7987` | `0.7913` |
| CMUdict (text-only) | All candidate pairs | `1,826` / `9,947` | **Learned Hirjee-Brown** | **`0.9579`** | **`0.8091`** | **`0.7970`** |
| CMUdict (text-only) | Imperfect / slant only | `976` / `9,808` | Heuristic articulatory | `0.9327` | `0.6663` | `0.6632` |
| CMUdict (text-only) | Imperfect / slant only | `976` / `9,808` | **Learned Hirjee-Brown** | **`0.9397`** | **`0.6952`** | **`0.6730`** |
| Performed IPA | All candidate pairs | `1,877` / `10,322` | Heuristic articulatory | `0.9664` | `0.8264` | `0.8233` |
| Performed IPA | All candidate pairs | `1,877` / `10,322` | **Learned Hirjee-Brown** | **`0.9695`** | **`0.8370`** | **`0.8242`** |
| Performed IPA | Imperfect / slant only | `894` / `10,154` | Heuristic articulatory | `0.9517` | `0.7078` | `0.7054` |
| Performed IPA | Imperfect / slant only | `894` / `10,154` | **Learned Hirjee-Brown** | **`0.9626`** | **`0.7291`** | **`0.7353`** |

---

## 4. Controlled Granularity & Structural Transfer Results (MCFlow Pool, Strict Compute Match `k = 64`)

Evaluated across `30` stratified form-targeted prompts (`bench/prompts.json`) drawing from the `95`-song MCFlow training pool (`5,193` lines / `14,200` sub-line prosodic phrases; config hash `4788958320486462`), with `subline` evaluating an `8 × 8 = 64` sub-line phrase grid per line to match `deepbeat`'s `64` whole-line evaluations (`740.8` vs. `742.4` candidates/song):

| Metric | `line-random` (`k=64`) | `deepbeat` (`k=64`, line-level) | `subline` (`8×8=64`, phrase-graph) |
|---|---:|---:|---:|
| Candidates evaluated / song | `742.4` | `742.4` | `740.8` |
| **Structural conformance (0–100)** | `57.36` | `86.36` | **`90.41`** |
| **Requested pattern accuracy** | `0.171` | `0.802` | **`0.855`** |
| **Syllable accuracy (±1)** | `0.318` | `0.750` | **`0.901`** |
| **Syllable accuracy (exact)** | `0.148` | `0.447` | **`0.804`** |
| End-rhyme rate | `0.113` | **`0.798`** | `0.697` |
| Internal rhymes / line | `0.431` | `0.546` | **`0.583`** |
| Sub-line phrases / line | `1.65` | `1.73` | **`2.02`** |

- **Paired bootstrap 95% CI (`subline - deepbeat`, `n = 30`)**:
  - Structural conformance: **Δ = `+4.05`** `[+1.763, +6.437]` (*significant*)
  - Note the compute-matched trade-off: under a fixed `64`-evaluation budget per line, decomposing `64` whole-line draws into an `8 × 8` hemistich grid narrows terminal candidate diversity (`8` cadence phrases vs. `64` line endings, Δ end-rhyme = `-0.101`) in exchange for nearly **doubling exact metrical syllable control** (`0.447 → 0.804`) and improving overall structural conformance (`+4.05`).
- **Sub-line structural transfer across `12` held-out unseen-artist MCFlow verses**:
  - Prosodic phrase within `±1` syllable: **`97.8%`** (`MAE = 0.135` syllables)
  - Stress-contour similarity: **`0.783`**
  - Sub-line rhyme topology F1: **`0.514`**
  - Maximum content-word overlap with source verse: **`0.0000` (`0%`)**

---

## 5. Multi-Scale Sub-Line Lyrical Graph (`lyrics/graph.js`)

Every analyzed text is decomposed into six explicit node scales with stable IDs:
1. **Phonemes (`p:k`)**: ARPAbet symbol, `onset | nucleus | coda` role, stress digit.
2. **Syllables (`s:k`)**: onset, vowel, coda, within-word `tail`, `crossWordTail` (enabling cross-word mosaic rhyme detection such as *"a vision" ~ "decision"*, *"on his" ~ "vomit"*), stress, and normalized bar phase.
3. **Words (`w:line:tok`)**: text, character offsets, ARPAbet `phones`, dictionary/fallback `source`, syllable IDs, lexical stress, SUBTLEX rank.
4. **Sub-Line Prosodic Phrases (`ph:line:p`)**: hemistich/caesura units segmented via punctuation and mid-bar prosodic clause/anchor boundaries.
5. **Lines (`l:line`)**: phrase IDs, stressed-beat count, stress contour, terminal anchor.
6. **Sections (`sec:s`)**: section kind and scheme.

Connected by typed edges: `phonetic_rhyme`, `compound_rhyme`, `assonance`, `alliteration`, `metrical_parallel`.

---

## 7. Pre-Referential Baseline (E0-E2) and Workstream A Verification

**What this section claims and what it does not.** Every number here measures structure, copying or
form. None of it shows that Hum writes good or original songs. Passing a structural benchmark is not
evidence of successful songwriting. That question is open until the blind human evaluation (7.4) has
votes.

### 7.1 Frozen baseline

- Git: branch `research/pre-referential-baseline` and tag `baseline-pre-referential-e0-e2`, both at `e982adf`.
  New work is on other branches. Do not merge to `main` until independently reviewed.
- The composer (`lyrics/compose.js`) is frozen at that commit. The R0-R4 semantic-scoring ablations designed in `docs/REFERENTIAL-SPEC.md` 9 need a composer change and are not run; the r1-r4 runs of 2026-12-11 are pool-view retrieval experiments (REFERENTIAL-SPEC 13).
- Manifests, summaries, logs and the corpus comparison are committed in `bench/baselines/pre-referential-e0-e2/`.
  Full outputs (`results.jsonl`, `lyrics.md`) contain MCFlow lyric text, so they stay out of git:
  `data/baselines/pre-referential-e0-e2-runs.tar.gz` (sha256 in `ARCHIVE.sha256`), and every original
  file's sha256 is in `SHA256SUMS`.

| Run | Corpus | Config hash | Held-out valid | Songs |
|---|---|---|---|---|
| E0 | builtin, 48 hand-written lines | `d255e79630e4748d` | no | 2,000 |
| E1 | mcflow-train, 95 songs / 36 artists | `705ae689b56eb089` | yes | 2,000 |
| E2 | mcflow-all, 124 songs | `4a52ba9b9ee16972` | **no** (generation configuration) | 2,000 |

Each run: 50 prompts (30 form, 20 meaning) x 4 systems (line-random, deepbeat, subline, template) x 10 seeds, k = 64.

Main results (from `compare.md`): going from 48 lines to 95 songs moved subline structural conformance
from 76.9 to 90.6 and exact syllable accuracy from 0.098 to 0.804. Going from 95 to 124 songs moved
nothing beyond noise. At E2 subline beats deepbeat on conformance (+2.9) and exact syllables (+0.36)
and loses on end rhyme (-0.10). Prompt keyword coverage is 0.114 for subline, below the template's 0.335.

### 7.2 Does the app use the configured generation corpus?

**Before this change: no.** `server/writer.js` called `compose()` with no pool, so the app always used
the 48 built-in lines. No setting existed. The `--corpus` choice only existed in `bench/run.js`.

**Now:** `LYRICS_CORPUS` (`builtin` | `mcflow-train` | `mcflow-all` | `jsonl:<path>`, default `builtin`)
selects the corpus. The pool is built the same way as in the benchmark. Each song's `writer_meta`
records `corpus`, `corpus_sha256` and `corpus_lines`. A corpus that fails to load is an error, not a
silent fallback. Test: `test/writer.test.js` checks that every sung word comes from a configured
jsonl corpus and that a missing file fails. The default stays `builtin`, because MCFlow lyrics are
copyrighted and must not ship in public songs.

### 7.3 Do the overlap metrics tell common phrases from substantial reproduction?

**Before: no.** `ngram_copy_rate` counted every shared 4-gram, so "in the middle of" counted as copying,
and `longest_copied_run` merged two copied phrases placed side by side into one long run.

**Now** (`lyrics/overlap.js`, old fields unchanged for comparability) each copied window is classed:

- **common**: the 4-gram is in >= 3 distinct source lines, or all 4 words are in the 1,000 most frequent SUBTLEX-US words;
- **distinctive**: any other copied window;
- **substantial span**: a chain of copied windows at consecutive positions covering >= 8 words, or a whole
  source line of >= 5 words copied verbatim, with at least one distinctive window.

Thresholds are defaults chosen by hand, not facts about copyright. Tests: `test/overlap-classes.test.js`.

Measured on the archived outputs with `bench/overlap-audit.js` (means per song; E2 corpus):

| System | verbatim lines | 4-gram copy | common | distinctive | words in substantial spans | songs with >= 1 substantial span |
|---|---:|---:|---:|---:|---:|---:|
| line-random | 1.000 | 1.000 | 0.365 | 0.635 | 0.817 | 1.000 |
| deepbeat | 1.000 | 1.000 | 0.370 | 0.630 | 0.862 | 1.000 |
| subline | 0.000 | 0.427 | 0.172 | 0.255 | 0.009 | 0.108 |
| template (negative control) | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| external LLM cohort (control, 50 songs) | 0.000 | 0.007 | 0.003 | 0.003 | 0.000 | 0.000 |

Reading: fluent text written without the corpus shares 0.7% of its 4-grams with MCFlow. Subline shares
42.7%, about 60 times that level, and 25.5% are distinctive. Subline rarely reproduces a long passage
(0.9% of words), but it splices short distinctive fragments of real lyrics. That is spliced source text,
not original writing. deepbeat reproduces whole lines by design. The controls produced no false
substantial spans. The template control is weak (about 12 distinct lines).

### 7.4 Blind human evaluation

- `bench/blind.js` builds a page per round: brief shown, no titles, no system names, sides randomized per
  pair, about 10% of pairs shown again with sides flipped. Raters answer six separate questions:
  meaning, coherence, originality, wordplay, cadence, overall, plus a "hard to sing" flag.
- Systems appear in the key only as random codes (`SA95`); the code map is a separate `unblind` block.
  `bench/tally.js` reports by code unless `--unblind`.
- `bench/tally.js` reports per dimension: head-to-head and overall win rates (ties = 1/2), naive Wilson
  intervals and prompt-cluster bootstrap intervals, and each rater's flipped-repeat consistency.
- Audit fixes (2026-12-11):
  - A repeat is always shown at least 5 items AFTER its original, with left and right swapped. The
    builder checks this for every repeat and stops if it fails. Originals get random sides.
  - Repeats are used ONLY for the consistency check. They are excluded from every win rate and
    interval (`repeat_votes` reports how many were left out).
  - Each round has a `round_id`, written into the page and the key. Each downloaded ballot carries
    `round_id`, a random `ballot_id` and the rater name (required). `tally.js` refuses the whole set
    if a ballot has the wrong round, a missing or duplicate `ballot_id`, a missing or duplicate rater
    (trimmed, case-insensitive), or one pair answered twice in a ballot.
  - Tests: `test/blind.test.js`.
- External reference: `bench/reference/llm-cohort.jsonl`, a fixed 50-song cohort from `claude-opus-5-5`
  with its protocol in `bench/reference/README.md`. It is static data. Hum has no LLM dependency.
- Round 1 was REGENERATED after the fixes, before any vote: `bench/runs/blind-round1/` (gitignored:
  MCFlow text), round id `round1-2026-12-11`, E2 deepbeat vs subline vs template vs LLM cohort, 60
  pairs + 6 repeats. `blind.html` sha256 `c7ffacb8...`, `blind-key.json` sha256 `df65164d...`. The
  earlier files (`162c6618...`, `54a7dfe9...`) are void; no votes were collected on them.

### 7.4a Benchmark manifest (benchmark_version 4.0.0)

`bench/run.js` now pins every input that can change an output, and all of them enter the config hash
(a resume with any change is refused): sha of every `lyrics/*.js|json`, `server/writer.js`,
`bench/run.js` and `package-lock.json`; Node version; full prompt-file shas and the prompt filter;
reference-file shas; transfer count; content policy and how many pool lines it removed; metric
versions; experiment inputs (comparison, concept and experiment versions, relevant share, noun
supersense file sha). The git commit and dirty flag are recorded as provenance but kept OUT of the
hash, so a docs-only commit does not void a run. Test: `test/experiments.test.js`.

### 7.4b Keyword coverage v2

`keyword_coverage` (v1) is kept unchanged so old runs stay comparable. `keyword_coverage_v2` drops
brief boilerplate (`song, songs, about, track, tune, lyric, lyrics, verse, chorus, anthem, ballad`)
before counting. Both are reported. Gold-based meaning metrics live in the referential report
(`bench/experiments/report.js`).

### 7.5 MCFlow holdout

The 9-artist / 29-song phonological test split is unchanged. `test/holdout.test.js` fails if the split,
the MCFlow files or the fitted model's recorded split change, or if a held-out-only line enters
`mcflow-train`. E2 must never be reported as held-out validation.

### 7.6 Limitations

- The overlap index sees only the generation corpus. Copying from songs outside it is not measured.
- "Common" uses MCFlow line frequency and a spoken-English word list. Rap idiom that is common in rap but
  rare in MCFlow may be classed as distinctive.
- The LLM cohort is one model, one date, one attempt per prompt, with an unknown sampling temperature.
  Raters may recognize its style, so it is a reference point, not a blind-matched baseline.
- Rater pool, rater instructions and ethics review are not set up. No votes exist yet, for round 1 or round 2.

### 7.7 Acceptance criteria (Workstream A)

1. Round 1 has >= 3 raters, each with flipped-repeat consistency >= 70% on `overall`; a rater below that is reported and analysed separately, not silently dropped.
2. A claim that system X is better on a dimension needs its prompt-cluster 95% interval to exclude 50%.
3. Any claim of originality reports `distinctive_ngram_copy_rate` and substantial spans next to the
   human `originality` result, with the LLM cohort and template as controls.
4. Held-out phonology claims use only `mcflow-train` and the 9-artist test split.

### 7.8 Open questions

- What rater pool (musicians, rap listeners, general) is the target? It changes what "better" means.
- Is the 8-word / 5-word span rule right for lyrics? Calibrate it against human copy judgments on a sample.
- Should the next cohort add an open-weight model, so the reference does not rest on one vendor?

### 7.9 Workstreams B and C (separate specs)

- **Corpus acquisition**: `docs/CORPUS-ACQUISITION.md`. Rights-clear ordered text found: 9 Project
  Gutenberg song books, 1860 to 1922 (1,414 songs, 30,077 lines, US public domain). None is rap. Large
  rap and modern lyric sets have no license from the rights holder. UVA PDSA is CC0 but has no line breaks,
  so the loader refuses it. Nested ladders (`rap`, `mixed`, `nonrap`) separate size from composition; the
  full scaling runs are not run yet.
- **Referential grounding**: `docs/REFERENTIAL-SPEC.md`. Non-LLM baselines in `lyrics/referential.js`,
  benchmarked on their own (`bench/referential/`). The gold set has one annotator, so it is a claim. The R0
  measurement: subline covers 0.067 of test-brief themes and no named entities. Keyword extraction is not
  the bottleneck; the corpus is (Alief and Houston are not in MCFlow, and about 1% of pool phrases hold any
  brief theme). The composer stays frozen.
- **2026-12-11 decisions and results** (details: `docs/REFERENTIAL-SPEC.md` sections 12-13):
  - Comparisons are now represented with both operands (tenor, vehicle, ground, mapping) and scored on
    an independently written and double-annotated set of 180 items. Test split: pair accuracy 0.57,
    mapping 0.22, nonsense recall 0.15.
  - r1-r4 ran as isolated, switchable POOL-VIEW RETRIEVAL experiments on the frozen composer (not the
    semantic-scoring ablations of REFERENTIAL-SPEC 9, which remain unrun), plus two
    concept-first conditions, all on the same corpus, briefs, seeds and candidate budget. Theme
    retrieval raises gold theme coverage from 0.07 to 0.43 with structure and copying kept, but fails
    the preset exact-syllable limit narrowly. Isolated figurative retrieval does nothing for meaning.
  - Concept-first makes new comparisons about the brief and inserts names the corpus lacks; a blind
    judge rated 35% of its comparisons apt and about half its lines readable. It is promising for one
    more controlled step, not for replacing the composer. No knowledge graph was built.
  - Nested ladders (all 12 rungs run): size from 1.3k to 20k lines barely changes structure and does
    not raise meaning coverage (about 0.06 at every rung); composition (rap vs folk/popular/hymn at 5k
    lines) changes rhyme density and copy rates more than size does. `docs/CORPUS-ACQUISITION.md` 11.
  - Structural scores, gold coverage and the judge's ratings are not evidence of good songwriting.
    Human votes on rounds 1 and 2 do not exist yet.

---

## 6. Reproducible Commands

```bash
# 1. Run full unit & adversarial regression test suite
npm test

# 2. Re-fit Hirjee & Brown phoneme log-odds model from MCFlow
node lyrics/cli.js fit-phonemes data/mcflow/Humdrum lyrics/phoneme_model.json

# 3. Evaluate learned vs. heuristic phoneme models on 9 held-out MCFlow artists
node lyrics/cli.js eval-mcflow data/mcflow/Humdrum

# 4. Inspect 6-scale sub-line lyrical graph and abstract structural skeleton
node lyrics/cli.js graph path/to/verse.txt --genre hip-hop
node lyrics/cli.js skeleton path/to/verse.txt --genre hip-hop

# 5. Transfer sub-line lyrical structure with strict 0% content-word overlap
node lyrics/cli.js transfer path/to/source_verse.txt --prompt "coastal storm"

# 6. Run controlled granularity benchmark (line-random vs. deepbeat vs. subline)
node bench/run.js --limit 30 --k 24

# 7. Workstream A: re-score overlap classes, build and tally a blind round
node bench/overlap-audit.js bench/runs/E2-mcflow-all --reference bench/reference/llm-cohort.jsonl
node bench/blind.js bench/runs/E2-mcflow-all --systems deepbeat,subline,template,ref:llm-cohort \
  --reference bench/reference/llm-cohort.jsonl --n 60 --out bench/runs/blind-round1
node bench/tally.js bench/runs/blind-round1/blind-key.json votes-*.json   # add --unblind after the analysis is fixed

# 8. App generation corpus (default builtin)
LYRICS_CORPUS=mcflow-train npm start
```
