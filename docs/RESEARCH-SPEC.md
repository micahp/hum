# Sub-Line Computational Lyricism: Research Specification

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
```
