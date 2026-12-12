# Alternative creativity mechanisms: research note and first comparison

Status: research note for Workstream B, dev split only. Date: 2026-12-12. Read with
[CREATIVITY-PILOT-AUDIT.md](CREATIVITY-PILOT-AUDIT.md) (A1) and [CREATIVITY-PILOT.md](CREATIVITY-PILOT.md).

The C03 pilot used two discovery methods: a handwritten mapping inventory and WordNet gloss overlap. Both
return a *shared word*. The audit (A1) showed that the metric only measured word overlap. A shared word is
association, not analogy. This note asks what the literature says a relationship-finding method needs, then
compares one minimal relational method with the two baselines. No inventory was extended, and no large
knowledge graph was built.

## 1. Three things that the pilot mixed up

| Level | Question | What counts as success | How measured here |
|---|---|---|---|
| Lexical association | Do the two subjects share related words? | A word that is near both subjects | `association` (reference-free; WordNet and simile neighbourhoods), automatic |
| Conceptual analogy | Is the proposed relationship a sound way to see A as B? | A rater says valid (conventional or novel), not literal, generic, strained or unrelated | Blind labels, discovery round `c03-disc-r1` |
| Relational correspondence | Do the parts map: which element of B plays which role in A? | Rater says the listed correspondences are correct | Same round, second label |

Realization (writing the line) and constrained realization (with the rhyme word and syllable range) are
measured separately in the T2 and T3 tasks. A method can fail discovery and still realize a line well from
an authored relation. The v2 runner keeps all three apart.

## 2. What the literature offers

**Structure-mapping theory** (Gentner 1983; Falkenhainer, Forbus and Gentner 1989, the Structure-Mapping
Engine; Forbus, Gentner and Law 1995, MAC/FAC). An analogy maps *relations*, not attributes. "Grief is a
tide" is not about wetness. It is about RETURNS(x, schedule) and OVERWHELMS(x, person). Mappings that
form connected systems of relations are preferred (systematicity). Requirement: structured
representations of both subjects, in predicate form. SME is good at mapping once both sides are
represented. Its known weak point is where those representations come from. MAC/FAC adds cheap retrieval
(content vectors) before the expensive structural match.

**Computational analogy from text.** Turney's Latent Relational Analysis (2006) measures relational
similarity between word *pairs* from the contexts in which the pairs occur. On SAT verbal analogies it
reached about 56%. The average human score was about 57%. SemEval-2012 Task 2 graded relational
similarity in a similar way. Distributional offsets (Mikolov et al. 2013, "king - man + woman") capture
some relations, but they fail on many relation types (Linzen 2016, Rogers et al. 2017). Requirement: a
large corpus or vectors. These methods score relations that are given. They do not invent a ground for a
new pair.

**Metaphor and simile mining.** Veale and Hao (2007, 2008) harvested "as ADJ as a NOUN" similes from the
web to find what properties a vehicle stereotypically has. Their Thesaurus Rex and Metaphor Magnet tools
also mine "X is a Y" patterns. Hum already uses this frame (`data/referential/similes-pg.json`, 908
instances from US-public-domain books). It gives *attribute* grounds ("hard as a rock"), which are
association, not relational mapping.

**Conceptual blending** (Fauconnier and Turner 2002). Two input spaces project selectively into a
blended space, and the blend has emergent structure. Computational versions exist: Divago (Pereira 2007)
and the COINVENT project on blending with amalgams (Confalonieri et al. 2018). Requirement: frame-like
representations and constraints on what makes a good blend (integration, topology, unpacking). They are
heavier than SME and need hand-built frames.

**Conventional metaphor resources.** The Master Metaphor List (Lakoff et al. 1991) and MetaNet are the
basis of Hum's handwritten inventory. They cover conventional mappings (LIFE IS A JOURNEY) only.
By construction, they cannot find a new relationship.

Common conclusion: every relational method depends on a structured description of each subject
(predicates, frames or relational pair contexts). The bottleneck is *getting the relations*, not matching
them.

## 3. Minimal relational method tested

`discoverRelational` (lyrics/discover.js 1.1.0) is a deliberately small structure-mapping baseline:

1. For each subject, read (verb, object) predicates from the glosses of its first three WordNet noun
   senses. Add verbs derived from gloss nominalizations through WordNet `+` links (displacement ->
   displace).
2. Two predicates match when their verbs share a synset, or share a hypernym within two hops that is at
   depth 2 or more in the verb hierarchy. Roots such as "change", "be" and "act" do not count.
3. Matches that share the same relation support each other (systematicity). Objects then give
   correspondences (vehicle object = tenor object). Identical objects are attribute overlap and are
   skipped.

The depth rule was added after the first run, when most matches went through "be" or "change". It is a
general property of the verb hierarchy. It is not a list of dev answers. No other change was made after
seeing dev results.

## 4. Results on the 20 dev families (dev2, judged by an AI diagnostic only)

| Method | Proposes a relation | Gives correspondences | Associated with both subjects (automatic) | Old lexical match (dev1 metric) | Judged valid analogy (AI, all 20) | Correspondences judged correct |
|---|---|---|---|---|---|---|
| inventory | 5/20 | 0 | 0/20 | 1/20 | 0/20 (5 generic) | 0 |
| gloss overlap | 5/20 | 0 | 5/20 | 0/20 | 0/20 (4 generic, 1 literal) | 0 |
| relational (minimal SME) | 5/20 | 2/20 | 1/20 | 0/20 | 0/20 (3 generic, 1 literal, 1 strained) | 0 |
| authored relations (control) | 59 relations | yes | n/a | n/a | 59/59 valid | n/a |
| relation from another family (control) | 20 | yes | n/a | n/a | 0/20 (all unrelated) | n/a |

Judge: Claude Sonnet 5.5 (`bench/creativity/discovery-r1/labels-ai-claude-sonnet-5-5.json`). This is not
human evidence, and the controls show only that the judge separates authored relations from foreign ones.
Human labels are needed before any claim (the packet is `bench/creativity/discovery-r1/rate.html`).

Reading: none of the three non-LLM methods found a valid analogy for any dev family. The relational method
is the only one that returns correspondences. Its relations are too general ("both result", "both
process"), because WordNet glosses are short definitions. They describe what a thing *is*, not how it
*behaves*: the relational knowledge an analogy needs ("chairs are removed each round") is not in them.
This matches section 2: the structure matcher is cheap, but the structured descriptions are missing.

## 5. What this implies before choosing an architecture

- Shared-word methods (inventory, gloss, simile mining) measure association. They should be kept as
  association baselines and not counted as discovery.
- A structure-mapping core is worth keeping. Its inputs must be relational descriptions of each subject:
  scripts, typical events and the roles in them. WordNet glosses do not supply these.
- Candidate sources for those descriptions, in increasing cost: (a) predicate extraction from a
  public-domain corpus about each subject (frames from many sentences, not one gloss); (b) a small
  frame resource (FrameNet-style) for the subject types in the benchmark; (c) an LLM used only to *describe*
  each subject separately, with the mapping still done by the structure matcher, so that discovery stays
  inspectable. Each must be tested on dev against the AI and human judgments before any is built at scale.
- Do not build a large knowledge graph until (a) or (c) shows a measurable gain on dev under human labels.

## 6. C04 wordplay: an independent non-LLM baseline

Question: what can knowledge-based methods do for polysemy and puns before an architecture is chosen?

Data: `bench/wordplay/dev-items.jsonl`, 48 dev items authored by a separate agent (Claude Opus 5.5)
from a frozen brief, without access to the method. They are 16 homographic puns, 12 homophonic puns,
12 hard negatives (a word with many senses, used in one sense only) and 8 plain sentences. This is a dev
set only. No confirmatory C04 set exists yet: one must be authored and sealed before any claim.

Method: `lyrics/wordplay.js` 1.0.0. Lesk-style sense support from WordNet signatures (synonyms, gloss,
hypernyms) against the neighbourhood of the other words, weighted by inverse frequency. A pun needs two
senses from different WordNet lexicographer files, both supported, by different context words (the
ambiguity and distinctiveness idea of Kao, Levy and Goodman 2016). The second meaning may come from a
sound-alike word (identical CMU phones). Detection, location and the sound-alike word are scored
separately. The two glosses are written out for human judgment and are not auto-scored. Writing puns
(realization) is not attempted.

Results (`bench/wordplay/results/dev1/summary.json`; 28 puns, so all numbers are rough):

| Measure | Method | Baseline |
|---|---|---|
| Detection, ROC AUC, all 48 | 0.73 | 0.57 (most senses of any word) |
| Detection, AUC, puns vs hard negatives only | 0.64 | |
| Flagged at score > 0 | precision 0.60, recall 1.00 (19 of 20 non-puns flagged) | |
| Location of the pun word | 0.50 (homographic 0.44, homophonic 0.58) | last content word 0.36; most polysemous word 0.11; random 0.13 |
| Homophonic: the sound-alike word found | 0.33 | |

Reading: sense inventories give a real signal for *where* a pun is and *whether* one is likely. The
ranking is better than chance and better than the polysemy baseline. They do not give a usable yes/no
decision: almost every sentence has some word with two weakly supported senses. Hard negatives are much
harder than plain sentences (AUC 0.64 against 0.73 overall). The sound-alike word is often missed,
because CMU homophones must match exactly ("knight"/"night" works; near-homophones and words missing from CMU, such as "kneads", do not). Like C03,
the limit is knowledge of what the context is *about*, not the matching step.

Separation kept: detection and location (analysis), sense identification (judged), and generation
(not attempted) are measured separately, in the same way as C03 discovery, realization and constrained
realization.
