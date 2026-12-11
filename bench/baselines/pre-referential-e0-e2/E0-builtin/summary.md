# Lyric Composition Benchmark — corpus `builtin` (`d255e79630e4748d`)

Analyzer v0.2.0 · Phoneme model v1.0.0 · Corpus: n/a songs, 48 lines → pool 48 lines / 132 phrases · 50 prompts × 10 seed(s) · k=64 · held-out-valid corpus: **no**. Zero external LLM calls.

Runtime: pool build 190 ms · RSS after pool 320 MB · peak RSS 820 MB.

| Metric | line-random | deepbeat | subline | template |
|---|---|---|---|---|
| songs (failures) | 500 | 500 | 500 | 500 |
| structural conformance (0–100) | 58.12 | 74.59 | 76.9 | 83.28 |
| requested pattern accuracy (form prompts) | 0.071 | 0.542 | 0.45 | 0.424 |
|   rhyme scheme accuracy | 0.052 | 0.983 | 0.802 | 0.3 |
|   syllable accuracy (±1) | 0.088 | 0.097 | 0.098 | 0.557 |
|   syllable accuracy (exact) | 0.088 | 0.097 | 0.098 | 0.178 |
| end-rhyme rate | 0.17 | 0.91 | 0.743 | 0.75 |
| Raplyzer vowel density (l≥2) | 0.566 | 0.822 | 0.54 | 0.521 |
| graded graph rhyme density | 0.397 | 0.523 | 0.431 | 0.46 |
| internal rhymes / line | 0.744 | 1.038 | 0.708 | 0.191 |
| multisyllabic rhymes / line | 1.306 | 2.209 | 1.077 | 0.529 |
| sub-line phrases / line | 2 | 2 | 2.051 | 1.69 |
| prompt keyword coverage (lexical, not semantic) | 0.063 | 0.195 | 0.13 | 0.335 |
| verbatim source lines | 1 | 1 | 0.004 | 0 |
| copied 4-gram windows | 1 | 1 | 0.573 | 0 |
| near-copy lines (≥80% words in copied 4-grams) | 1 | 1 | 0.992 | 0 |
| longest copied run (words) | 11.674 | 11.16 | 11.418 | 0 |
| candidates evaluated / song | 500.8 | 500.8 | 740.6 | 0 |
| mean runtime (ms) | 158.7 | 188.3 | 187.5 | 33.4 |

## By prompt set

**form** — line-random: conformance 48.36, keywords 0.08, copied 4-grams 1 · deepbeat: conformance 68.59, keywords 0.26, copied 4-grams 1 · subline: conformance 70.17, keywords 0.168, copied 4-grams 0.573 · template: conformance 77.23, keywords 0.319, copied 4-grams 0

**meaning** — line-random: conformance 72.76, keywords 0.038, copied 4-grams 1 · deepbeat: conformance 83.59, keywords 0.097, copied 4-grams 1 · subline: conformance 87.01, keywords 0.074, copied 4-grams 0.574 · template: conformance 92.35, keywords 0.358, copied 4-grams 0


## Paired bootstrap 95% CIs (resampling prompts; seeds averaged within a prompt)

- **subline_vs_deepbeat** `structural_conformance` (n=50): Δ = **+2.315** [1.424, 3.221] (significant)
- **subline_vs_deepbeat** `pattern_accuracy` (n=30): Δ = **-0.092** [-0.125, -0.06] (significant)
- **subline_vs_deepbeat** `syllable_exact_accuracy` (n=20): Δ = **+0.001** [-0.005, 0.007] (ns)
- **subline_vs_deepbeat** `end_rhyme_rate` (n=50): Δ = **-0.167** [-0.186, -0.147] (significant)
- **subline_vs_deepbeat** `internal_rhymes_per_line` (n=50): Δ = **-0.33** [-0.426, -0.223] (significant)
- **subline_vs_deepbeat** `ngram_copy_rate` (n=50): Δ = **-0.427** [-0.429, -0.425] (significant)
- **subline_vs_deepbeat** `keyword_coverage` (n=50): Δ = **-0.065** [-0.082, -0.049] (significant)
- **deepbeat_vs_line-random** `structural_conformance` (n=50): Δ = **+16.465** [13.494, 19.215] (significant)
- **deepbeat_vs_line-random** `pattern_accuracy` (n=30): Δ = **+0.471** [0.327, 0.617] (significant)
- **deepbeat_vs_line-random** `syllable_exact_accuracy` (n=20): Δ = **+0.009** [0, 0.026] (ns)
- **deepbeat_vs_line-random** `end_rhyme_rate` (n=50): Δ = **+0.74** [0.69, 0.786] (significant)
- **deepbeat_vs_line-random** `internal_rhymes_per_line` (n=50): Δ = **+0.294** [0.198, 0.397] (significant)
- **deepbeat_vs_line-random** `ngram_copy_rate` (n=50): Δ = **+0** [0, 0] (ns)
- **deepbeat_vs_line-random** `keyword_coverage` (n=50): Δ = **+0.132** [0.106, 0.158] (significant)
- **subline_vs_line-random** `structural_conformance` (n=50): Δ = **+18.779** [16.401, 21.077] (significant)
- **subline_vs_line-random** `pattern_accuracy` (n=30): Δ = **+0.379** [0.266, 0.489] (significant)
- **subline_vs_line-random** `syllable_exact_accuracy` (n=20): Δ = **+0.01** [0, 0.025] (ns)
- **subline_vs_line-random** `end_rhyme_rate` (n=50): Δ = **+0.573** [0.528, 0.612] (significant)
- **subline_vs_line-random** `internal_rhymes_per_line` (n=50): Δ = **-0.036** [-0.106, 0.038] (ns)
- **subline_vs_line-random** `ngram_copy_rate` (n=50): Δ = **-0.427** [-0.429, -0.425] (significant)
- **subline_vs_line-random** `keyword_coverage` (n=50): Δ = **+0.067** [0.05, 0.083] (significant)

## Sub-line structural transfer (lexical imitation firewall)

- Source verses transferred: 12 (held out from the generation corpus: yes)
- Rhyme topology F1: 0.811
- Prosodic phrase within ±1 syllable: 0.698 (MAE 1.141)
- Stress-contour similarity: 0.624
- Max content-word overlap with source: 0
