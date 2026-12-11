# Lyric Composition Benchmark — corpus `mcflow-all` (`4a52ba9b9ee16972`)

Analyzer v0.2.0 · Phoneme model v1.0.0 · Corpus: 124 songs, 6833 lines → pool 6791 lines / 18513 phrases · 50 prompts × 10 seed(s) · k=64 · held-out-valid corpus: **no**. Zero external LLM calls.

Runtime: pool build 12854 ms · RSS after pool 403 MB · peak RSS 615 MB.

| Metric | line-random | deepbeat | subline | template |
|---|---|---|---|---|
| songs (failures) | 500 | 500 | 500 | 500 |
| structural conformance (0–100) | 62.42 | 87.94 | 90.89 | 83.28 |
| requested pattern accuracy (form prompts) | 0.156 | 0.779 | 0.816 | 0.424 |
|   rhyme scheme accuracy | 0.031 | 0.834 | 0.714 | 0.3 |
|   syllable accuracy (±1) | 0.282 | 0.724 | 0.906 | 0.557 |
|   syllable accuracy (exact) | 0.12 | 0.449 | 0.805 | 0.178 |
| end-rhyme rate | 0.088 | 0.79 | 0.692 | 0.75 |
| Raplyzer vowel density (l≥2) | 0.423 | 0.675 | 0.413 | 0.521 |
| graded graph rhyme density | 0.319 | 0.504 | 0.43 | 0.46 |
| internal rhymes / line | 0.478 | 0.584 | 0.609 | 0.191 |
| multisyllabic rhymes / line | 0.263 | 0.566 | 0.32 | 0.529 |
| sub-line phrases / line | 1.63 | 1.826 | 2.011 | 1.69 |
| prompt keyword coverage (lexical, not semantic) | 0.046 | 0.318 | 0.114 | 0.335 |
| verbatim source lines | 1 | 1 | 0 | 0 |
| copied 4-gram windows | 1 | 1 | 0.427 | 0 |
| near-copy lines (≥80% words in copied 4-grams) | 1 | 1 | 0.486 | 0 |
| longest copied run (words) | 12.316 | 10.456 | 9.7 | 0 |
| candidates evaluated / song | 752.6 | 752.6 | 750.8 | 0 |
| mean runtime (ms) | 35 | 80.3 | 141.6 | 20.3 |

## By prompt set

**form** — line-random: conformance 55.65, keywords 0.05, copied 4-grams 1 · deepbeat: conformance 85.43, keywords 0.354, copied 4-grams 1 · subline: conformance 89.19, keywords 0.116, copied 4-grams 0.379 · template: conformance 77.23, keywords 0.319, copied 4-grams 0

**meaning** — line-random: conformance 72.56, keywords 0.038, copied 4-grams 1 · deepbeat: conformance 91.72, keywords 0.266, copied 4-grams 1 · subline: conformance 93.43, keywords 0.11, copied 4-grams 0.499 · template: conformance 92.35, keywords 0.358, copied 4-grams 0


## Paired bootstrap 95% CIs (resampling prompts; seeds averaged within a prompt)

- **subline_vs_deepbeat** `structural_conformance` (n=50): Δ = **+2.944** [1.78, 4.278] (significant)
- **subline_vs_deepbeat** `pattern_accuracy` (n=30): Δ = **+0.037** [-0.016, 0.097] (ns)
- **subline_vs_deepbeat** `syllable_exact_accuracy` (n=20): Δ = **+0.356** [0.257, 0.45] (significant)
- **subline_vs_deepbeat** `end_rhyme_rate` (n=50): Δ = **-0.098** [-0.115, -0.082] (significant)
- **subline_vs_deepbeat** `internal_rhymes_per_line` (n=50): Δ = **+0.025** [-0.015, 0.063] (ns)
- **subline_vs_deepbeat** `ngram_copy_rate` (n=50): Δ = **-0.573** [-0.603, -0.543] (significant)
- **subline_vs_deepbeat** `keyword_coverage` (n=50): Δ = **-0.204** [-0.224, -0.185] (significant)
- **deepbeat_vs_line-random** `structural_conformance` (n=50): Δ = **+25.528** [23.346, 27.61] (significant)
- **deepbeat_vs_line-random** `pattern_accuracy` (n=30): Δ = **+0.623** [0.564, 0.676] (significant)
- **deepbeat_vs_line-random** `syllable_exact_accuracy` (n=20): Δ = **+0.329** [0.291, 0.372] (significant)
- **deepbeat_vs_line-random** `end_rhyme_rate` (n=50): Δ = **+0.702** [0.654, 0.745] (significant)
- **deepbeat_vs_line-random** `internal_rhymes_per_line` (n=50): Δ = **+0.106** [0.061, 0.157] (significant)
- **deepbeat_vs_line-random** `ngram_copy_rate` (n=50): Δ = **+0** [0, 0] (ns)
- **deepbeat_vs_line-random** `keyword_coverage` (n=50): Δ = **+0.273** [0.252, 0.295] (significant)
- **subline_vs_line-random** `structural_conformance` (n=50): Δ = **+28.472** [26.458, 30.337] (significant)
- **subline_vs_line-random** `pattern_accuracy` (n=30): Δ = **+0.659** [0.625, 0.691] (significant)
- **subline_vs_line-random** `syllable_exact_accuracy` (n=20): Δ = **+0.684** [0.604, 0.755] (significant)
- **subline_vs_line-random** `end_rhyme_rate` (n=50): Δ = **+0.604** [0.563, 0.642] (significant)
- **subline_vs_line-random** `internal_rhymes_per_line` (n=50): Δ = **+0.131** [0.08, 0.187] (significant)
- **subline_vs_line-random** `ngram_copy_rate` (n=50): Δ = **-0.573** [-0.603, -0.543] (significant)
- **subline_vs_line-random** `keyword_coverage` (n=50): Δ = **+0.069** [0.055, 0.084] (significant)

## Sub-line structural transfer (lexical imitation firewall)

- Source verses transferred: 12 (held out from the generation corpus: **no**)
- Rhyme topology F1: 0.569
- Prosodic phrase within ±1 syllable: 0.954 (MAE 0.282)
- Stress-contour similarity: 0.772
- Max content-word overlap with source: 0
