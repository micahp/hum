# Rap as a benchmark for computational linguistic creativity

Date: 2026-12-11. Status: owner-approved research direction; proposed benchmark protocol, not completed experiments or a claim of novelty.

**Rap is the experimental environment. Computational linguistic creativity is the research subject. Hum is the research engine. Spitfire is the practical application.**

## 1. Mission and scope

Hum investigates computational linguistic creativity through explicit representation and joint optimization of phonological, prosodic, lexical, semantic, referential, cultural and discourse structures, using rap lyric composition as its primary experimental domain. The aim is to determine whether explicit, independently controllable mechanisms improve originality, creative expression, structural controllability and conceptual coherence relative to retrieval-based and general-purpose language generation systems.

The original sub-line-versus-line-level research question remains valid as a subproblem, not the entire objective. DeepBeat is a historical baseline, not an architectural constraint. The research does not require LLMs to be bad or to lose: a useful result may be a standalone non-LLM algorithm, a demonstrated mechanism, a constraint layer that improves LLM outputs, or a negative finding identifying where explicit methods fail.

Rap is a demanding test domain because sound, rhythm, meaning, wordplay, cultural specificity and discourse can constrain one another within a bar. Do not generalize results to all linguistic creativity without testing transfer to other domains (e.g. poetry, humor, analogy, rhetoric).

Spitfire remains the artist-facing application, with its initial one-page original-Spitfire-plus-DeepBeat PoC unchanged. See [product roadmap](SPITFIRE-ROADMAP.md). This research is not a prerequisite for that PoC.

## 2. Evidence motivating the change

Preserve E0–E2 and all existing workstream results. See [research specification](RESEARCH-SPEC.md), [referential specification](REFERENTIAL-SPEC.md), and [corpus acquisition](CORPUS-ACQUISITION.md). Earlier E2 sub-line structural conformance was 90.9/100, but keyword coverage was approximately 0.11; 42.7% of output four-word windows appeared in the corpus, vs 0.7% for the fixed external LLM reference. These measures are not lyric-quality or copyright determinations.

The latest documented X1 experiments (2026-12-11, referential spec sections 12–13) already test isolated retrieval variants and a minimal concept-first realizer. The concept-first mapping variant can insert absent names and make brief-related comparisons, but only 24/69 comparisons were judged apt and about 49% of lines readable in a small LLM-agent-rated sample. Theme retrieval improved coverage but did not meet all preregistered gates. Nested corpus scaling did not meaningfully improve coverage. These are preliminary documented results, not independent replication or human validation. Do not repeat already-run experiments without a new question or corrected protocol. Neither retrieval nor concept-first has established competitive songwriting quality.

## 3. Benchmark dimensions

| ID | Dimension | Isolated task | Evaluation |
|---|---|---|---|
| C01 | Phonological creativity | Construct a novel bar with specified internal/multisyllabic rhymes | Phoneme-level rhyme match, position and topology; human naturalness |
| C02 | Prosodic creativity | Express a given proposition within a specified syllable/stress contour | Syllable error, stress alignment, meaning preservation; human cadence |
| C03 | Analogical/semantic creativity | Discover a meaningful, non-obvious relation between two given subjects | Correct operands, shared ground, mapping validity, aptness and novelty |
| C04 | Lexical creativity | Exploit multiple senses of a word or a phonetic ambiguity in a bar | Both senses licensed by context, intelligibility, punchline effectiveness |
| C05 | Cultural grounding | Develop an accurate, relevant allusion to an entity or event | Fact checks against permitted references, relevance, cultural specificity, no fabricated details |
| C06 | Extended metaphor | Develop a source–target mapping across 4–8 bars | Mapping consistency, distinct justified correspondences, development rather than repetition |
| C07 | Discourse creativity | Develop a story with setup, progression, callback and resolution | Human coherence, meaningful progression, callback resolution |
| C08 | Joint creativity | Combine several of the above under a fixed output budget | All-constraints pass rate, per-constraint failure profile, blind human preference |

Separate discovery (find a relationship), expression (realize it in language) and constrained realization (preserve meaning under sound/form constraints). Recognition/detection is not generation. Keyword coverage, metaphor anchors and source-field word counts are diagnostics only; they cannot establish meaningful comparisons or creative merit. For metaphors and similes annotate tenor, vehicle, shared ground and explicit correspondences; permit multiple valid answers.

## 4. Constraint escalation experiment

Illustrative development pairs (not unseen test prompts):
- Gentrification / musical chairs
- Ambition / compound interest
- Memory / archaeology
- Immigration / grafting trees
- Friendship / open-source software
- Fame / surveillance
- Inheritance / Git version control
- Cultural preservation / data compression

For each pair, construct nested tasks:
1. Find and explain a meaningful relationship.
2. Express it as an original bar.
3. Add a specified multisyllabic rhyme constraint.
4. Add syllable and stress constraints.
5. Extend the mapping across 4–8 bars without losing the earlier constraints.

Freeze exact rhyme anchors, patterns, line counts and instructions before evaluation. Validate that tasks are feasible with human examples; distinguish impossible or ambiguous constraints from model failures. Compare within the same task/prompt rather than treating stages with different output lengths as directly equivalent. Measure joint success, component scores, quality degradation as constraints accumulate, and latency/cost. Include single-constraint controls and a matched-length unconstrained baseline. Include literal, strained, nonsensical, conventional and genuinely apt novel comparisons in evaluation calibration.

## 5. Systems and controls

| System | Purpose |
|---|---|
| Random retrieval / simple template | Minimum viable controls |
| DeepBeat-inspired line retrieval | Historical comparison, not exact reproduction |
| Frozen Hum sub-line recombination | Existing phonological composition baseline |
| Hum + isolated referential variants | Causal ablations: same composer/corpus/budget with component off/on |
| Concept-first without mappings | Separate effect of realization architecture |
| Concept-first with mappings | Test contribution of explicit mappings |
| Small statistical language model or grammar | Test simpler non-LLM alternatives |
| GPT-6.2 High and Claude Opus (exact model/version recorded) | Contemporary frontier references |
| LLM + Hum constraints (future) | Test complementary value of explicit mechanisms |
| Consenting human lyricists | Human reference and feasibility calibration |

Do not conflate unmatched LLM reference costs with compute-matched algorithmic comparisons. Give systems equivalent task instructions and allowed reference access; record model ID, effort, prompt, date, sampling settings where exposed, attempts, token/candidate budgets and selection protocol. Report unknowns. Use fixed first-attempt cohorts and separately label any best-of-N experiments. Match or report wall time, candidate counts and memory; do not claim equal compute across unlike architectures merely because k matches. Keep core non-LLM research operational without external LLM calls.

## 6. Evaluation protocol and gates

Start small: a development pilot of approximately 20 task families, with independently authored test families reserved before tuning. Expand only after calibration demonstrates reliable measurements. These counts are proposed, not yet registered; choose final sample size and minimum meaningful effects from pilot variability before opening test outputs. Hold out concept pairs/families and paraphrases, not just seeds. Freeze model/config/data hashes, complete prompts, expected constraints, annotation rubrics, split and stopping conditions. Preserve failures and no-output cases. Use matched seeds where appropriate and aggregate within prompt; avoid pseudoreplication. Report uncertainty by prompt cluster and rater sensitivity; distinguish exploratory comparisons from confirmatory endpoints.

Primary outcomes for the first joint benchmark: human-validated all-constraints success and blind preference on meaning/wordplay/overall quality, with separate structural and originality guardrails. Require both operands and the mapping to be meaningful, not merely present. Use automatic phonological/prosodic metrics where validated; independently double-annotate semantic labels and adjudicate after measuring agreement. Recruit at least three independent human raters for pilot work, including experienced lyricists; larger confirmatory panels as justified. Randomize sides, exclude consistency repeats from primary outcomes, prevent duplicate ballots, and report disagreement. An LLM judge is a diagnostic only, not human evidence; check self-preference.

Originality: measure distinctive n-gram overlap, contiguous copied spans and near copies against permitted source corpora; calibrate against human judgments and report coverage limits. Low overlap is not proof of legal clearance, originality or creativity. Research-only lyric material must not enter public products or external audio providers. Preserve historical corpora and holdouts under appropriate access controls.

A component advances only if its isolated comparison improves the intended outcome beyond a preregistered meaningful threshold, with uncertainty and guardrails reported. If concept-first remains unreadable or produces strained comparisons, improve the simplest realizer or test a simpler alternative; do not add knowledge-graph complexity to compensate for a failed mechanism. If no architecture wins jointly, publish the tradeoffs rather than declare success. Preserve the existing X1 gates separately; this document does not retroactively change them.

## 7. Qualitative reference: Keep the City

User supplied a GPT-6.2 High generated song titled "Keep the City" on 2026-12-11. The exact original prompt, system context and sampling settings are not yet archived here; do not treat it as a controlled cohort. It is an example for rubric design, not evidence that frontier LLMs are weak. Preserve the original output and exact prompt separately when provenance is available; do not silently regenerate it.

Useful constructions (user-provided text):
- "I know people raising glasses that would never raise a kid" — polysemy and parallelism.
- "They only love the blueprint when the building finally stands" — conceptual metaphor.
- "Some feelings appreciate while everything else depreciates" — financial metaphor and lexical contrast.
- "Bought a watch to celebrate, still couldn't buy myself some timing" — semantic association and wordplay.
- "You can keep the city, I just want my street back" — scale contrast and belonging.

Hypothesized weaknesses to test, not established defects: conventional themes, formulaic punchlines, uncertain performed cadence, limited rhyme complexity, generic storytelling and limited convergence of distant subjects. A single song cannot establish any architecture's ceiling. The key question is whether Hum can independently discover such relationships and realize them under additional constraints, not reproduce these lines.

## 8. Architecture and research sequence

Maintain explicit phonological/prosodic structure and investigate a separate semantic representation (entities, attributes, relations, mappings), with a realization mechanism satisfying both. A dual-graph design is a hypothesis, not a mandate or a priority claim. Compare against simpler flat representations, retrieval, grammatical templates and statistical generation before adding graph machinery. Reuse existing rhyme model, six-scale graph, corpus loaders, overlap metrics and evaluation infrastructure.

Next: audit and calibrate the existing X1/figurative results; pilot C03 and C08 with the existing systems plus contemporary references; repair minimal realization failures on development data; freeze a confirmatory protocol; collect human evidence; decide whether additional architecture is warranted. Continue corpus work only where it addresses a measured limitation. Spitfire P0 proceeds independently.

Potential papers: sub-line phonological modeling; referential/conceptual grounding; joint semantic–phonological constrained generation; human-computer collaborative songwriting. Novelty remains unverified: review prior symbolic and statistical poetry generation, metaphor generation, conceptual blending, constrained NLG, lyric generation and computational creativity benchmarks before claiming a first. Publication venues are possibilities, not commitments. Candidate starting references: [DopeLearning](https://doi.org/10.1145/2939672.2939679), [Metaphor Generation with Conceptual Mappings](https://aclanthology.org/2021.acl-long.524/), [Lyrics Generation Applying Metaphor Generation](https://aclanthology.org/2023.paclic-1.54/). Verify detailed comparisons in a dedicated literature review.
