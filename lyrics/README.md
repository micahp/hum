# hum computational lyrics engine

A zero-LLM computational linguistics and computational phonology engine for multi-scale lyric representation, empirical rhyme & prosody analysis, sub-line composition, and structural transfer (see [`../docs/RESEARCH-SPEC.md`](../docs/RESEARCH-SPEC.md)).

1. **Phonetics & Morphology (`phonetics.js`)**: CMUdict ARPAbet lookup (134k words) + rap slang lexicon + inflectional morphology + grapheme-to-phoneme fallback + maximal-onset syllabification (`onset`, `vowel`, `stress`, `coda`, `tail`) + SUBTLEX-US spoken word frequencies.
2. **Empirical Hirjee-Brown Rhyme Model (`rhyme.js`, `fit_phonemes.js`, `phoneme_model.json`)**: Symmetric phoneme $\log_2$-odds substitution matrices and 3-pass EM-aligned coda gap penalties fitted on 95 **MCFlow** Billboard rap transcriptions (36 training artists; 9 artists / 29 songs strictly held out), side-by-side with an articulatory heuristic baseline for controlled ablation.
3. **MCFlow Humdrum Ingestion (`mcflow.js`)**: Lossless 8-spine parser (`**recip`, `**stress`, `**tone`, `**break`, `**rhyme`, `**ipa`, `**lyrics`, `**hype`) with rational `**recipx` duration conservation checks (`392/392` verses beat-conserved) and 41-symbol IPA-to-ARPAbet phonological projection across `66,407` vocal syllables.
4. **6-Scale Sub-Line Lyrical Graph (`graph.js`, `analyze.js`)**: Explicit node & typed-edge graph connecting **phonemes → syllables → words → sub-line prosodic phrases → lines → sections**, capturing internal caesura rhymes, cross-word mosaic compound rhymes, metrical parallelism, and exact Malmi et al. (2016) Raplyzer density (`l = 1 → 0`).
5. **Sub-Line Composition & Structural Transfer (`compose.js`, `../bench/run.js`)**: Compares compute-matched random selection (`line-random`), line-level retrieval (`deepbeat`), and sub-line prosodic-phrase graph composition (`subline`), plus `structural-transfer` (transferring a source verse's sub-line graph skeleton into a new verse with a strict `0%` content-word overlap firewall).

```bash
node lyrics/cli.js analyze song.txt --genre hip-hop --scheme AABB
node lyrics/cli.js graph song.txt --genre hip-hop
node lyrics/cli.js skeleton song.txt --genre hip-hop
node lyrics/cli.js rhymes decision
node lyrics/cli.js compose subline "growing up in Houston" --genre hip-hop --scheme AABB --syllables 12
node lyrics/cli.js transfer source_verse.txt --prompt "highway storm"
node lyrics/cli.js eval-mcflow data/mcflow/Humdrum
node bench/run.js --limit 30 --k 24
```

## Files

```text
phonetics.js       ARPAbet pronunciation, slang, morphology, G2P, maximal-onset syllabification, SUBTLEX rank
rhyme.js           learned Hirjee-Brown log-odds & normalized similarity + heuristic baseline + rhyme index
phoneme_model.json fitted log2-odds vowel/consonant matrices, coda gap costs & MCFlow dialect divergence stats
fit_phonemes.js    artist-disjoint MCFlow training, 3-pass EM coda alignment & held-out ROC-AUC/PR-AUC evaluation
mcflow.js          lossless 8-spine Humdrum .rap parser, rational beat clock & 2D human rhyme pair extractor
graph.js           6-scale sub-line lyrical graph builder & lexically stripped structural skeleton extractor
analyze.js         six-layer analyzer, Malmi Raplyzer density reproduction, strict requested-form accuracy
profiles.js        MCFlow-calibrated hip-hop structural conformance bands & multi-genre form priors
cliches.js         stock-phrase lexicon
compose.js         line-random, deepbeat (line-level), subline (phrase-graph), and 0%-overlap structural-transfer
cli.js             CLI for analyze, graph, skeleton, rhymes, compose, transfer, eval-mcflow, fit-phonemes
```
