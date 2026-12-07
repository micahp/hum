// Layer 2 — rhyme: Hirjee & Brown (2009, 2010) empirical log-odds phoneme model
// + heuristic articulatory baseline for controlled ablation.
//
// Two phonological scoring modes (`opts.model`):
//   - `'learned'` (default): symmetric phoneme log2-odds substitution matrices
//     and EM-aligned coda gap penalties fitted on 95 MCFlow rap transcriptions
//     (36 training artists; 9 artists / 29 songs strictly held out), stored in
//     `phoneme_model.json` across `cmudict` and `performed` phonological spaces.
//   - `'heuristic'`: hand-set articulatory feature table (baseline for ablation).
//
// Scores in [0, 1] alongside raw Hirjee-Brown `logOdds`:
//   >= 0.95 perfect (identical from stressed vowel on) · >= 0.80 near
//   >= 0.70 slant · >= 0.55 with same stressed vowel: assonance · < 0.70 none.
import phonemeModel from './phoneme_model.json' with { type: 'json' };
import { wordInfo, frequencyRank, cmuDictionary, syllabify, isVowel } from './phonetics.js';

export const PHONEME_MODEL = phonemeModel;
export const RHYME_WEIGHTS = { tail: 0.42, tailNonFinal: 0.28, stressMismatch: 0.08, identity: 0.3, inexact: 0.95 };
export const THRESHOLDS = { perfect: 0.95, near: 0.8, rhyme: 0.7, assonance: 0.55, multiUnit: 0.6 };

// ---------- Heuristic baseline tables (preserved for ablation) ----------

const HEURISTIC_VOWEL_SIM = {};
function setSim(a, b, v) { HEURISTIC_VOWEL_SIM[`${a} ${b}`] = v; HEURISTIC_VOWEL_SIM[`${b} ${a}`] = v; }
[
    ['IY', 'IH', 0.6], ['IH', 'EH', 0.5], ['EH', 'AE', 0.6], ['EY', 'EH', 0.55], ['EY', 'IY', 0.4],
    ['AE', 'AA', 0.5], ['AA', 'AO', 0.7], ['AO', 'OW', 0.5], ['OW', 'UW', 0.4], ['UH', 'UW', 0.6],
    ['UH', 'AH', 0.55], ['AH', 'AA', 0.5], ['AH', 'EH', 0.45], ['AH', 'IH', 0.45], ['ER', 'AH', 0.45],
    ['AY', 'AA', 0.35], ['AY', 'AE', 0.3], ['AW', 'AA', 0.35], ['AW', 'OW', 0.3], ['OY', 'AO', 0.4],
    ['AH', 'AO', 0.45], ['IH', 'UH', 0.3], ['EY', 'AY', 0.3], ['IY', 'EY', 0.4],
].forEach(([a, b, v]) => setSim(a, b, v));
const REDUCED = new Set(['AH', 'IH', 'ER', 'UH']);

const HEURISTIC_C = {
    P: ['bilabial', 'stop', 0], B: ['bilabial', 'stop', 1], M: ['bilabial', 'nasal', 1],
    F: ['labiodental', 'fric', 0], V: ['labiodental', 'fric', 1],
    TH: ['dental', 'fric', 0], DH: ['dental', 'fric', 1],
    T: ['alveolar', 'stop', 0], D: ['alveolar', 'stop', 1], S: ['alveolar', 'fric', 0], Z: ['alveolar', 'fric', 1],
    N: ['alveolar', 'nasal', 1], L: ['alveolar', 'liquid', 1], R: ['postalveolar', 'liquid', 1],
    SH: ['postalveolar', 'fric', 0], ZH: ['postalveolar', 'fric', 1], CH: ['postalveolar', 'affric', 0], JH: ['postalveolar', 'affric', 1],
    Y: ['palatal', 'glide', 1], W: ['bilabial', 'glide', 1],
    K: ['velar', 'stop', 0], G: ['velar', 'stop', 1], NG: ['velar', 'nasal', 1], HH: ['glottal', 'fric', 0],
};

const LIGHT = new Set(['S', 'Z', 'T', 'D']);

function spaceData(space = 'cmudict') {
    return PHONEME_MODEL.spaces[space] || PHONEME_MODEL.spaces.cmudict;
}

// ---------- Vowel similarity & log-odds ----------

export function vowelLogOdds(a, b, stressA = 1, stressB = 1, { space = 'cmudict' } = {}) {
    const sp = spaceData(space);
    const mat = (stressA === 0 && stressB === 0) ? sp.vowelUnstressed.logOdds : sp.vowelStressed.logOdds;
    return mat[`${a} ${b}`] ?? (a === b ? 2.5 : -2.5);
}

export function vowelSim(a, b, stressA = 1, stressB = 1, { model = 'learned', space = 'cmudict' } = {}) {
    if (a === b) return 1;
    if (stressA === 0 && stressB === 0 && REDUCED.has(a) && REDUCED.has(b)) return 0.85;
    if (model === 'heuristic') {
        return HEURISTIC_VOWEL_SIM[`${a} ${b}`] || 0;
    }
    const sp = spaceData(space);
    const mat = (stressA === 0 && stressB === 0) ? sp.vowelUnstressed.sim : sp.vowelStressed.sim;
    return mat[`${a} ${b}`] ?? 0;
}

// ---------- Consonant similarity & cluster alignment ----------

export function consonantLogOdds(a, b, { space = 'cmudict' } = {}) {
    const sp = spaceData(space);
    return sp.consonant.logOdds[`${a} ${b}`] ?? (a === b ? 3.0 : -2.0);
}

export function consonantSim(a, b, { model = 'learned', space = 'cmudict' } = {}) {
    if (a === b) return 1;
    if (model === 'heuristic') {
        const x = HEURISTIC_C[a];
        const y = HEURISTIC_C[b];
        if (!x || !y) return 0;
        if (x[1] === y[1] && x[0] === y[0]) return 0.85;
        if (x[1] === 'nasal' && y[1] === 'nasal') return 0.75;
        if (x[1] === y[1] && (x[1] === 'stop' || x[1] === 'fric')) return 0.55;
        if ([x[1], y[1]].sort().join() === 'affric,fric' && x[0] === y[0]) return 0.6;
        if ([x[1], y[1]].sort().join() === 'affric,stop') return 0.45;
        if (x[1] === 'liquid' && y[1] === 'liquid') return 0.4;
        return 0.15;
    }
    const sp = spaceData(space);
    return sp.consonant.sim[`${a} ${b}`] ?? 0.1;
}

/** Similarity of two consonant clusters via weighted edit distance (data-driven indel costs in learned mode). */
export function clusterSim(a, b, { model = 'learned', space = 'cmudict' } = {}) {
    if (!a.length && !b.length) return 1;
    const n = a.length;
    const m = b.length;
    const sp = spaceData(space);
    const gap = (p, atEnd) => {
        if (model === 'heuristic') return atEnd && LIGHT.has(p) ? 0.25 : 0.6;
        const base = sp.codaGapPenalty[p] ?? 0.55;
        return atEnd && LIGHT.has(p) ? Math.min(base, 0.28) : base;
    };
    if (n === 0) {
        let cost = 0;
        for (let j = 0; j < m; j++) cost += gap(b[j], j === m - 1);
        return Math.max(0, 1 - cost / m);
    }
    if (m === 0) {
        let cost = 0;
        for (let i = 0; i < n; i++) cost += gap(a[i], i === n - 1);
        return Math.max(0, 1 - cost / n);
    }
    if (n === 1 && m === 1) {
        if (a[0] === b[0]) return 1;
        const dist = Math.min(1 - consonantSim(a[0], b[0], { model, space }), gap(a[0], true) + gap(b[0], true));
        return Math.max(0, 1 - dist);
    }
    const d = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 1; i <= n; i++) d[i][0] = d[i - 1][0] + gap(a[i - 1], i === n);
    for (let j = 1; j <= m; j++) d[0][j] = d[0][j - 1] + gap(b[j - 1], j === m);
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            d[i][j] = Math.min(
                d[i - 1][j - 1] + (1 - consonantSim(a[i - 1], b[j - 1], { model, space })),
                d[i - 1][j] + gap(a[i - 1], i === n),
                d[i][j - 1] + gap(b[j - 1], j === m),
            );
        }
    }
    return Math.max(0, 1 - d[n][m] / Math.max(n, m));
}

/** Direct Hirjee & Brown syllable rhyme log-odds score (vowel log-odds + normalized coda log-odds). */
export function syllableLogOdds(x, y, { space = 'cmudict', useCoda = false } = {}) {
    const vLO = vowelLogOdds(x.vowel, y.vowel, x.stress, y.stress, { space });
    const ca = useCoda ? (x.coda || []) : (x.tail || x.coda || []);
    const cb = useCoda ? (y.coda || []) : (y.tail || y.coda || []);
    let cLO = 0;
    if (!ca.length && !cb.length) {
        cLO = 0.8; // open-syllable rhyme bonus
    } else {
        const n = ca.length;
        const m = cb.length;
        const sp = spaceData(space);
        const gapCost = (p) => 1.6 * (sp.codaGapPenalty[p] ?? 0.55);
        const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
        for (let i = 1; i <= n; i++) dp[i][0] = dp[i - 1][0] - gapCost(ca[i - 1]);
        for (let j = 1; j <= m; j++) dp[0][j] = dp[0][j - 1] - gapCost(cb[j - 1]);
        for (let i = 1; i <= n; i++) {
            for (let j = 1; j <= m; j++) {
                dp[i][j] = Math.max(
                    dp[i - 1][j - 1] + consonantLogOdds(ca[i - 1], cb[j - 1], { space }),
                    dp[i - 1][j] - gapCost(ca[i - 1]),
                    dp[i][j - 1] - gapCost(cb[j - 1]),
                );
            }
        }
        cLO = dp[n][m] / Math.max(n, m);
    }
    const stressPen = ((x.stress > 0) !== (y.stress > 0)) ? -0.6 : 0;
    return Math.round((0.68 * vLO + 0.32 * cLO + stressPen) * 10000) / 10000;
}

// ---------- Syllable and word scores ----------

/** Score two rhyme units (vowel + following consonants) in [0, 1]. */
export function unitScore(x, y, { final = true, model = 'learned', space = 'cmudict', useCoda = false } = {}) {
    const wt = final ? RHYME_WEIGHTS.tail : RHYME_WEIGHTS.tailNonFinal;
    const v = vowelSim(x.vowel, y.vowel, x.stress, y.stress, { model, space });
    const ca = useCoda ? (x.coda || []) : (x.tail || x.coda || []);
    const cb = useCoda ? (y.coda || []) : (y.tail || y.coda || []);
    let s = (1 - wt) * v + wt * clusterSim(ca, cb, { model, space });
    if ((x.stress > 0) !== (y.stress > 0)) s -= RHYME_WEIGHTS.stressMismatch;
    return Math.max(0, Math.min(1, s));
}

/** The part of a word that rhymes: syllables from the last stressed vowel to the end. */
export function rhymeTail(info) {
    return info.syllables.slice(info.lastStressed);
}

export function classify(score) {
    if (score >= THRESHOLDS.perfect) return 'perfect';
    if (score >= THRESHOLDS.near) return 'near';
    if (score >= THRESHOLDS.rhyme) return 'slant';
    return 'none';
}

/**
 * How well two words rhyme. Compares the rhyme tails aligned from the end.
 * Same word = repetition, not rhyme. Same onset before the stressed vowel
 * ("leave"/"believe") is an identity rhyme and scores lower.
 */
export function wordRhyme(a, b, { primaryOnly = false, model = 'learned', space = 'cmudict' } = {}) {
    const A = typeof a === 'string' ? wordInfo(a) : a;
    const B = typeof b === 'string' ? wordInfo(b) : b;
    if (!A || !B) return { score: 0, logOdds: -4, kind: 'none' };
    if (A.word === B.word) return { score: 0, logOdds: -4, kind: 'repetition' };
    let best = { score: 0, logOdds: -4, kind: 'none' };
    const n = primaryOnly ? 1 : 3;
    for (const pa of A.variants.slice(0, n)) {
        for (const pb of B.variants.slice(0, n)) {
            const ia = pa === A.phones ? A : { ...A, ...reinfo(pa) };
            const ib = pb === B.phones ? B : { ...B, ...reinfo(pb) };
            const r = scoreTails(ia, ib, { model, space });
            if (r.score > best.score) best = r;
        }
    }
    return best;
}

function reinfo(phones) {
    const syllables = syllabify(phones);
    let lastStressed = -1;
    syllables.forEach((s, i) => { if (s.stress === 1) lastStressed = i; });
    if (lastStressed < 0) lastStressed = syllables.length - 1;
    return { phones, syllables, lastStressed };
}

function scoreTails(A, B, { model = 'learned', space = 'cmudict' } = {}) {
    const ta = rhymeTail(A);
    const tb = rhymeTail(B);
    const len = Math.max(ta.length, tb.length);
    if (!len) return { score: 0, logOdds: -4, kind: 'none' };
    let total = 0;
    let totalLO = 0;
    for (let k = 1; k <= len; k++) {
        const x = ta[ta.length - k];
        const y = tb[tb.length - k];
        total += x && y ? unitScore(x, y, { final: k === 1, model, space }) : 0.3;
        totalLO += x && y ? syllableLogOdds(x, y, { space }) : -1.5;
    }
    let score = total / len;
    const logOdds = round(totalLO / len);
    const key = (t) => t.map((u) => `${u.vowel} ${u.tail.join(' ')}`).join(' | ');
    const exact = key(ta) === key(tb);
    if (!exact) score *= RHYME_WEIGHTS.inexact;
    const onsetA = A.syllables[A.lastStressed].onset.join(' ');
    const onsetB = B.syllables[B.lastStressed].onset.join(' ');
    const identity = exact && onsetA === onsetB;
    if (identity) score -= RHYME_WEIGHTS.identity;
    let kind = identity ? 'identity' : classify(score);
    if (kind === 'none' && score >= THRESHOLDS.assonance && ta.at(0)?.vowel === tb.at(0)?.vowel) kind = 'assonance';
    return { score: round(score), logOdds, kind, syllables: len, model };
}

const round = (x) => Math.round(x * 1000) / 1000;

// ---------- Rhyme suggestions ----------

const INDEX_BY_MODEL = new Map();
const NEVER_SUGGEST = new Set(['whore', 'whores', 'slut', 'sluts', 'fag', 'fags', 'faggot', 'dyke', 'tranny', 'retard', 'retarded', 'spic', 'chink', 'kike', 'gook', 'wetback', 'nigger', 'niggers', 'coon', 'coons', 'cunt', 'twat', 'hoe', 'hoes', 'skank']);
const SUGGEST_POOL = 40000;

function getIndex() {
    if (INDEX_BY_MODEL.has('cmu')) return INDEX_BY_MODEL.get('cmu');
    const idx = new Map();
    const seen = new Set();
    for (const word of Object.keys(cmuDictionary)) {
        if (word.includes('(') || !/^[a-z']+$/.test(word) || seen.has(word)) continue;
        if (frequencyRank(word) > SUGGEST_POOL) continue;
        seen.add(word);
        const info = wordInfo(word);
        if (!info) continue;
        const v = info.syllables[info.lastStressed]?.vowel;
        if (!v) continue;
        if (!idx.has(v)) idx.set(v, []);
        idx.get(v).push(info);
    }
    INDEX_BY_MODEL.set('cmu', idx);
    return idx;
}

/**
 * Rhymes for a word, best first: perfect rhymes, then near and slant, each
 * ordered by spoken frequency (and rhyme score). Optionally filter by syllable count.
 */
export function suggestRhymes(word, { limit = 24, minScore = THRESHOLDS.rhyme, syllables, model = 'learned' } = {}) {
    const target = wordInfo(word);
    if (!target) return [];
    const idx = getIndex();
    const v = target.syllables[target.lastStressed].vowel;
    const buckets = [...idx.keys()].filter((k) => vowelSim(v, k, 1, 1, { model }) >= 0.45);
    const out = [];
    for (const k of buckets) {
        for (const cand of idx.get(k)) {
            if (cand.word === target.word || (cand.word.startsWith(target.word) && cand.word.length - target.word.length <= 2)) continue;
            if (syllables && cand.syllables.length !== syllables) continue;
            if (cand.word.length < 2 || cand.source !== 'cmu' || cand.isFunction || NEVER_SUGGEST.has(cand.word)) continue;
            const r = wordRhyme(target, cand, { primaryOnly: true, model });
            if (r.score >= minScore && r.kind !== 'identity') {
                out.push({ word: cand.word, score: r.score, logOdds: r.logOdds, kind: r.kind, syllables: cand.syllables.length, rank: cand.rank });
            }
        }
    }
    const tier = (k) => ({ perfect: 0, near: 1, slant: 2 }[k] ?? 3);
    out.sort((a, b) => tier(a.kind) - tier(b.kind) || a.rank - b.rank);
    return out.slice(0, limit);
}

export { isVowel };
