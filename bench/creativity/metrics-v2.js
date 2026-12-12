// Evaluation v2 for the C03/C08 dev pilot (audit A1, A3, A4). bench/creativity/metrics.js is the dev1
// instrument and stays unchanged so that dev1 remains reproducible; v2 builds on its per-line measures.
//
// What changed:
//   A4  operand presence is aggregated per row (tenor AND vehicle in the same line), over ALL assigned
//       rows, with no-output rows counted as failures. It is labelled a literal lexical diagnostic: it
//       rewards a word match, misses implicit references, and is not a fidelity measure.
//   A3  every rate is reported twice: unconditional (denominator = assigned rows) and conditional
//       (denominator = produced rows), with both denominators and coverage.
//   A1  the dev1 discovery score is kept as lexical_match_diag. It is not an accuracy estimate. Discovery
//       is now reported as separate measures: production, operand association, correspondence production,
//       and (from independent judgments only) analogy validity and correspondence accuracy.
import { measureLine as measureLineV1, contentLemmas, oracleBag } from './metrics.js';

export const EVAL_VERSION = '2.0.0';
export { contentLemmas, oracleBag };

/** Per-line automatic measures (dev1 measures plus the per-row literal operand conjunction). */
export function measureLine(text, f, task, opts = {}) {
    const m = measureLineV1(text, f, task, opts);
    if (!m.produced) return { produced: false, task };
    return { ...m, literal_operands_both: Boolean(m.tenor_present && m.vehicle_present), both_constraints: Boolean(m.rhyme_ok && m.syllables_in_window) };
}

const r2 = (x) => (x == null || Number.isNaN(x) ? null : +x.toFixed(2));

/**
 * Aggregate rows that were ASSIGNED (one row per family x condition x task x seed, produced or not).
 * status: 'produced' | 'no_output' | 'error' | 'unsupported'. Unsupported rows are not assigned and
 * must not be passed here.
 */
export function aggregate(rows) {
    const n = rows.length;
    const prod = rows.filter((r) => r.produced);
    const count = (pred) => prod.filter(pred).length;
    const both = count((r) => r.rhyme_ok && r.syllables_in_window);
    const out = {
        assigned: n, produced: prod.length, coverage: r2(n ? prod.length / n : null),
        no_output: rows.filter((r) => !r.produced && r.status !== 'error').length, errors: rows.filter((r) => r.status === 'error').length,
        unconditional: {}, conditional: {},
    };
    const measures = {
        rhyme_ok: (r) => r.rhyme_ok, syllables_in_window: (r) => r.syllables_in_window, both_constraints: (r) => r.rhyme_ok && r.syllables_in_window,
        literal_operands_both_diag: (r) => r.tenor_present && r.vehicle_present,
        oracle_ground_words_diag: (r) => r.oracle_ground_words > 0,
    };
    for (const [k, pred] of Object.entries(measures)) {
        const c = count(pred);
        out.unconditional[k] = r2(n ? c / n : null);
        out.conditional[k] = r2(prod.length ? c / prod.length : null);
    }
    out.both_constraints_count = both;
    const lm = prod.filter((r) => r.lm_logp_per_word != null);
    out.conditional.lm_logp_per_word = lm.length ? r2(lm.reduce((s, r) => s + r.lm_logp_per_word, 0) / lm.length) : null;
    out.ms_mean = r2(n ? rows.reduce((s, r) => s + (r.ms || 0), 0) / n : null);
    out.candidates_mean = n ? Math.round(rows.reduce((s, r) => s + (r.candidates_evaluated || 0), 0) / n) : null;
    return out;
}

/** The dev1 aggregate of operand presence, kept only to show the defect: min(tenor, vehicle) / n. */
export function dev1OperandAggregate(rows) {
    const p = rows.filter((r) => r.produced);
    return rows.length ? Math.min(p.filter((r) => r.tenor_present).length, p.filter((r) => r.vehicle_present).length) / rows.length : null;
}

// ---------------- discovery ----------------

/** dev1 discovery score: any returned ground word shares a lemma with ANY relation's vocabulary. */
export function lexicalMatchDiag(d, f) {
    if (!d) return { any: false, relations: [] };
    const words = (d.ground_words || [d.ground]).flatMap((w) => [...contentLemmas(w)]);
    const relations = f.relations.map((r, i) => {
        const bag = new Set();
        for (const x of [r.ground, ...(r.correspondences || []).flat()]) for (const w of contentLemmas(x)) bag.add(w);
        return words.some((w) => bag.has(w)) ? i : -1;
    }).filter((i) => i >= 0);
    return { any: relations.length > 0, relations };
}

/**
 * Operand association (automatic, reference-free): is each content word of the proposed ground in the
 * tenor's and in the vehicle's lexical neighbourhood (WordNet synonyms, first gloss clause, hypernyms;
 * harvested simile properties of the vehicle)? This measures ASSOCIATION, not analogy: a ground can be
 * associated with both operands and still be literal, generic or wrong.
 */
export function operandAssociation(d, f, { neighbourhood, wn, similes = null }) {
    if (!d) return null;
    const T = neighbourhood(f.tenor, wn) || new Map();
    const V = neighbourhood(f.vehicle, wn) || new Map();
    const head = String(f.vehicle).toLowerCase().split(/\s+/).at(-1);
    const props = similes?.byVehicle?.[head] || {};
    const ws = [...new Set((d.ground_words || [d.ground]).flatMap((w) => [...contentLemmas(w)]))];
    const inT = ws.filter((w) => T.has(w));
    const inV = ws.filter((w) => V.has(w) || props[w] != null);
    return { words: ws, tenor: inT.length > 0, vehicle: inV.length > 0, both: ws.some((w) => inT.includes(w) && inV.includes(w)) };
}

/** Relation categories a judge assigns to one proposed relationship (A1). */
export const RELATION_LABELS = ['valid_conventional', 'valid_novel', 'literal', 'generic', 'strained', 'unrelated'];
export const VALID_LABELS = new Set(['valid_conventional', 'valid_novel']);
export const CORRESPONDENCE_LABELS = ['correct', 'partly_correct', 'incorrect', 'none_given'];

/**
 * Discovery outcomes over ALL assigned families for one method, from independent judgments.
 *   proposals: [{ family, method, produced, correspondences: [...] }]
 *   judgments: { `${family}|${method}`: [{ judge, judge_kind: 'human'|'ai', label, correspondence }] }
 * A family with no proposal is a failure for validity and correspondence (never dropped). A proposal
 * with no judgment is reported as unjudged and is not counted as valid. Judge disagreement is reported.
 */
export function discoveryOutcomes(proposals, judgments, { judgeKind = 'human' } = {}) {
    const byMethod = {};
    for (const p of proposals) (byMethod[p.method] ??= []).push(p);
    const out = {};
    for (const [m, ps] of Object.entries(byMethod)) {
        const n = ps.length;
        let produced = 0; let judged = 0; let valid = 0; let corrGiven = 0; let corrCorrect = 0; let split = 0;
        const labels = {};
        for (const p of ps) {
            if (!p.produced) continue;
            produced++;
            if (p.correspondences?.length) corrGiven++;
            const js = (judgments[`${p.family}|${m}`] || []).filter((j) => j.judge_kind === judgeKind);
            if (!js.length) continue;
            judged++;
            const lab = js.map((j) => j.label);
            for (const l of lab) labels[l] = (labels[l] || 0) + 1;
            const v = lab.filter((l) => VALID_LABELS.has(l)).length;
            if (v * 2 > lab.length) valid++;
            if (v > 0 && v < lab.length) split++;
            const c = js.map((j) => j.correspondence);
            if (c.filter((x) => x === 'correct').length * 2 > c.length) corrCorrect++;
        }
        out[m] = {
            assigned: n, produced, production_rate: r2(produced / n), judged, unjudged: produced - judged,
            judge_kind: judgeKind,
            analogy_valid_unconditional: judged === produced ? r2(valid / n) : null,
            analogy_valid_among_judged: judged ? r2(valid / judged) : null,
            correspondences_produced: corrGiven, correspondence_correct_unconditional: judged === produced ? r2(corrCorrect / n) : null,
            judges_disagree_on_validity: split, label_counts: labels,
        };
    }
    return out;
}
