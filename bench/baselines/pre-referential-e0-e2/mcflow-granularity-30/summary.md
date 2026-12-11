# Computational Linguistics Lyric Granularity Benchmark (`4788958320486462`)

Analyzer v0.2.0 · Phoneme model v1.0.0 · Pool: `mcflow-train:c248fab91b7c` (5193 lines, 14200 sub-line phrases). Zero external LLM calls.

| Metric | line-random | deepbeat | subline |
|---|---|---|---|
| songs (failures) | 30 | 30 | 30 |
| structural conformance (0–100) | 57.36 | 86.36 | 90.41 |
| requested pattern accuracy | 0.171 | 0.802 | 0.855 |
|   rhyme scheme accuracy | 0.025 | 0.84 | 0.771 |
|   syllable accuracy (±1) | 0.318 | 0.75 | 0.901 |
|   syllable accuracy (exact) | 0.148 | 0.447 | 0.804 |
| end-rhyme rate | 0.113 | 0.798 | 0.697 |
| Raplyzer vowel density (l≥2) | 0.419 | 0.62 | 0.391 |
| graded graph rhyme density | 0.325 | 0.514 | 0.475 |
| internal rhymes / line | 0.431 | 0.546 | 0.583 |
| multisyllabic rhymes / line | 0.225 | 0.525 | 0.317 |
| sub-line phrases / line | 1.65 | 1.73 | 2.02 |
| candidates evaluated / song | 742.4 | 742.4 | 740.8 |
| mean runtime (ms) | 58.3 | 116.5 | 214.5 |

## Paired Bootstrap 95% Confidence Intervals

- **subline_vs_deepbeat** on `structural_conformance` (n=30): Δ = **+4.05** [1.763, 6.437] (significant)
- **subline_vs_deepbeat** on `pattern_accuracy` (n=30): Δ = **+0.053** [-0.008, 0.118] (ns)
- **subline_vs_deepbeat** on `internal_rhymes_per_line` (n=30): Δ = **+0.037** [-0.067, 0.148] (ns)
- **subline_vs_deepbeat** on `end_rhyme_rate` (n=30): Δ = **-0.101** [-0.172, -0.031] (significant)
- **deepbeat_vs_random** on `structural_conformance` (n=30): Δ = **+28.997** [25.803, 31.823] (significant)
- **deepbeat_vs_random** on `end_rhyme_rate` (n=30): Δ = **+0.685** [0.601, 0.768] (significant)

## Sub-Line Structural Transfer (Lexical Imitation Firewall)

- **Held-out source verses transferred**: 12
- **Sub-line rhyme topology F1**: 0.514
- **Prosodic phrase within ±1 syllable**: 0.978 (MAE 0.135 syllables)
- **Stress-contour similarity**: 0.783
- **Max content-word overlap with source**: 0 (0.0 = strict zero lexical imitation)
