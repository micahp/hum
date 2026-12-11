# Lyric Composition Benchmark — corpus `mcflow-train` (`705ae689b56eb089`)

Analyzer v0.2.0 · Phoneme model v1.0.0 · Corpus: 95 songs, 5227 lines → pool 5193 lines / 14200 phrases · 50 prompts × 10 seed(s) · k=64 · held-out-valid corpus: **yes**. Zero external LLM calls.

Runtime: pool build 7074 ms · RSS after pool 400 MB · peak RSS 598 MB.

| Metric | line-random | deepbeat | subline | template |
|---|---|---|---|---|
| songs (failures) | 500 | 500 | 500 | 500 |
| structural conformance (0–100) | 62.74 | 87.56 | 90.56 | 83.28 |
| requested pattern accuracy (form prompts) | 0.15 | 0.77 | 0.803 | 0.424 |
|   rhyme scheme accuracy | 0.036 | 0.812 | 0.696 | 0.3 |
|   syllable accuracy (±1) | 0.268 | 0.722 | 0.897 | 0.557 |
|   syllable accuracy (exact) | 0.105 | 0.457 | 0.804 | 0.178 |
| end-rhyme rate | 0.103 | 0.784 | 0.681 | 0.75 |
| Raplyzer vowel density (l≥2) | 0.425 | 0.698 | 0.409 | 0.521 |
| graded graph rhyme density | 0.327 | 0.502 | 0.431 | 0.46 |
| internal rhymes / line | 0.466 | 0.562 | 0.612 | 0.191 |
| multisyllabic rhymes / line | 0.266 | 0.554 | 0.331 | 0.529 |
| sub-line phrases / line | 1.64 | 1.832 | 2.011 | 1.69 |
| prompt keyword coverage (lexical, not semantic) | 0.046 | 0.314 | 0.097 | 0.335 |
| verbatim source lines | 1 | 1 | 0 | 0 |
| copied 4-gram windows | 1 | 1 | 0.432 | 0 |
| near-copy lines (≥80% words in copied 4-grams) | 1 | 1 | 0.499 | 0 |
| longest copied run (words) | 12.538 | 10.516 | 9.818 | 0 |
| candidates evaluated / song | 752.6 | 752.6 | 750.7 | 0 |
| mean runtime (ms) | 51.6 | 122.9 | 176.7 | 33.1 |

## By prompt set

**form** — line-random: conformance 55.88, keywords 0.055, copied 4-grams 1 · deepbeat: conformance 85.06, keywords 0.348, copied 4-grams 1 · subline: conformance 88.76, keywords 0.099, copied 4-grams 0.384 · template: conformance 77.23, keywords 0.319, copied 4-grams 0

**meaning** — line-random: conformance 73.05, keywords 0.032, copied 4-grams 1 · deepbeat: conformance 91.3, keywords 0.263, copied 4-grams 1 · subline: conformance 93.26, keywords 0.093, copied 4-grams 0.504 · template: conformance 92.35, keywords 0.358, copied 4-grams 0


## Paired bootstrap 95% CIs (resampling prompts; seeds averaged within a prompt)

- **subline_vs_deepbeat** `structural_conformance` (n=50): Δ = **+3.002** [1.785, 4.258] (significant)
- **subline_vs_deepbeat** `pattern_accuracy` (n=30): Δ = **+0.033** [-0.021, 0.093] (ns)
- **subline_vs_deepbeat** `syllable_exact_accuracy` (n=20): Δ = **+0.346** [0.25, 0.438] (significant)
- **subline_vs_deepbeat** `end_rhyme_rate` (n=50): Δ = **-0.103** [-0.124, -0.079] (significant)
- **subline_vs_deepbeat** `internal_rhymes_per_line` (n=50): Δ = **+0.049** [0.017, 0.08] (significant)
- **subline_vs_deepbeat** `ngram_copy_rate` (n=50): Δ = **-0.568** [-0.598, -0.537] (significant)
- **subline_vs_deepbeat** `keyword_coverage` (n=50): Δ = **-0.218** [-0.235, -0.201] (significant)
- **deepbeat_vs_line-random** `structural_conformance` (n=50): Δ = **+24.815** [22.594, 26.992] (significant)
- **deepbeat_vs_line-random** `pattern_accuracy` (n=30): Δ = **+0.62** [0.561, 0.679] (significant)
- **deepbeat_vs_line-random** `syllable_exact_accuracy` (n=20): Δ = **+0.353** [0.302, 0.411] (significant)
- **deepbeat_vs_line-random** `end_rhyme_rate` (n=50): Δ = **+0.681** [0.633, 0.722] (significant)
- **deepbeat_vs_line-random** `internal_rhymes_per_line` (n=50): Δ = **+0.096** [0.053, 0.139] (significant)
- **deepbeat_vs_line-random** `ngram_copy_rate` (n=50): Δ = **+0** [0, 0] (ns)
- **deepbeat_vs_line-random** `keyword_coverage` (n=50): Δ = **+0.269** [0.249, 0.29] (significant)
- **subline_vs_line-random** `structural_conformance` (n=50): Δ = **+27.816** [25.67, 29.825] (significant)
- **subline_vs_line-random** `pattern_accuracy` (n=30): Δ = **+0.653** [0.613, 0.689] (significant)
- **subline_vs_line-random** `syllable_exact_accuracy` (n=20): Δ = **+0.699** [0.6, 0.786] (significant)
- **subline_vs_line-random** `end_rhyme_rate` (n=50): Δ = **+0.578** [0.536, 0.616] (significant)
- **subline_vs_line-random** `internal_rhymes_per_line` (n=50): Δ = **+0.145** [0.092, 0.2] (significant)
- **subline_vs_line-random** `ngram_copy_rate` (n=50): Δ = **-0.568** [-0.598, -0.537] (significant)
- **subline_vs_line-random** `keyword_coverage` (n=50): Δ = **+0.051** [0.038, 0.064] (significant)

## Sub-line structural transfer (lexical imitation firewall)

- Source verses transferred: 12 (held out from the generation corpus: yes)
- Rhyme topology F1: 0.514
- Prosodic phrase within ±1 syllable: 0.978 (MAE 0.135)
- Stress-contour similarity: 0.783
- Max content-word overlap with source: 0
