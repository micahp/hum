# Corpus comparison

- `builtin` — n/a songs, 48 lines, held-out-valid: no (d255e79630e4748d)
- `mcflow-train` — 95 songs, 5227 lines, held-out-valid: yes (705ae689b56eb089)
- `mcflow-all` — 124 songs, 6833 lines, held-out-valid: no (4a52ba9b9ee16972)

### structural_conformance

| system | builtin | mcflow-train | mcflow-all |
|---|---|---|---|
| line-random | 58.123 | 62.744 | 62.416 |
| deepbeat | 74.588 | 87.559 | 87.944 |
| subline | 76.903 | 90.561 | 90.887 |
| template | 83.276 | 83.276 | 83.276 |

### syllable_exact_accuracy

| system | builtin | mcflow-train | mcflow-all |
|---|---|---|---|
| line-random | 0.088 | 0.105 | 0.12 |
| deepbeat | 0.097 | 0.457 | 0.449 |
| subline | 0.098 | 0.804 | 0.805 |
| template | 0.178 | 0.178 | 0.178 |

### end_rhyme_rate

| system | builtin | mcflow-train | mcflow-all |
|---|---|---|---|
| line-random | 0.17 | 0.103 | 0.088 |
| deepbeat | 0.91 | 0.784 | 0.79 |
| subline | 0.743 | 0.681 | 0.692 |
| template | 0.75 | 0.75 | 0.75 |

### internal_rhymes_per_line

| system | builtin | mcflow-train | mcflow-all |
|---|---|---|---|
| line-random | 0.744 | 0.466 | 0.478 |
| deepbeat | 1.038 | 0.562 | 0.584 |
| subline | 0.708 | 0.612 | 0.609 |
| template | 0.191 | 0.191 | 0.191 |

### keyword_coverage

| system | builtin | mcflow-train | mcflow-all |
|---|---|---|---|
| line-random | 0.063 | 0.046 | 0.046 |
| deepbeat | 0.195 | 0.314 | 0.318 |
| subline | 0.13 | 0.097 | 0.114 |
| template | 0.335 | 0.335 | 0.335 |

### ngram_copy_rate

| system | builtin | mcflow-train | mcflow-all |
|---|---|---|---|
| line-random | 1 | 1 | 1 |
| deepbeat | 1 | 1 | 1 |
| subline | 0.573 | 0.432 | 0.427 |
| template | 0 | 0 | 0 |

### verbatim_line_rate

| system | builtin | mcflow-train | mcflow-all |
|---|---|---|---|
| line-random | 1 | 1 | 1 |
| deepbeat | 1 | 1 | 1 |
| subline | 0.004 | 0 | 0 |
| template | 0 | 0 | 0 |

### ms

| system | builtin | mcflow-train | mcflow-all |
|---|---|---|---|
| line-random | 158.664 | 51.628 | 34.982 |
| deepbeat | 188.338 | 122.934 | 80.286 |
| subline | 187.476 | 176.708 | 141.636 |
| template | 33.356 | 33.092 | 20.294 |

## Corpus effect vs `builtin` (paired over prompts, 95% bootstrap CI)

- **line-random** `structural_conformance` mcflow-train: Δ +4.621 [2.176, 7.291] n=50 (significant)
- **line-random** `structural_conformance` mcflow-all: Δ +4.292 [1.888, 7.101] n=50 (significant)
- **line-random** `syllable_exact_accuracy` mcflow-train: Δ +0.017 [-0.1, 0.101] n=20 (ns)
- **line-random** `syllable_exact_accuracy` mcflow-all: Δ +0.033 [-0.078, 0.112] n=20 (ns)
- **line-random** `end_rhyme_rate` mcflow-train: Δ -0.067 [-0.088, -0.047] n=50 (significant)
- **line-random** `end_rhyme_rate` mcflow-all: Δ -0.082 [-0.095, -0.068] n=50 (significant)
- **line-random** `ngram_copy_rate` mcflow-train: Δ +0 [0, 0] n=50 (ns)
- **line-random** `ngram_copy_rate` mcflow-all: Δ +0 [0, 0] n=50 (ns)
- **line-random** `keyword_coverage` mcflow-train: Δ -0.017 [-0.029, -0.005] n=50 (significant)
- **line-random** `keyword_coverage` mcflow-all: Δ -0.018 [-0.033, -0.003] n=50 (significant)
- **deepbeat** `structural_conformance` mcflow-train: Δ +12.971 [9.933, 16.158] n=50 (significant)
- **deepbeat** `structural_conformance` mcflow-all: Δ +13.356 [10.353, 16.427] n=50 (significant)
- **deepbeat** `syllable_exact_accuracy` mcflow-train: Δ +0.36 [0.276, 0.43] n=20 (significant)
- **deepbeat** `syllable_exact_accuracy` mcflow-all: Δ +0.352 [0.263, 0.42] n=20 (significant)
- **deepbeat** `end_rhyme_rate` mcflow-train: Δ -0.126 [-0.146, -0.106] n=50 (significant)
- **deepbeat** `end_rhyme_rate` mcflow-all: Δ -0.12 [-0.135, -0.105] n=50 (significant)
- **deepbeat** `ngram_copy_rate` mcflow-train: Δ +0 [0, 0] n=50 (ns)
- **deepbeat** `ngram_copy_rate` mcflow-all: Δ +0 [0, 0] n=50 (ns)
- **deepbeat** `keyword_coverage` mcflow-train: Δ +0.119 [0.09, 0.15] n=50 (significant)
- **deepbeat** `keyword_coverage` mcflow-all: Δ +0.124 [0.094, 0.158] n=50 (significant)
- **subline** `structural_conformance` mcflow-train: Δ +13.658 [9.999, 17.319] n=50 (significant)
- **subline** `structural_conformance` mcflow-all: Δ +13.985 [10.476, 17.654] n=50 (significant)
- **subline** `syllable_exact_accuracy` mcflow-train: Δ +0.706 [0.545, 0.832] n=20 (significant)
- **subline** `syllable_exact_accuracy` mcflow-all: Δ +0.707 [0.556, 0.825] n=20 (significant)
- **subline** `end_rhyme_rate` mcflow-train: Δ -0.062 [-0.09, -0.038] n=50 (significant)
- **subline** `end_rhyme_rate` mcflow-all: Δ -0.051 [-0.071, -0.03] n=50 (significant)
- **subline** `ngram_copy_rate` mcflow-train: Δ -0.141 [-0.171, -0.113] n=50 (significant)
- **subline** `ngram_copy_rate` mcflow-all: Δ -0.146 [-0.176, -0.12] n=50 (significant)
- **subline** `keyword_coverage` mcflow-train: Δ -0.033 [-0.057, -0.008] n=50 (significant)
- **subline** `keyword_coverage` mcflow-all: Δ -0.016 [-0.039, 0.01] n=50 (ns)
