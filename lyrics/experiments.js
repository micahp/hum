// Experimental conditions, each independently switchable, all run against the FROZEN composer.
//
// R conditions keep lyrics/compose.js untouched. Each builds a POOL VIEW: the same phrases, with the
// phrases a component marks relevant repeated so they make up RELEVANT_SHARE of uniform draws. The
// composer, its scoring, k and the seed are unchanged, so candidate evaluations per line are equal
// to R0 (subline). With no relevant phrase the view IS the pool and the output equals R0 exactly.
//
//   r1-theme        theme lemmas of the brief (thematic retrieval)
//   r2-entity       named entities, common-noun referents and their attributes
//   r3-relation     relation head + argument (or an argument of the same type: leave + any PLACE)
//   r4-figurative   phrases holding a comparison whose tenor domain or conventional mapping fits a
//                   brief domain. Isolated: does NOT need theme retrieval to fire.
//   r234-referential  r2 + r3 + r4 (referential grounding without theme retrieval)
//   r1234-all         all four
//
// Concept-first conditions do not retrieve corpus phrases (lyrics/concept.js):
//   concept         concepts and literal propositions only
//   concept-map     plus new comparisons from conventional mappings
import { composeSubLine } from './compose.js';
import { analyzeReferential, textLemmas, HAND_LEXICON } from './referential.js';
import { extractComparisons, COMPARISON_VERSION } from './comparison.js';
import { targetDomain, conventionalMapping } from './mappings.js';
import { composeConcept, CONCEPT_VERSION } from './concept.js';

import { loadNounSupersenses } from './lexicon-files.js';

export const EXPERIMENTS_VERSION = '1.0.0';
export const RELEVANT_SHARE = 0.25;

export const EXPERIMENT_SYSTEMS = {
    'r1-theme': { kind: 'r', components: ['theme'] },
    'r2-entity': { kind: 'r', components: ['entity'] },
    'r3-relation': { kind: 'r', components: ['relation'] },
    'r4-figurative': { kind: 'r', components: ['figurative'] },
    'r234-referential': { kind: 'r', components: ['entity', 'relation', 'figurative'] },
    'r1234-all': { kind: 'r', components: ['theme', 'entity', 'relation', 'figurative'] },
    concept: { kind: 'concept', mappings: false },
    'concept-map': { kind: 'concept', mappings: true },
};

/** Load inputs the selected systems need; returns what the manifest must pin. */
export function prepareExperiments({ systems = [], root }) {
    const needSS = systems.some((s) => ['r4-figurative', 'r234-referential', 'r1234-all', 'concept', 'concept-map'].includes(s));
    const ss = needSS ? loadNounSupersenses(root) : null;
    return {
        supersenses: ss?.map || null,
        manifest: {
            relevant_share: RELEVANT_SHARE,
            comparison_version: COMPARISON_VERSION,
            concept_version: CONCEPT_VERSION,
            noun_supersenses: ss ? { file: ss.file, sha256: ss.sha256 } : null,
        },
    };
}

// ---------- brief analysis (cached per prompt) ----------
const briefCache = new Map();
export function briefConcepts(prompt) {
    if (briefCache.has(prompt)) return briefCache.get(prompt);
    const r = analyzeReferential(prompt);
    const themes = new Set(r.themes.filter((t) => t.tag !== 'PROPN').map((t) => t.lemma));
    const named = r.named.map((n) => n.lemma);
    const referents = r.referents.map((x) => x.head);
    const attributes = r.attributes.flatMap((a) => [a.attribute]);
    const relations = r.relations.filter((x) => x.pred !== 'coref');
    const domains = new Set([...r.themes.map((t) => targetDomain(t.lemma, HAND_LEXICON.nounType(t.lemma))), ...referents.map((x) => targetDomain(x, HAND_LEXICON.nounType(x))), ...(named.length ? ['CITY'] : [])].filter(Boolean));
    const out = { r, themes, named, referents, attributes, relations, domains };
    briefCache.set(prompt, out);
    return out;
}

// ---------- per-phrase features (cached per pool) ----------
const phraseCache = new WeakMap();
function phraseFeatures(pool, ss) {
    if (phraseCache.has(pool)) return phraseCache.get(pool);
    const feats = pool.phrases.map((p) => {
        const lemmas = textLemmas(p.text);
        const cmp = extractComparisons(p.text, { supersenses: ss }).main;
        return { lemmas, low: p.text.toLowerCase(), cmp: cmp && ['simile', 'metaphor', 'extended_metaphor', 'cultural_reference'].includes(cmp.kind) ? cmp : null };
    });
    phraseCache.set(pool, feats);
    return feats;
}

const RELEVANCE = {
    theme: (f, b) => [...b.themes].some((t) => f.lemmas.has(t)),
    entity: (f, b) => b.named.some((n) => new RegExp(`\\b${n}\\b`).test(f.low)) || b.referents.some((x) => f.lemmas.has(x)) || b.attributes.some((a) => f.lemmas.has(a)),
    relation: (f, b) => b.relations.some((rel) => f.lemmas.has(rel.head)
        && (f.lemmas.has(rel.arg) || [...f.lemmas].some((w) => w !== rel.head && HAND_LEXICON.nounType(w) && HAND_LEXICON.nounType(w) === HAND_LEXICON.nounType(rel.arg)))),
    figurative: (f, b) => Boolean(f.cmp && (b.domains.has(f.cmp.target_domain) || [...b.domains].some((d) => conventionalMapping(d, f.cmp.source_domain)))),
};

/** Pool view with relevant phrases at RELEVANT_SHARE of uniform draws; the pool itself when none. */
export function poolView(pool, brief, components, { supersenses = null, share = RELEVANT_SHARE } = {}) {
    const b = briefConcepts(brief.prompt || '');
    const feats = phraseFeatures(pool, supersenses);
    const relevant = pool.phrases.filter((_, i) => components.some((c) => RELEVANCE[c](feats[i], b)));
    const N = pool.phrases.length;
    const R = relevant.length;
    if (!R || R / N >= share) return { pool, relevant: R, copies: 0 };
    const copies = Math.min(200, Math.max(1, Math.round((share * N - R) / (R * (1 - share)))));
    const phrases = pool.phrases.slice();
    for (let c = 0; c < copies; c++) phrases.push(...relevant);
    return { pool: { ...pool, phrases }, relevant: R, copies };
}

export function runExperimentSystem(system, brief, { pool, k = 64, seed, inputs = {} }) {
    const spec = EXPERIMENT_SYSTEMS[system];
    if (!spec) throw new Error(`unknown experiment system ${system}`);
    if (spec.kind === 'r') {
        const t0 = Date.now();
        const v = poolView(pool, brief, spec.components, { supersenses: inputs.supersenses });
        const viewMs = Date.now() - t0;
        const res = composeSubLine(brief, { pool: v.pool, k, seed });
        res.meta = { ...res.meta, system, ms: res.meta.ms + viewMs, experiment: { components: spec.components, relevant_phrases: v.relevant, copies: v.copies, view_ms: viewMs } };
        return res;
    }
    return composeConcept(brief, { k, seed, mappings: spec.mappings, supersenses: inputs.supersenses, system });
}
