# Conceptual and Referential Grounding: Research Specification (Workstream C)

Status: baselines built and benchmarked on their own. Nothing is wired into the composer.
`lyrics/compose.js` is frozen for this workstream. Date of all measurements: 2026-12-10.

Files:

| path | what |
|---|---|
| `lyrics/referential.js` | pure, switchable baselines: themes, entities, attributes, relations, figurative candidates |
| `bench/referential/gold.json` | hand gold for 50 briefs (one annotator, a claim) |
| `bench/referential/run.js` | independent benchmark: P/R/F1 with counts, external metaphor sets, R0 coverage |
| `bench/referential/results.json` | the measured output quoted below, with per-brief error lists |
| `bench/referential/fetch-data.sh` | downloads the freely licensed external data into `data/referential/` (gitignored) |
| `test/referential.test.js` | unit tests (12), run by `npm test` |

---

## 1. Question

> Does adding explicit, non-LLM referential and conceptual grounding (what the brief is about, who and where it names,
> what it says about them, how they relate, and which figurative mappings it uses) make the sub-line composer's
> output mean more of the brief, without losing the structural control measured in `docs/RESEARCH-SPEC.md`?

The known weakness: on `mcflow-train`, `subline` reaches keyword coverage 0.097 (`bench/runs/compare.md`, E1).
The composer matches surface keywords (`extractKeywords`, `compose.js`) and gives a flat +0.55 per keyword found in a
candidate phrase pair (`compose.js`, "Discourse & lexical cohesion", around line 500). It has no model of entities,
relations or meaning.

Order of work, fixed by the brief: (1) define the five things, (2) audit resources, (3) build the simplest baselines,
(4) measure each baseline on its own, (5) design R0-R4 ablations. A knowledge-graph architecture is out of scope until
the simplest approach shows a meaningful gain (section 9.5).

---

## 2. Scope and freeze rule

- Frozen: `lyrics/compose.js`, `lyrics/corpus.js`, `bench/run.js`, `bench/blind.js`, `bench/tally.js`,
  `docs/RESEARCH-SPEC.md`, `corpus/`. Other workstreams own them. This workstream imports `extractKeywords` and
  `buildCompositionPool` read-only for measurement.
- `lyrics/referential.js` has no file, network or process access (a unit test checks the source). External lexicons
  are parsed by pure functions from strings the caller reads.
- No new npm dependency. Runtime resources: in-repo hand lists, CMUdict/SUBTLEX through `lyrics/phonetics.js`.

---

## 3. Five things, kept apart

Worked example (brief `meaning-01`): *"Growing up in Alief, leaving Houston, and realizing how much of your identity is
tied to the city."*

| # | thing | definition | on the Alief brief | what it answers |
|---|---|---|---|---|
| 1 | **Thematic relevance** | the set of content lemmas (with weights) that say what the text is about; a bag, no structure | grow, alief, leave, houston, realize, identity, tie, city | "is this line on topic?" |
| 2 | **Entity extraction** | the things a text points at: named entities (proper names, dates) and common-noun referents (people, places, objects, events, times). Abstract nouns are not referents | named: Alief (PLACE), Houston (PLACE); referent: city (PLACE) | "who and where is this about?" |
| 3 | **Entity attributes** | properties the text attaches to one entity: modifiers, copular predicates, relative clauses | identity: tied | "what is said about X?" |
| 4 | **Conceptual relationships** | typed links between two words or entities, stated by syntax: preposition, object, subject, possessor, coreference | grow-in-Alief, leave-dobj-Houston, tie-subj-identity, tie-to-city, city-coref-Houston | "how do the things connect?" |
| 5 | **Figurative mappings** | a word used outside its basic sense, read as a mapping from a source domain to a target domain (conceptual metaphor) | "tied": source CONFINEMENT/BINDING, target IDENTITY ("identity is a thing bound to a place") | "what image carries the idea?" |

Why they must stay separate:

- Themes are a bag. "Houston" and "leave" in one bag cannot tell *leaving Houston* from *Houston leaving*. That needs (4).
- Entities without attributes miss what the brief says about them. The Alief brief has one abstract subject
  (identity) whose only attribute (tied) is also its figurative core.
- Relationships are text-stated. "Alief is a neighborhood of Houston" is world knowledge. The brief does not state it,
  so it is not in the gold and no extractor here produces it. That is the line between relation extraction and a
  knowledge graph (section 9.5).
- A figurative mapping is not a theme. The theme lemma is "tie"; the mapping says tie is the *source* and identity the
  *target*. A composer can satisfy (1) by using "tie" literally (a necktie) and miss (5).

---

## 4. Resource audit

"Checked" = read at the source by this workstream on 2026-12-10 (URL given). "Claimed" = stated by a page or paper and
not checked further. Usability is for this research repo (non-commercial research benchmark). Any product use needs a
separate license review.

| resource | annotates | size | license / access (quoted) | checked vs claimed | usable here | could ground |
|---|---|---|---|---|---|---|
| **LCC Metaphor Datasets** (Mohler et al. 2016) | within-sentence source/target word pairs: metaphoricity 0-3 (and -1 = no valid syntactic relation), scored links to 114 source and 32 target concept domains, affect polarity and intensity | small English: 16,265 pairs, 17,336 metaphoricity, 7,941 conceptual-mapping, 3,932 affect annotations (README); large English 167,479 pairs; also es, ru, fa | "These dataset files are made available under the Creative Commons Attribution-NonCommercial-ShareAlike license v4.0 (CC BY-NC-SA)" ([LICENSE](https://github.com/lcc-api/metaphor/blob/main/LICENSE)); the 2016 paper said the full set was under "licensing constraints"; [languagecomputer.com/metaphor-data.html](https://www.languagecomputer.com/metaphor-data.html) now says "The Metaphor Detaset is now hosted on github" | **checked**: LICENSE and README read; en_small downloaded; counted 16,265 `LmInstance`, 17,336 metaphoricity, 7,941 `CMSourceAnnotation`, 3,933 polarity and 3,932 intensity elements (README says 3,932 affect) | **yes, research only** (NC, SA). Used: section 7.3 | metaphoricity of a (source, target) pair; a source-concept lexicon (which words realize WAR, FIRE, CONFINEMENT...) for R4. Target domains are political (POVERTY, TAXATION, GUNS, DEMOCRACY...), not lyric topics |
| **Figurative Archive** (Bambini et al., Sci. Data 2026) | Italian metaphors with ratings (familiarity, semantic distance, interpretations), literary and everyday modules | 996 metaphors (Zenodo record); 12 xlsx/zip files, 149.6 MB | "Creative Commons Attribution 4.0 International" ([Zenodo 14924804](https://zenodo.org/records/14924804)) | **checked**: license, language and file list on the Zenodo record. Column-level source/target annotation not checked (README not opened) | **license yes, content no**: Italian, item-level psycholinguistic norms, no English source-target mapping found | at most a template for rating figurative candidates (familiarity, aptness) by humans |
| **MetaNet** (ICSI Berkeley, now UBC) | metaphors as mappings between source and target frames, frame hierarchy | not measured | page: "MetaNet data for the English, Spanish, and French databases is currently available in RDF format", RDF zip on `repo.code.ubc.ca` ([metaphor-databases](https://metanet.arts.ubc.ca/metaphor-databases/)). No data license stated on that page | **page checked; data not**: the RDF zip and the GitLab API timed out from this host (60 s, twice). License unknown | **not yet**: no license found, not downloadable from here | the best fit for named source-target mappings (IDENTITY IS A BOUND OBJECT style) if its terms allow |
| **Master Metaphor List** (Lakoff, Espenson, Schwartz 1991, 2nd draft) | named conceptual metaphors with source/target indices and examples | not counted | mirror states "All material on this server is copyright (c) 1994 by George Lakoff, University of California, Berkeley and may not be reprinted without permission" ([Osaka mirror](https://www.lang.osaka-u.ac.jp/~sugimoto/MasterMetaphorList/index.html)); PDF draft on the same mirror; original Berkeley site closed since 2010 (mirror's note) | **checked** on the mirror page only | **no** (no reprint permission); citation and manual reading only | names of mappings for the gold's `source` field |
| **VUAMC** (VU Amsterdam Metaphor Corpus, Steen et al. 2010) | word-level metaphor-related words (MIPVU) in BNC-Baby excerpts: news, fiction, academic, conversation | claimed ~190k words; OTA lists VUAMC.xml about 16 MB | OTA record [20.500.14106/2541](https://ota.ox.ac.uk/llds/xmlui/handle/20.500.14106/2541); rights field **not read**: the OTA pages returned a bot wall (Anubis) or timed out | **not checked**: license unknown here. The often-quoted "CC BY-SA 3.0" could not be confirmed at the source | **not yet** | token-level metaphor detection gold; the MIPVU procedure is the convention behind our `figurative` field |
| **TroFi** (Birke and Sarkar 2006) | literal vs nonliteral sentence clusters for 50 English verbs, WSJ 1987-89 | 3,737 sentences (claimed in the Tsvetkov README) | "Copying-policy: GPL" ([SFU page](http://natlang.cs.sfu.ca/software/trofi.html)) | **page checked**; data not downloaded. Sentences come from the WSJ corpus, so the GPL line may not cover the text itself | **unclear**: not used | verb-level literal/nonliteral gold |
| **MOH** (Mohammad, Shutova, Turney 2016) | WordNet verb senses in example sentences, literal or metaphorical; plus emotion annotations | checked: 1,639 term-sense instances, 440 verbs; 410 metaphorical, 1,229 literal | "The datasets mentioned in this page are available for direct download and can be used freely for research purposes" and "Rather than redistributing the data, please direct interested parties to this page" ([NRC page](https://saifmohammad.com/WebPages/metaphor.html)) | **checked**: terms read, file downloaded and counted | **yes, research only, no redistribution** (kept in gitignored `data/`). Used: section 7.3 | verb metaphoricity in context |
| **MOH-X** (Shutova et al. 2016 subset) | 647 verb-argument pairs from MOH (claimed: 316 metaphorical, 331 literal) | claimed 647 | no license found. The usual mirror ([gao-g/metaphor-in-context](https://github.com/gao-g/metaphor-in-context)) has no license and its data folder is struck out in the README | **not checked** | **no** (derive it from MOH instead if needed) | relation-level verb-argument metaphor gold |
| **Tsvetkov et al. 2014** test sets and resources | relation-level metaphor: 100 metaphorical + 100 literal adjective-noun pairs; 111 + 111 subject-verb-object triples; plus WordNet supersense vectors (noun, verb, adjective) and abstractness/imageability predictions propagated from MRC | checked: AN 100/100, SVO 111/111; abstractness 150,114 words; supersenses 55,191 nouns, 8,429 verbs, 15,257 adjectives | repo license ODbL 1.0 (GitHub API `ODbL-1.0`; [LICENSE.md](https://github.com/ytsvetko/metaphor/blob/master/LICENSE.md)). Derived from Princeton WordNet and the MRC database, whose own terms also apply | **checked**: license, files, counts | **yes** (ODbL; share-alike on the database). Used: sections 5 and 7.3 | relation-level SP-violation benchmark (the closest freely licensed "relation-level metaphor benchmark"); an external POS/semantic-class lexicon |
| **ConceptNet 5** | crowd and linked commonsense relations (IsA, PartOf, AtLocation, UsedFor, RelatedTo...) | assertions dump 5.7.0: 497,963,447 bytes (HTTP HEAD) | "Data license: Creative Commons Attribution Share-Alike 4.0" ([LICENSE.txt](https://github.com/commonsense/conceptnet5/blob/master/LICENSE.txt)) | **checked** license and dump size; not downloaded | **license yes, size no for now** (500 MB; world-knowledge relations are knowledge-graph scope, section 9.5) | world-knowledge links (Alief PartOf Houston would need it; coverage of Alief not checked) |
| **WordNet 3.0 / Open English WordNet** | synsets, hypernymy, lexnames (supersenses) | OEWN 2025 json 9,986,555 bytes (release asset) | WordNet: "Permission to use, copy, modify and distribute this software and database and its documentation for any purpose and without fee or royalty is hereby granted, provided that..." ([SPDX copy](https://spdx.org/licenses/WordNet.html); Princeton's page returned 403). OEWN: "derived from Princeton WordNet under the WordNet License and further developed under the Creative Commons Attribution 4.0 International License" ([OEWN LICENSE.md](https://github.com/globalwordnet/english-wordnet/blob/main/LICENSE.md)) | **checked** via SPDX and OEWN repo | **yes** | hypernym check for copula metaphors (Krishnakumaran and Zhu 2007), synonym expansion for themes. Only supersenses are used now (through Tsvetkov's files) |

Not audited (named so the gap is visible): Gutierrez et al. 2016 adjective-noun phrases, MUNCH, Bizzoni and Lappin
2018 metaphor paraphrase, Brysbaert concreteness norms, SimLex-999.

---

## 5. Baselines (`lyrics/referential.js`)

One shared, deliberately small pipeline. No POS model, no parser.

1. **Tokenize**: words, hyphenated compounds kept whole, possessive `'s` split off as a flag, contractions as AUX,
   clock times as numbers. Brief boilerplate (`A song about`, `A verse that`) is stripped.
2. **Rule tagger** (`tagTokens`): closed-class lists (determiners, possessives, prepositions, particles, pronouns,
   auxiliaries, relatives) plus context rules: a word after a determiner opens a noun run; a word after a subject
   pronoun, auxiliary or relative is a verb; `-ing/-ed` forms and irregular past forms after a noun are verbs; a noun
   run's last word is the head (NOUN), the rest are modifiers (MOD).
3. **Lemmatizer**: irregular tables, then suffix candidates scored by SUBTLEX frequency (most frequent known candidate
   wins); `-ing` nouns keep their form.

Components (each a pure function; `analyzeReferential(text, opts)` runs the enabled ones; a disabled component
returns `null`, "found nothing" returns `[]`):

| component | flag | method |
|---|---|---|
| themes | `themes` | content lemmas minus light verbs, numbers, boilerplate; attributive adjectives/participles dropped (`dropAttributive`); weight from SUBTLEX rank. `themeRelevance(text, themes, {expand})` scores a candidate; `expand` adds half credit through 12 small hand-made semantic fields (`THEME_FIELDS`) |
| entities | `entities` | named: capitalized non-initial tokens, or initial tokens unknown to SUBTLEX; type DATE for days, months, years, clock times, number + time unit, "at twenty-nine"; PLACE after a spatial preposition or a motion verb; optional caller gazetteer; else PERSON. Referents: noun heads whose lexicon type is not ABSTRACT, excluding copular predicate nouns |
| attributes | `attributes` | prenominal modifiers (noun modifiers attach to the next noun: corner store owner gives store:corner, owner:store; adjectives to the head), copula predicates incl. passive participles, relative-clause verbs incl. reduced relatives, verbless small clauses |
| relations | `relations` | preposition links (head = nearest content word, skipping particles and `be`), verb-object, subject (walks left over adverbs, auxiliaries, relatives and whole prepositional phrases), possessor, coreference of `the city/town/...` to the last PLACE name |
| figurative | `figurative` | (a) copula metaphor `NOUN be (a/all) NOUN`, Krishnakumaran and Zhu (2007) type I without hypernyms; person-is-person is literal; (b) simile `like/as...as NOUN` when "like" is not a verb; (c) adjective-noun selectional violation (sensory/concrete adjective + abstract noun); (d) verb-argument selectional violation (physical verb + abstract subject/object/PP object; mental verb + inanimate subject; communication verb + inanimate addressee). Each hit names a source concept from a small hand table onto the LCC inventory (`SOURCE_CONCEPT`) |

Two lexicons, one interface (`isKnown, canBeVerb, canBeNoun, adjOnly, canBeAdj, nounType, verbType, abstractness,
isAnimate`):

- **hand** (`HAND_LEXICON`): short general word lists in the module. Written by this workstream's author, who had read
  all 50 briefs. Its prompt-gold scores are therefore optimistic (section 7.1).
- **external** (`buildExternalLexicon`): WordNet supersense vectors and MRC-propagated abstractness from Tsvetkov et al.
  2014 (ODbL), read by `bench/referential/run.js`. No hand list is consulted for word classes or semantic types, so
  hand vs external is a clean ablation of the lexical resource. Thresholds: abstract if P(abstract) >= 0.8 (the
  published binarization threshold), concrete if < 0.5.

---

## 6. Benchmark method

### 6.1 Gold: what it is

`bench/referential/gold.json` annotates the 50 briefs that benchmark runs E0-E2 used (the 30 stratified form briefs
plus the 20 meaning briefs). **It is a claim by one annotator** (this workstream's agent), not ground truth. It was
written before `referential.js` existed. Two convention fixes were made before any system output existed (an `-ing`
noun keeps its form; participial modifiers are relations, not attributes). No gold label was changed after a system
output was seen. One known disagreement was left as is: `rock-06` "the moment you stop" is a reduced relative under the
stated convention, but the gold has no `moment|stop` attribute (the system's one dev attribute false positive).

Split: **dev** = 30 form briefs, used while building the rules; **test** = 20 meaning briefs, scored once after the
code was frozen (sha256 of `referential.js` at the test run: `5f76aecd...52b4`). The hand lists were still written by
someone who had read the test briefs, so the test split guards against output-driven tuning, not against author
knowledge. The external data (7.3) is the independent check.

Gold sizes (labels): themes 117 dev / 101 test; named entities 2 / 5; referents 58 / 47; attributes 31 / 21;
relations 57 / 57; figurative anchors 8 / 11. Named entities and figurative anchors are too few for stable rates.

### 6.2 Conventions (summary; full text in `gold.json._conventions`)

- Lemmas lowercase; nouns singular, verbs base form, `-ly` adverbs to the adjective, hyphenated compounds whole.
- Themes: nouns, verbs, predicative adjectives and adverbs; not attributive adjectives (those are attributes), not
  light verbs (be, have, do, get, make), quantifiers, pronouns or boilerplate.
- Named entities: PLACE, PERSON, ORG names and DATE expressions (days, months, years, ages, numeric durations).
- Referents: head lemma of a noun phrase that names a person, place, object, event (sounds included) or time.
- Relations: `[head, pred, arg]`, pred in {preposition, dobj, subj, poss, coref}; args never pronouns.
  Strict scoring needs all three; loose scoring needs `pred|arg` (attachment ignored).
- Figurative: anchor lemma of the word used non-literally (MIPVU style, conventional metaphors count), kind, optional
  LCC-style source concept. Scored on the anchor.

### 6.3 External gold, label mapping

| set | unit | positive | negative | detector input |
|---|---|---|---|---|
| Tsvetkov AN | adjective-noun pair | `an_mets.txt` (100) | `an_nonmets.txt` (100) | `selectionalViolation({adj, noun})` |
| Tsvetkov SVO | subject-verb-object triple (`*none` = absent, `*person` = a person) | 111 | 111 | `selectionalViolation({verb, subj, obj})` |
| MOH | sentence with one target verb | class `metaphorical` (410) | `literal` (1,229) | end to end: `detectFigurative(sentence)` has a candidate anchored on the target verb |
| LCC en_small | sentence with marked source and target | mean metaphoricity >= 1.5 | mean < 0.5 | `pair`: `pairViolation({source, target})`; `end_to_end`: `detectFigurative(sentence)` anchored on the source head |

LCC instances with any score -1, or a mean in [0.5, 1.5), are dropped: 7,445 of 16,265 remain (3,138 positive).
"Always metaphor" F1 is reported as the trivial reference for each set.

---

## 7. Measured results (`node bench/referential/run.js`, 2026-12-10)

Every number below is a property of these 50 briefs, this gold, these files, and the frozen run outputs named.

### 7.1 Hand gold, test split (20 meaning briefs, scored once)

| component | hand P | hand R | hand F1 | hand TP/FP/FN | external P | external R | external F1 | external TP/FP/FN |
|---|---:|---:|---:|---|---:|---:|---:|---|
| themes | 0.952 | 0.990 | 0.971 | 100/5/1 | 0.943 | 0.980 | 0.961 | 99/6/2 |
| named entities (text) | 1.000 | 1.000 | 1.000 | 5/0/0 | 1.000 | 1.000 | 1.000 | 5/0/0 |
| referents (head) | 0.922 | 1.000 | 0.959 | 47/4/0 | 0.827 | 0.915 | 0.869 | 43/9/4 |
| referents (head+type) | 0.922 | 1.000 | 0.959 | 47/4/0 | 0.615 | 0.681 | 0.646 | 32/20/15 |
| attributes | 0.905 | 0.905 | 0.905 | 19/2/2 | 0.773 | 0.810 | 0.791 | 17/5/4 |
| relations (strict) | 0.778 | 0.737 | 0.757 | 42/12/15 | 0.735 | 0.632 | 0.679 | 36/13/21 |
| relations (loose) | 0.885 | 0.852 | 0.868 | 46/6/8 | 0.875 | 0.778 | 0.824 | 42/6/12 |
| figurative (anchor) | 1.000 | 0.364 | 0.533 | 4/0/7 | 0.667 | 0.182 | 0.286 | 2/1/9 |
| reference: `compose.extractKeywords` as themes, surface | 0.411 | 0.574 | 0.479 | 58/83/43 | | | | |
| reference: `compose.extractKeywords` as themes, lemmatized | 0.709 | 0.990 | 0.826 | 100/41/1 | | | | |

Dev split (30 form briefs, seen while building), hand lexicon: themes F1 1.000 (117/0/0), referents 0.957,
attributes 0.984, relations strict 0.911, loose 0.982, figurative 0.769 (5/0/3). External lexicon on dev: themes
1.000, referents 0.875, attributes 0.969, relations strict 0.857, figurative 0.462 (3/2/5). The dev-to-test drop
(relations strict 0.911 to 0.757 with the hand lexicon) is the size of the tuning effect.

All 50 briefs, hand lexicon: themes 0.986 (217/5/1), referents 0.958, attributes 0.952, relations strict 0.834
(93/16/21), loose 0.927, figurative 0.643 (9/0/10). Reference `extractKeywords`: 0.503 surface, 0.752 lemmatized.

What the test errors are (from `results.json.errors`): PP attachment (`ride on street` read as `bike on street`;
`keep in jar` as `dirt in jar`), object of a reduced relative (`regret ... text`), clause-level arguments
(`believe in promotion` across "nobody on the block"), brief structure words read as content (`start`, `end` in
"A verse that starts with ... and ends with ..."), and figurative recall: `lose` (death as loss), `carry` with a
pronoun object (`carried it`), `sell` (out), `remember` with `guitar` (not in the hand lists), `hand` (metonymy),
`happen` (a future that already happened).

### 7.2 What the extractor comparison says

- **Extraction is not the bottleneck for theme recall.** The composer's `extractKeywords` already recovers 0.986 of
  the gold theme lemmas once lemmatized. Its problem is precision: on all 50 briefs it adds "about" (31 briefs) and
  "song" (29 briefs), plus "first", "old", "nobody", "every". So the bench metric `keyword_coverage` rewards any
  lyric that says "song" or "about". That is a property of the instrument (`bench/run.js` uses `extractKeywords`),
  and it inflates `keyword_coverage` for every system. It is reported to the owner of `bench/run.js`, not fixed here.
- The unweighted keyword bonus cannot tell entities from themes, nor which words relate.

### 7.3 External metaphor gold (written by others)

| set | lexicon | P | R | F1 | TP/FP/FN/TN | n | always-metaphor F1 |
|---|---|---:|---:|---:|---|---:|---:|
| Tsvetkov AN | hand | 1.000 | 0.050 | 0.095 | 5/0/95/100 | 200 | 0.667 |
| Tsvetkov AN | external | 0.837 | 0.410 | 0.550 | 41/8/59/92 | 200 | 0.667 |
| Tsvetkov SVO | hand | 1.000 | 0.036 | 0.070 | 4/0/107/111 | 222 | 0.667 |
| Tsvetkov SVO | external | 0.877 | 0.514 | 0.648 | 57/8/54/103 | 222 | 0.667 |
| MOH, end to end | hand | 0.750 | 0.007 | 0.014 | 3/1/407/1228 | 1639 | 0.400 |
| MOH, end to end | external | 0.465 | 0.180 | 0.260 | 74/85/336/1144 | 1639 | 0.400 |
| LCC en_small, pair | hand | 0.835 | 0.027 | 0.053 | 86/17/3052/4290 | 7445 | 0.593 |
| LCC en_small, pair | external | 0.619 | 0.326 | 0.427 | 1024/630/2114/3677 | 7445 | 0.593 |
| LCC en_small, end to end | hand | 0.666 | 0.070 | 0.126 | 219/110/2919/4197 | 7445 | 0.593 |
| LCC en_small, end to end | external | 0.704 | 0.210 | 0.324 | 659/277/2479/4030 | 7445 | 0.593 |

LCC source concepts: of 2,523 positive pairs with a confident (score >= 2) source-concept label, the hand
`SOURCE_CONCEPT` table covers 342 source words (13.6%) and names the annotators' concept for 223 of them
(65.2% when covered).

Reading: the selectional-preference baselines are high-precision, low-recall detectors. With the hand lists they are
nearly silent outside the briefs they were written beside (recall 0.007 to 0.070). With the external lexicon they reach
precision 0.84 to 0.88 on the relation-level Tsvetkov sets and 0.70 end to end on LCC, but **no configuration beats
the always-metaphor F1 on any set**. As a reward signal in a reranker, precision matters more than F1 (a false bonus
moves a line; a miss leaves R0 unchanged), so the external configuration is the candidate for R4, not the hand one.
The MOH end-to-end precision (0.465) is the warning: on full sentences with real parsing errors, half the hits are
wrong.

### 7.4 R0: what the frozen systems already do (coverage of existing outputs)

Instrument: `referentialCoverage` (lemma match of gold themes and referents, word-boundary match of gold names) over
`bench/runs/E1-mcflow-train/results.jsonl` (created 2026-12-10T20:33Z, config `705ae689b56eb089`, k = 64, 10 seeds,
the composer as it was at that run). Mean over prompt x seed.

| system | themes dev | themes test | referents dev | referents test | named (runs with a name) |
|---|---:|---:|---:|---:|---|
| line-random | 0.036 | 0.026 | 0.033 | 0.018 | 0 of 60 runs' names |
| deepbeat | 0.157 | 0.175 | 0.204 | 0.228 | dev 0.100, test 0.025 |
| **subline** | **0.050** | **0.067** | **0.073** | **0.061** | **0** |
| template | 0.447 | 0.320 | 0.342 | 0.342 | test 0.375 |

On the Alief brief alone, subline covers 0.037 of the gold themes over 10 seeds and neither name.

These are lower than the bench's subline `keyword_coverage` (0.097). The difference is definitional, not a defect:
the bench counts surface `extractKeywords` (with "song" and "about" in most form briefs), this counts gold theme
lemmas.

### 7.5 Ceilings and reachability (`mcflow-train`, 5,227 lines; pool 14,200 phrases)

- Gold themes present anywhere in the corpus: dev 96/117, test 77/101. Referents: 47/58 and 33/47. Names: 1/2 and
  2/5. Absent on test include alief, identity, grandmother, landlord, barbershop, guitar, farmer, sailor, silence.
  "Houston" does not occur in the MCFlow Humdrum files (grep, 0 hits). **No reranker can make the composer say Alief
  or Houston**: recombination of corpus phrases has a hard lexical ceiling.
- Share of pool phrases that hold at least one gold theme lemma: mean 0.007 (dev) and 0.010 (test) per brief.
  The frozen subline samples `slotK = 8` random phrases per slot, so the chance that one slot's sample holds any
  theme-bearing phrase is about 0.052 (dev) and 0.076 (test). This is an analytic estimate (uniform sampling, no
  used-phrase filter, no rhyme bucket), not a replay of the sampler.

**Consequence for the design**: a reranking term alone (score the same 8 x 8 grid differently) can only act in the
~5-8% of slots where a theme phrase was sampled. The candidates must be retrieved by theme inside the same budget.
That is why R1 below has a retrieval half.

---

## 8. Findings

1. The five things can be extracted from briefs with simple rules at useful precision: themes 0.95, referents 0.92,
   attributes 0.91, relations 0.78 strict / 0.89 loose (test split, hand lexicon, one annotator's gold).
2. The composer's weakness is not keyword extraction (lemmatized recall 0.99) but (a) boilerplate in the keyword set,
   (b) a sampler that rarely puts a theme-bearing phrase in front of the scorer, and (c) a corpus that lacks a quarter
   of the theme words and nearly all names.
3. Figurative-mapping detection without a parser or WordNet hypernyms is weak: high precision with an external lexicon,
   low recall everywhere, below the trivial F1 on every external set.

---

## 9. R0-R4 controlled ablations (DESIGN, not yet run; section 13 ran pool-view retrieval experiments, not this design)

### 9.1 Conditions

All conditions: corpus `mcflow-train` (held-out valid), the same 50 briefs (30 form + 20 meaning), k = 64,
10 seeds from base seed 2027 (as E1), system `subline`. One component is added per step; everything else is identical.

| id | adds | score term inside the subline pair loop | candidate retrieval inside the k budget |
|---|---|---|---|
| R0 | nothing (frozen composer) | as today | as today |
| R1 | theme relevance | `+ w1 * themeRelevance(p1 + ' ' + p2, themes).score`, themes from `extractThemes(brief.prompt)` | `m` of the `slotK` lead and cadence candidates drawn from a lemma -> phrase inverted index over the brief's themes, `slotK - m` drawn as today. Total evaluations unchanged |
| R2 | R1 + entities and attributes | `+ w2 * (referent heads present + 0.5 * attribute pairs whose entity and attribute both appear in the line)` | index also keyed on referent heads and attribute lemmas |
| R3 | R2 + relations | `+ w3 *` share of brief relations whose head and arg both appear in the line, or `pred arg` occurs as adjacent words; coref treated as an alias for its antecedent | none added |
| R4 | R3 + figurative mappings | `+ w4 *` share of phrase words in the brief's source-concept field (e.g. CONFINEMENT for "tied": chain, bound, locked, cage) | index keyed on the source-field words |

R1 is run twice to separate the two mechanisms: **R1a** score term only, **R1b** score term plus retrieval. R2-R4 build
on whichever R1 variant passes.

Fixed choices before any run: w1 = w2 = w3 = w4 = 1.5 (larger than the current per-keyword 0.55, smaller than the 3.8
end-rhyme reward, so rhyme still dominates); m = 2 of slotK = 8. The R4 source-field lexicon is built from LCC
en_small source lexemes per concept (CC BY-NC-SA, research only) plus `SOURCE_CONCEPT`. No tuning of weights on the
test briefs: any sweep happens on the dev briefs and is reported as such.

### 9.2 How each component is wired later as an independent switch

Not done here (the composer is frozen). The owner of `compose.js` would make this change:

1. `compose(system, brief, opts)` already passes `opts` through. Add `opts.referential = { themes, entities, relations,
   figurative, retrieve, weights, lexicon }`, every flag default `false`.
2. In `composeSubLine`, once per brief: `const ref = analyzeReferential(brief.prompt, { themes: f.themes, entities:
   f.entities, attributes: f.entities, relations: f.relations, figurative: f.figurative, lexicon })`.
3. Per phrase, lazily: `lemmas(p)` cached in a `WeakMap` keyed by the phrase object, so `buildCompositionPool` and the
   pool hash do not change.
4. In the pair loop, after term 5 ("Discourse & lexical cohesion"), add one term per enabled component, each computed
   by its own pure function from `ref` and the two phrases. A disabled component adds exactly 0 and draws no random
   numbers.
5. Retrieval (`retrieve: true`) replaces `m` of the `sampleCandidates` draws with index draws from the same `rand`
   stream, so the evaluation count stays `slotK x slotK`.
6. `meta` records `referential_flags` and `referential_version` so runs are distinguishable in `results.jsonl`.
7. In `bench/run.js` (owner's change) each condition is a named system variant (`subline-R1a`, `subline-R1b`, ...),
   sharing the config hash rules.

Required tests at wiring time: (a) **switch off = identical**: with all flags false, the lyrics for every (brief,
seed) hash identically to R0; (b) each flag alone changes only its own term (unit test on a fixed pair); (c) the
evaluation count per line is unchanged with retrieval on.

### 9.3 Metrics

Per condition, mean over prompt x seed, paired bootstrap 95% CI over prompts against the previous condition and
against R0 (same method as `bench/run.js`):

- Meaning: theme coverage, referent coverage, named-entity coverage (from `referentialCoverage` with the **gold**
  lists, not the extractor's own output, so an extractor error cannot inflate the score), relation co-occurrence rate,
  source-field coverage (R4). Reported for the meaning split separately.
- Structure (guardrails): structural conformance, syllable exact accuracy, requested pattern accuracy, end-rhyme rate,
  internal rhymes per line.
- Copying: `ngram_copy_rate`, `distinctive_ngram_copy_rate`, `substantial_copy_word_rate`, `verbatim_line_rate`
  (`lyrics/overlap.js`). Theme retrieval pulls whole phrases that contain the theme word, so copying may rise.
- Human: blind pairwise preference with `bench/blind.js` (dimensions meaning, coherence, originality, wordplay,
  cadence, overall), `R_k` vs `R_{k-1}` and `R_k` vs `R0`, seed 0, at least 60 pairs per comparison and at least 3
  raters; scored with `bench/tally.js` including its repeat-consistency check.

### 9.4 Acceptance criteria (set before any run)

A condition `R_k` is accepted over `R_{k-1}` only if all hold:

1. **Meaning gain**: on the 20 meaning briefs, the component's own coverage metric rises by at least +0.10 absolute
   (R1: theme coverage from R0's 0.067 to at least 0.167) and the 95% CI of the paired difference excludes 0.
2. **Structure kept**: structural conformance does not drop by more than 2.0 points (CI lower bound of the difference
   above -2.0); syllable exact accuracy does not drop by more than 0.03; end-rhyme rate by more than 0.03.
3. **No new copying**: `verbatim_line_rate` stays 0; `substantial_copy_word_rate` does not rise by more than 0.02;
   `ngram_copy_rate` by more than 0.05.
4. **Humans agree**: blind "meaning" win rate of `R_k` over `R_{k-1}` above 0.5 with a 95% CI that excludes 0.5,
   and "cadence" win rate not below 0.45.
5. **Switch-off identity** test passes.

Component eligibility before wiring (from the independent benchmark): precision at least 0.80 on the test split of the
hand gold for themes, referents and attributes (met: 0.95, 0.92, 0.91 with the hand lexicon; 0.94, 0.83, 0.77 with
the external one), at least 0.75 for strict relations (met: 0.78, hand only), and for figurative candidates precision
at least 0.80 on an external relation-level set (met only with the external lexicon on Tsvetkov AN 0.84 and SVO 0.88;
not met end to end on MOH 0.47 or LCC 0.70). R4 therefore starts with the external lexicon and a precision re-check on
lyric text.

### 9.5 Gate for anything larger

No knowledge graph, ConceptNet import or slot-filling of names until R1b passes criteria 1-4. If R1b fails because of
the ceiling in 7.5 (theme words absent from the corpus), the next experiment is a corpus question (a larger or
topic-matched licensed corpus) or a controlled slot-filling experiment (substitute a brief entity into a phrase slot of
matching stress and syllables), each with its own copy and structure guardrails. It is not a bigger extractor.

---

## 10. Limitations

- The prompt gold is one annotator's reading of 50 short briefs. Named entities (7) and figurative anchors (19) are too
  few for stable rates. The hand lists were written by the same person who wrote the gold, so hand-lexicon prompt
  scores are optimistic. The dev-test gap and the external sets bound that optimism; they do not remove it.
- Briefs are short, clean English sentences. Lyrics are not: no capitalization, slang, ellipsis, AAE morphology. The
  extractors have not been measured on lyric lines. Coverage in 7.4 uses only lemma matching on lyrics, not extraction.
- No parser: PP attachment and clause boundaries are the main relation errors.
- Lemmatization uses SUBTLEX frequency to pick candidates; rare words can be mis-lemmatized (`writ` would beat `write`
  if it were more frequent).
- `SOURCE_CONCEPT` is a 25-concept hand table onto the LCC inventory. It covers 13.6% of LCC positive source words.
- LCC target domains are political, not lyrical. MOH is verb senses in dictionary-style sentences. Neither matches song
  text.
- Licenses: LCC (NC, SA) and MOH (research only, no redistribution) bind any product use; the data stays in the
  gitignored `data/referential/`.
- Reachability (7.5) is an analytic estimate, not a sampler replay.

## 11. Open questions

1. Is a second annotator available for the 50-brief gold (at least the 20 test briefs) so agreement can be measured?
2. MetaNet: can its RDF dump be fetched from another network, and what are its data terms? It is the best fit for
   named source-target mappings.
3. VUAMC: what does the OTA rights field say? Is a manual download possible from a browser?
4. Should `bench/run.js` drop "song", "about" and other boilerplate from `keyword_coverage` (owner's call), or report a
   gold-based coverage beside it?
5. Is a larger, topic-matched, licensed lyric corpus in scope, given that a quarter of the test theme words and the
   Alief brief's names are absent from MCFlow?
6. Is slot-filling (inserting a brief's entity into a stress-matched phrase slot) acceptable for this research
   question, or does it break the "recombine real phrases" premise?
7. For R4, is a figurative mapping in the output judged by humans only, or should a lyric-text figurative gold be
   built (with a second annotator) first?
8. (2026-12-11) Who are the human raters for rounds 1 and 2, and is a focused round with at least 60 pairs per key
   comparison acceptable in rater time?
9. Should the R conditions also be run as the in-composer score-term design of 9.2? That needs the composer owner.
10. Is a better realiser (a small grammar with agreement, tense and a noun-only rhyme lexicon) in scope for the next
    concept-first step, given the rule not to replace the composer yet?
11. What target-domain granularity should mappings use (PERSON vs FAMILY, CITY vs PLACE kinds)? The label grain decides
    most mapping disagreements in 12.2 and 13.4.

---

## 12. Comparison frames: both operands, ground and mapping (2026-12-11)

### 12.1 Representation

`lyrics/comparison.js` (v1.1.0) returns, per comparison: `kind` (literal_comparison, simile, metaphor,
extended_metaphor, cultural_reference, nonsensical), `tenor`, `vehicle`, `ground` (stated) or
`ground_implied`, `target_domain`, `source_domain`, `mapping` ("IDENTITY IS BURDEN"), `conventional`,
`cultural_referent`, `negated`, `construction` (like, as-as, than, copula, genitive, verbal) and `line`.
Domains come from `lyrics/mappings.js`, a hand inventory written BEFORE the evaluation set was seen,
with WordNet noun supersenses (Tsvetkov et al. 2014, ODbL, local file pinned by sha) as a fallback.
The earlier anchor detector (`detectFigurative`) only named one metaphor word.

### 12.2 Independently annotated comparison set

- `bench/figurative/eval-annotator-a.jsonl`: 180 short original texts, written and labelled by an
  independent annotator (a separate agent that saw only `GUIDELINE.md` and `domains.json`, not the
  code or the inventory). Kinds: 27 literal, 36 simile, 41 metaphor, 15 extended metaphor, 26 cultural
  (15 Houston/Texas), 20 nonsensical, 15 no comparison.
- `eval-annotator-b.jsonl`: a second annotator labelled the same 180 texts blind to A's labels.
- Split fixed by hash before scoring (`split.json`): dev 74, test 106. Fixes used dev only. The code was
  frozen (comparison.js sha `2f137089...`, mappings.js sha `a928624c...`) and scored on test ONCE.

Agreement A vs B (`bench/figurative/agreement.json`): kind kappa 0.987 (178/180), tenor+vehicle pair
151/165, domain mapping 72/92 (0.78). Kind agreement is high because A wrote texts to be clear
examples of each kind; real lyrics will be harder. The mapping labels are the least reliable part
of the gold, so mapping accuracy below has a ceiling near 0.78.

### 12.3 Results, test split (n = 106, scored once)

| measure | comparison frames | anchor-only baseline |
|---|---|---|
| kind accuracy | 0.594 | 0.292 |
| detection P / R | 1.000 / 0.800 | 1.000 / 0.620 |
| tenor+vehicle pair (n = 100) | 0.570 | 0.170 |
| tenor / vehicle | 0.590 / 0.750 | 0.230 / 0.510 |
| stated ground (n = 33) | 0.545 | 0.000 |
| mapping, right pair AND both domains (n = 55) | 0.218 | 0.000 |
| target / source domain | 0.418 / 0.382 | 0 / 0 |
| nonsensical P / R | 0.667 / 0.154 | n/a / 0 |
| cultural P / R | 0.882 / 0.938 | n/a / 0 |
| literal P / R | 0.600 / 0.563 | n/a / 0 |

By kind: cultural 15/16, metaphor 17/24, simile 12/23, literal 9/16, extended 2/8, nonsensical 2/13,
no comparison 6/6. Dev (after fixes) was kind 0.595, pair 0.646, mapping 0.297: test pair is 0.08
lower, so some dev fitting happened.

What it means:
- Finding both operands works about 6 times in 10; the vehicle is easier than the tenor (the tenor
  needs the clause subject, and there is no parser).
- Mapping accuracy is low (0.22). The hand inventory and supersense fallback name the right domain
  pair about 2 times in 10. Any generator or metric that relies on these mappings inherits this.
- Nonsense detection fails (recall 0.15). The rule needs positive evidence of a clash; most nonsense
  in the set uses ordinary concrete vehicles ("a stapler through the Wednesday") that read as
  similes. Telling "fresh" from "nonsensical" needs world knowledge this baseline does not have.
- Main misses: 7 similes and 6 metaphors not detected (appositives "the choir, a crane", verbal
  metaphors with no noun vehicle), and extended metaphors read as single metaphors.

---

## 13. Pool-view retrieval experiments (r1-r4) and concept-first (2026-12-11)

**Status (2026-12-11, after audit): the r1-r4 conditions below are pool-view RETRIEVAL experiments. They are
NOT the semantic-scoring ablations designed in section 9: no meaning term was added to the composer's score, and
R1a (score term only) was never run. A result here says what oversampling relevant corpus phrases does under the
frozen composer; it does not say what a semantic score term would do. The section 9 design and its 9.4 gates stay
open and unchanged.**

### 13.1 What was built, and how it differs from the section 9 design

- `lyrics/compose.js` stays frozen. Section 9.2 needed a change inside the composer (score terms and
  in-loop retrieval). That was not done. Instead each R condition is a **pool view**
  (`lyrics/experiments.js`): the phrases one component marks relevant are repeated so that they make up
  25% of uniform draws (close to the planned m = 2 of slotK = 8), and the frozen `composeSubLine` runs
  on that view with the same k and seed. No score term was added (so R1a, the score-term-only variant,
  was not run; what ran is closest to R1b retrieval without its score term).
- Each component is a separate switch, and the conditions are **isolated**, not only cumulative:
  `r1-theme`, `r2-entity`, `r3-relation`, `r4-figurative`, plus `r234-referential` (grounding without
  theme retrieval) and `r1234-all`. R4 fires on its own: it selects corpus phrases whose comparison frame
  (section 12) has a target domain or a conventional mapping that fits a brief domain. It does not need
  any theme word to match.
- Switch-off identity: with no relevant phrase the view IS the pool, and the output equals R0 exactly
  (`test/experiments.test.js`).
- **Concept-first baseline** (`lyrics/concept.js`, no corpus retrieval, no LLM): brief -> referential
  extraction -> literal clauses from relations, attributes, places, people and themes (hand grammar,
  first person, past and present tense) -> optional NEW comparisons from the conventional mapping
  inventory (`concept-map`: tenor = a brief concept, vehicle and ground from a TARGET IS SOURCE mapping)
  -> line assembly scored under the same constraints the sub-line composer uses (syllable target, rhyme
  scheme, unwanted rhymes, internal rhyme), with up to k candidates per line. A rhyme tag ("in the X",
  X a WordNet noun rhyming with the partner line) is added when the clause does not rhyme. Brief
  entities are inserted as written, so names absent from every corpus ("Alief") appear.

### 13.2 Run

`bench/runs/X1-referential-concept/` (gitignored), config hash `28173bdf...`, benchmark_version 4.0.0.
Corpus `mcflow-train` (95 songs, 5,227 lines; pool 14,200 phrases), 50 briefs (30 form + 20 meaning),
10 seeds, k = 64, content policy off. Every condition shares corpus, briefs, seeds and k. 4,550 runs,
0 errors. Reference: the fixed LLM cohort (`ref:llm-cohort`, one song per brief, static).

Compute: candidate evaluations per song are matched (R0 751, R conditions 747-750, concept 753).
Wall time per song: R0 107 ms, R conditions 109-132 ms, concept-first 303 ms (one core, Node 22). The
LLM reference cost is not measured here (static file; its generation ran on a remote service).

### 13.3 Automatic results

Meaning metrics use the 20 meaning briefs (the test split of the hand gold) and the GOLD lists, not the
extractor's output. Paired difference vs R0 (subline), 95% bootstrap interval over prompts.

| system | gold theme cov | gold relation co-occ | kw cov v2 | structure score | exact syllables diff | end rhyme | distinctive 4-gram copy | substantial copy |
|---|---|---|---|---|---|---|---|---|
| R0 subline | 0.068 | 0.002 | 0.070 | 90.6 | | 0.681 | 0.249 | 0.012 |
| r1-theme | 0.433 (+0.364 [0.312, 0.414]) | 0.062 | 0.316 | 90.5 (-0.03 [-0.87, 0.81]) | -0.035 [-0.057, -0.013] | 0.703 | 0.252 | 0.009 |
| r2-entity | 0.327 (+0.259) | 0.040 | 0.302 | 90.5 | -0.016 [-0.034, 0.001] | 0.697 | 0.251 | 0.008 |
| r3-relation | 0.161 (+0.093) | 0.055 | 0.100 | 90.5 | +0.004 | 0.691 | 0.248 | 0.010 |
| r4-figurative | 0.069 (+0.001 [-0.017, 0.020]) | 0.000 | 0.076 | 90.5 | -0.018 | 0.689 | 0.258 (+0.009*) | 0.008 |
| r234-referential | 0.259 (+0.190) | 0.022 | 0.241 | 90.2 | -0.026 [-0.048, -0.006] | 0.694 | 0.253 | 0.009 |
| r1234-all | 0.326 (+0.258) | 0.030 | 0.280 | 90.3 | -0.027 [-0.049, -0.006] | 0.695 | 0.248 | 0.011 |
| concept | 0.951 (+0.883) | 0.757 | 0.634 | 92.5 (+1.90 [0.56, 3.27]) | -0.204 [-0.270, -0.133] | 0.874 | 0.000 | 0.000 |
| concept-map | 0.934 (+0.866) | 0.690 | 0.598 | 92.0 (+1.48 [0.08, 2.88]) | -0.124 [-0.194, -0.057] | 0.834 | 0.000 | 0.000 |
| ref:llm-cohort | 0.525 | 0.103 | 0.394 | 94.0 | n/a | 0.805 | 0.003 | 0.000 |

Retrieval firing (meaning briefs, rows where the view changed the pool): r1 200/200, r2 200/200, r3
130/200 (median 1 relevant phrase: relations rarely co-occur in the corpus), r4 190/200 (median 62).

Section 9.4 criteria for R1 vs R0: (1) meaning gain met; (2) structure score met, end rhyme met, exact
syllable accuracy NOT met (point drop 0.035 > 0.03 limit); (3) copying met (verbatim 0, substantial and
4-gram copy not up); (4) humans: no votes yet; (5) switch-off identity met. **R1 is not accepted** under
the preset rules, by a narrow margin, and criterion 4 is open. R4 isolated gives no meaning gain.

Why gold coverage is not enough: it rewards repeating the brief's words. Concept-first copies the brief
into clauses and scores 0.95, above the LLM cohort (0.53), which tells the story with new specifics.
The blind judgement below is the check on that.

### 13.4 Blind judgement (one independent annotator)

Sample: seed 0, briefs meaning-01 to meaning-10, six systems, 60 songs under random codes. The
annotator (a separate agent) saw only the songs, the briefs and `bench/figurative/domains.json`, and
found comparisons itself. Files: `bench/runs/judge1/` (gitignored: holds MCFlow fragments).
Scored by `bench/experiments/judge-score.js`.

| system | on brief (0-2) | readable lines | comparisons / song | apt / strained / nonsensical | about the brief |
|---|---|---|---|---|---|
| R0 subline | 0.2 | 0.23 | 0.5 | 1 / 2 / 2 | 0.00 |
| r1-theme | 0.9 | 0.28 | 1.0 | 4 / 3 / 3 | 0.00 |
| r234-referential | 1.0 | 0.32 | 1.7 | 3 / 11 / 3 | 0.00 |
| concept | 1.0 | 0.48 | 0.0 | - | - |
| concept-map | 1.0 | 0.49 | 6.9 | 24 / 40 / 5 | 0.91 |
| ref:llm-cohort | 2.0 | 1.00 | 3.6 | 36 / 0 / 0 | 1.00 |

Conceptual mapping accuracy of the comparisons concept-map DECLARED (66 distinct lines): the judge saw
a comparison in 64; source domain agreed in 61; target domain in 29; both in 28 (0.42). Most target
disagreements are label grain (generator PERSON vs judge FAMILY; generator CITY for "barbershop" and
"church", which the judge labelled as their own kind). The mapping is applied to the wrong tenor kind
in many lines ("the bedside raised me like a mother": a place mapping on a bed).

The comparison extractor on generated lyrics (judge as gold, figurative lines): precision 0.57, recall
0.48. Lower than on the clean comparison set (section 12), so any automatic figurative metric on
lyric output is weak.

### 13.5 Generated examples (seed 0, brief meaning-01: "Growing up in Alief, leaving Houston, and realizing how much of your identity is tied to the city.")

R0 and r1-r4 output is recombined MCFlow text and is not reproduced in this committed file; it is in
`bench/runs/X1-referential-concept/examples-meaning-01.txt`. In short: R0 has no brief word; r1-theme
gets "grew up" and "grow"; r2-entity gets "Houston" twice and "city" (Houston occurs in MCFlow); no R
condition produces "Alief" (absent from the corpus) or any comparison about the brief.

concept (Verse 1):

    And my identity is tied to the city
    Yeah, tying to the city on the committee
    Yeah, I'm still from Houston, I grew up in Alief
    And I realized it late by the eve

concept-map (Verse 1):

    I can still hear Houston, Houston holds me like roots
    My identity deep as a tree on the group
    Alief is a mother, tying to the city
    Now the city is in my voice with the mickey

ref:llm-cohort (Verse 1, the fixed reference):

    Grew up off Bellaire where the pho shop met the taqueria
    Kids from Lagos, Saigon, Monterrey, all in one area
    Metro bus to Hastings, came home smelling like the heat
    Alief on my tongue before I knew it was a place

Failed examples (concept-first, seed 0):

- Rhyme tags that are nonsense or proper names: "tying to the city on the committee", "the city is in
  my voice with the mickey", "Now I owe it all to my landlord with the free", "The year on my mind in
  the arthur", "Forgiving my father on the sock".
- Morphology: "my farmer selled" (meaning-14; `sell` missing from the irregular past table).
- Wrong tenor kind for a mapping: "The bedside raised me like a mother", "the field is a teacher in the
  route", "the church is a teacher".
- Cliche and repetition: "my farmer solid as a rock", "my keeper steady as a rock", "my landlord
  powerful as a hurricane" (meaning-05, where the landlord is the antagonist). Concept-map uses only 12
  mappings across 20 briefs, 49 of 127 uses are CITY IS PERSON.
- Dates are never entities: "twenty-nine" and "thirty years" are lost (gold named-entity coverage
  0.50 on the 4 briefs that have one).
- The extractor reads "all I know is X" as a copula comparison "I is X", so its "nonsense per song"
  count for concept-first (0.36) is mostly extractor error.

### 13.6 What this says (and does not)

- Pool-view retrieval from a fixed corpus (r1-r4) moves brief words into the song at no cost to structure or
  copying, but it cannot produce a name or a comparison the corpus does not hold, and the judge rated
  its comparisons 0% about the brief. Isolated figurative retrieval (R4) does nothing for meaning.
- Concept-first gets the brief's situation partly across (judge 1.0 of 2 vs 0.2 for R0), with no
  corpus copying and higher readability than R0 (0.48 vs 0.23 of lines), and it makes NEW comparisons
  about the brief (91% about the brief vs 0% for every R condition). Most are strained (58%), and only
  0.42 carry the mapping the generator declared. It is far below the LLM reference on every human-read
  measure.
- So the alternative is **promising enough for one more controlled step**, not for replacing the
  composer. The next step is the rhyme tag and morphology faults on dev briefs only, then a focused
  blind round (section 13.7).

### 13.7 Human preference

Blind round 2 is built, not rated: `bench/runs/blind-round2/`, round id `round2-2026-12-11`, the six
systems (subline, r1-theme, r234-referential, concept, concept-map, ref:llm-cohort), 90 pairs + 9
flipped repeats, 6 pairs per system pair. `blind.html` sha256 `2f1570cb...`, `blind-key.json`
`9bbb2143...`. Six pairs per comparison is a pilot; criterion 4 needs at least 60 pairs per key
comparison (concept-map vs concept, concept-map vs R0, r1-theme vs R0), which is a separate round.

### 13.8 Limitations of these results

- **Circularity.** The gold lists, the referential extractor, the mapping inventory and the concept
  generator come from the same author. Gold coverage therefore favours concept-first, which reads the
  brief with that extractor. The blind judgement is the check, and it has one annotator.
- **The judge is an LLM agent**, likely of the same family as the LLM reference, so its ratings of the
  reference may be inflated (self-preference). Human raters are required before any claim about the
  reference gap.
- 10 briefs, seed 0 only, in the judged sample: wide uncertainty, no intervals given.
- The hand grammar is English, first person, a fixed set of frames. Its fluency ceiling is low by
  design; a fair concept-first system needs a better realiser before a strong conclusion either way.
- R conditions are pool views, not the in-composer design of 9.2. A score-term variant may behave
  differently.
- The LLM reference has no matched compute or seeds; it is a reference point, not a matched baseline.
