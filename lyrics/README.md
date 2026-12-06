# hum lyrics engine

A path to a lyrics model of our own, built analysis-first:

1. **Analyzer** (`analyze.js`): turns any lyric into structured, machine-readable form across six layers, with no language model. Fast (about 5 ms a song), deterministic, testable.
2. **Systems** (`systems.js`): four ways of writing lyrics with an LLM, from a plain prompt up to plan → draft → evaluate → revise. The analyzer is both their judge and their source of feedback.
3. **Benchmark** (`../bench`): 100 prompts across 10 genres, scored symbolically, by a critic and by blind human preference, with cost and latency.
4. **Training data** (`cli.js export-sft`, `export-prefs`): the analyzer annotates a licensed corpus into control-coded SFT examples, and benchmark results and human votes become preference pairs. This is the route to a specialized model.

```
node lyrics/cli.js analyze song.txt --genre country --scheme ABAB
node lyrics/cli.js rhymes decision
node lyrics/cli.js write v3 "selling the family farm" --genre country
node bench/run.js --mock --limit 10        # whole pipeline offline, no key needed
```

## Prior work this builds on

| Idea | From | Where it lives here |
|---|---|---|
| Rhymes grouped into phonetic families across lines | Hamilton analysis (WSJ, 2016) | `rhyme_families`; song-page highlighting |
| Rhyme is graded, not binary; phoneme-level similarity scores | Hirjee & Brown, *Rhyme Analyzer* (Waterloo) | `rhyme.js`: `vowelSim`, `consonantSim`, `clusterSim`, `wordRhyme` |
| Rhyme density = mean longest vowel match per word | DopeLearning / Raplyzer (Malmi et al.) | `summary.rhyme_density` |
| Semantic and device annotation per line | The Pudding's Hamilton piece | `critic.js` → `semantics`, per-line `devices` |
| Control codes for form (lines, scheme, syllables) | PoeLM, DeepRapper | `cli.js export-sft` |

## The six layers

| Layer | Computed by | Output fields |
|---|---|---|
| 1. Phonetics | CMUdict + slang + morphology + letter-to-sound fallback (`phonetics.js`) | per-token syllables, stress; `guessed_pronunciations` |
| 2. Rhyme | `rhyme.js` + `analyze.js` | per-section `rhyme_scheme`, `rhyme_families`, internal and `multisyllabic` rhymes, `rhyme_density`, end-rhyme kind (perfect/near/slant) |
| 3. Prosody | `analyze.js` | syllables, stress string per word (`/` stressed, `x` unstressed), beats per line, balance between rhyming lines |
| 4. Devices | symbolic: simile, alliteration, anaphora, repetition, epistrophe, internal/multisyllabic rhyme; critic: metaphor, wordplay, personification… | per-line `devices` |
| 5. Semantics | critic (LLM) | `semantics.theme`, `perspective`, `mood`, `emotional_arc`, editor scores |
| 6. Composition | `analyze.js` | sections and kinds, hooks (repeated lines), chorus presence, title in chorus, duplicate verses, clichés, filler repetition |

Output follows the schema sketched in the research brief:

```jsonc
{
  "genre": "hip-hop",
  "sections": [{
    "name": "Verse", "kind": "verse", "rhyme_scheme": "AA",
    "lines": [{
      "index": 0,
      "text": "Built a vision in the dark, made the spark my decision",
      "syllables": 14, "stress": "/ x /x x x / / x / x x/x", "beats": 6,   // per word, / = stressed
      "end_word": "decision", "end_rhyme": "A", "rhymed": true,
      "rhyme_families": ["A", "B"],
      "devices": ["internal_rhyme", "multisyllabic_rhyme"],
      "tokens": [{ "text": "vision", "start": 8, "end": 14, "syllables": 2, "family": "A" }, …]
    }, …]
  }],
  "rhyme_families": {
    "A": { "words": ["vision", "decision", "revision"], "sound": "IH ZH · AH N", "occurrences": [...] },
    "B": { "words": ["dark", "spark", "scar"], … },
    "C": { "words": ["pressure", "treasure"], … }
  },
  "multisyllabic": [{ "length": 3, "a": { "line": 0, "text": "a vision" }, "b": { "line": 0, "text": "decision" } }, …],
  "composition": { "sections": [...], "has_chorus": false, "hooks": [], "title_in_chorus": null, "duplicate_verses": false },
  "summary": { "end_rhyme_rate": 1, "rhyme_density": 0.905, "internal_rhymes_per_line": 1, "cliche_count": 0, … },
  "pattern": null,          // or accuracy against a requested scheme / syllable count
  "semantics": { … },       // when the critic has run
  "score": { "total": 89.7, "subscores": { "endRhyme": 1, "density": 1, "meter": 0.95, "originality": 1, "structure": 0.45, … } }
}
```

### Scoring, and why it uses bands

`profiles.js` has a profile per genre (hip-hop, R&B, pop, country, rock, soul, gospel, folk, electronic, punk) with target **ranges** for syllables per line, rhyme density, internal and multisyllabic rhyme. Inside the band scores 1; outside decays, and overshooting decays more gently than falling short. Packing a pop song with rap-level internal rhyme does not raise its score: past the band it goes down. Rhyme density is a style marker, not a quality metric.

The score combines end rhyme, density, internal and multisyllabic rhyme, meter (lines in the syllable band, balance between rhyming lines), originality (clichés, filler repetition) and structure (a chorus that repeats, title in the hook, no duplicate verses). When a prompt asks for a scheme or syllable count, pattern accuracy takes 30% of the score. Scheme accuracy is pairwise over line endings: rhymes the request wanted count as hits, missed ones as misses, and unwanted rhymes as half-misses.

**The bands and rhyme weights are hand-set starting points.** Once you have a licensed corpus:

```
node lyrics/cli.js annotate corpus.jsonl annotations.jsonl
node lyrics/cli.js profile annotations.jsonl       # prints p25–p75 bands per genre
```

Paste those into `PROFILES`. `RHYME_WEIGHTS`, `THRESHOLDS` and the vowel/consonant tables in `rhyme.js` are the knobs to fit next. Hirjee & Brown learned theirs as log-odds from aligned rap verses, and the same can be done here with annotated pairs.

## The systems

| | What it does | Calls per song |
|---|---|---|
| **v0** baseline | One plain request with the brief and any required form. No craft guidance. | 1 |
| **v1** prompted | A genre-specific craft prompt (show don't tell, one central image, hook contains the title, natural rhymes over forced ones, singable vowels on held notes, a syllable range, clichés to avoid, how much rhyme the genre wants) with an explicit structure. | 1 |
| **v2** reranked | v1 × K candidates (default 4) in parallel, each told to take a different approach (direct, an unusual narrator, one central image, a story with a turn, chantable hook, sound-forward), reranked by the analyzer. Opus 5.5 has no temperature, so diversity comes from the brief. | K |
| **v3** planned | A composition planner (theme, perspective, central image, hook line, a story arc, per-section line count, scheme and syllables, phrases to avoid), then K drafts from the plan, analyzer + critic on each, pick the best by both combined. Then up to 2 revision rounds: find weak lines symbolically (missed rhymes, with rhyme options for the partner word; syllables out of range; clichés) plus the critic's weakest lines, and ask for rewrites of just those lines. Each rewrite is kept only if the analyzer score doesn't drop. If the critic then scores the whole song lower, the round is reverted. | ~1 + 2K + 2·rounds |

The hum app uses `v2` by default (`LYRICS_SYSTEM=v2`, `LYRICS_CANDIDATES=3`). Set `LYRICS_SYSTEM=v3` for the full pipeline or `off` for the original one-shot writer.

All systems call `claude-opus-5-5` with structured outputs (zod), server-side refusal fallbacks (`fallbacks: "default"`) and per-call token, cost and latency metering (`llm.js`).

## Benchmark

```
node bench/run.js --systems v0,v1,v2,v3 --limit 20       # stratified across genres
node bench/run.js                                        # all 100 prompts
node bench/run.js --reference suno-remi.jsonl            # score another product's outputs too
node bench/blind.js bench/runs/<run> --n 60              # blind pairwise page for raters
node bench/tally.js bench/runs/<run>/blind-key.json votes-*.json
```

- `bench/prompts.json`: 100 prompts, 10 per genre. 30 of them request explicit form (a scheme, a syllable count, or both, per section).
- **Reference**: Suno's lyricist (ReMi) has no public API, so a reference is a JSONL file of `{ "id", "title", "lyrics" }` that you collect by hand for the same prompt ids. It is scored exactly like the systems.
- Results go to `results.jsonl` (resumable) plus `summary.md` and `summary.json`. Per system: symbolic score, critic score, pattern accuracy on targeted prompts (scheme and syllables separately), end-rhyme rate, density, clichés per song, the critic's singability, originality, coherence and genre fit, cost per song, calls, and p50 latency. Plus symbolic score per genre.
- **Blind human preference is the headline metric.** The critic scores every system with the same prompt, but v3 also optimizes against that critic, so its critic number is optimistic. `blind.html` shows a brief and two lyrics with random sides and no system names, and raters can flag "hard to sing as written". `tally.js` reports head-to-head win rates with 95% Wilson intervals and says "no clear difference" when the interval spans 50%.

A dry run with `--mock` exercises everything offline. Its numbers mean nothing.

## Toward a model of our own

The analysis engine is what makes the rest possible:

1. **Annotate** a licensed lyric corpus: `cli.js annotate corpus.jsonl ann.jsonl --deep`. The `--deep` flag adds critic semantics.
2. **Calibrate**: `cli.js profile ann.jsonl` gives real genre bands. Re-fit rhyme weights against human-judged rhyme pairs.
3. **SFT**: `cli.js export-sft ann.jsonl sft.jsonl` writes chat-format examples whose prompt is control codes describing the form:
   ```
   <genre=country> <title=Porch Light> <theme=waiting for someone to come home> <section=Verse 1|lines=8|scheme=ABCB|syl=9> <section=Chorus|lines=4|scheme=AABB|syl=7> … <density=low>
   Write the song.
   ```
   A model trained on these learns to follow form on request, and at inference the planner (or the user) writes the codes.
4. **Preferences**: `cli.js export-prefs results.jsonl prefs.jsonl` makes chosen/rejected pairs from benchmark scores (with a minimum margin). With `--key blind-key.json --votes a.json,b.json` it uses human votes instead. Use them for DPO or another preference method.
5. **Evaluate** the trained model as another system (`ref:` outputs or a new runner) on the same benchmark, against v3 and the reference.

Only train on lyrics you have the rights to use. The benchmark, the analyzer and the systems need no corpus.

## Files

```
phonetics.js   pronunciation (CMUdict, slang, morphology, letter-to-sound), syllables, stress, word frequency
rhyme.js       graded rhyme scores, rhyme tails, rhyme suggestions
analyze.js     the six-layer analyzer, pattern accuracy, line replacement
profiles.js    genre profiles, bands, the 0–100 score
cliches.js     stock phrases
critic.js      LLM critic (semantics, devices, editor scores, weakest lines)
systems.js     v0–v3, planner, weak-line detection, revision acceptance
llm.js         Claude wrapper: structured output, fallbacks, cost metering, concurrency pool
mock.js        offline stand-in client for tests and --mock runs
cli.js         analyze, rhymes, write, annotate, profile, export-sft, export-prefs
```

### Known limits

- CMUdict covers standard US English. Slang and dialect fall back to a small table, morphology and letter-to-sound rules. Words that needed the guess are listed in `guessed_pronunciations`.
- Section detection relies on `[Markers]` or "Verse 1:"-style labels. Unmarked lyrics are treated as one verse.
- Symbolic devices are pattern-based (a simile is "like a…" or "as … as"). Metaphor and wordplay come only from the critic.
- Suggestions can include proper names (CMUdict has many).
