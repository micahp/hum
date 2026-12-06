// Layer 2 — rhyme. Rhyme is graded, not binary (after Hirjee & Brown, 2009–2010):
// two syllables rhyme to the degree that their vowels and the consonants after
// them sound alike. Scores are in [0, 1]:
//   ≥ 0.95 perfect (identical from the stressed vowel on) · ≥ 0.80 near · ≥ 0.70 slant
//   · ≥ 0.55 with the same stressed vowel: assonance · below that, not a rhyme.
//
// Hirjee & Brown learned their phoneme-pair scores as log-odds from aligned rap
// verses. We have no licensed corpus yet, so these similarities are hand-set
// from phonetic features. `RHYME_WEIGHTS` and the tables below are the knobs to
// re-fit once annotated data exists (see `lyrics/cli.js profile`).
import { wordInfo, frequencyRank, cmuDictionary, syllabify, isVowel } from './phonetics.js';

export const RHYME_WEIGHTS = { tail: 0.45, tailNonFinal: 0.3, stressMismatch: 0.08, identity: 0.3, inexact: 0.95 };
export const THRESHOLDS = { perfect: 0.95, near: 0.8, rhyme: 0.7, assonance: 0.55, multiUnit: 0.6 };

// ---------- Vowel similarity ----------

const VOWEL_SIM = {};
function setSim(a, b, v) { VOWEL_SIM[`${a} ${b}`] = v; VOWEL_SIM[`${b} ${a}`] = v; }
[
    ['IY', 'IH', 0.6], ['IH', 'EH', 0.5], ['EH', 'AE', 0.6], ['EY', 'EH', 0.55], ['EY', 'IY', 0.4],
    ['AE', 'AA', 0.5], ['AA', 'AO', 0.7], ['AO', 'OW', 0.5], ['OW', 'UW', 0.4], ['UH', 'UW', 0.6],
    ['UH', 'AH', 0.55], ['AH', 'AA', 0.5], ['AH', 'EH', 0.45], ['AH', 'IH', 0.45], ['ER', 'AH', 0.45],
    ['AY', 'AA', 0.35], ['AY', 'AE', 0.3], ['AW', 'AA', 0.35], ['AW', 'OW', 0.3], ['OY', 'AO', 0.4],
    ['AH', 'AO', 0.45], ['IH', 'UH', 0.3], ['EY', 'AY', 0.3], ['IY', 'EY', 0.4],
].forEach(([a, b, v]) => setSim(a, b, v));
const REDUCED = new Set(['AH', 'IH', 'ER', 'UH']);

export function vowelSim(a, b, stressA = 1, stressB = 1) {
    if (a === b) return 1;
    // Unstressed schwa-like vowels are nearly interchangeable when sung.
    if (stressA === 0 && stressB === 0 && REDUCED.has(a) && REDUCED.has(b)) return 0.85;
    return VOWEL_SIM[`${a} ${b}`] || 0;
}

// ---------- Consonant similarity ----------

const C = {
    P: ['bilabial', 'stop', 0], B: ['bilabial', 'stop', 1], M: ['bilabial', 'nasal', 1],
    F: ['labiodental', 'fric', 0], V: ['labiodental', 'fric', 1],
    TH: ['dental', 'fric', 0], DH: ['dental', 'fric', 1],
    T: ['alveolar', 'stop', 0], D: ['alveolar', 'stop', 1], S: ['alveolar', 'fric', 0], Z: ['alveolar', 'fric', 1],
    N: ['alveolar', 'nasal', 1], L: ['alveolar', 'liquid', 1], R: ['postalveolar', 'liquid', 1],
    SH: ['postalveolar', 'fric', 0], ZH: ['postalveolar', 'fric', 1], CH: ['postalveolar', 'affric', 0], JH: ['postalveolar', 'affric', 1],
    Y: ['palatal', 'glide', 1], W: ['bilabial', 'glide', 1],
    K: ['velar', 'stop', 0], G: ['velar', 'stop', 1], NG: ['velar', 'nasal', 1], HH: ['glottal', 'fric', 0],
};

export function consonantSim(a, b) {
    if (a === b) return 1;
    const x = C[a];
    const y = C[b];
    if (!x || !y) return 0;
    if (x[1] === y[1] && x[0] === y[0]) return 0.85;                       // voicing pair: T/D, S/Z, SH/ZH
    if (x[1] === 'nasal' && y[1] === 'nasal') return 0.75;                 // M/N/NG
    if (x[1] === y[1] && (x[1] === 'stop' || x[1] === 'fric')) return 0.55; // same manner: P/T/K, F/S/TH
    if ([x[1], y[1]].sort().join() === 'affric,fric' && x[0] === y[0]) return 0.6; // CH/SH
    if ([x[1], y[1]].sort().join() === 'affric,stop') return 0.45;        // CH/T
    if (x[1] === 'liquid' && y[1] === 'liquid') return 0.4;               // L/R
    return 0.15;
}

// Final S/Z/T/D are often inflections ("dream"/"seems", "time"/"climbed") and cost little to drop.
const LIGHT = new Set(['S', 'Z', 'T', 'D']);

/** Similarity of two consonant clusters via weighted alignment (edit distance). */
export function clusterSim(a, b) {
    if (!a.length && !b.length) return 1;
    const n = a.length;
    const m = b.length;
    const gap = (p, atEnd) => (atEnd && LIGHT.has(p) ? 0.25 : 0.6);
    const d = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 1; i <= n; i++) d[i][0] = d[i - 1][0] + gap(a[i - 1], i === n);
    for (let j = 1; j <= m; j++) d[0][j] = d[0][j - 1] + gap(b[j - 1], j === m);
    for (let i = 1; i <= n; i++) {
        for (let j = 1; j <= m; j++) {
            d[i][j] = Math.min(
                d[i - 1][j - 1] + (1 - consonantSim(a[i - 1], b[j - 1])),
                d[i - 1][j] + gap(a[i - 1], i === n),
                d[i][j - 1] + gap(b[j - 1], j === m),
            );
        }
    }
    return Math.max(0, 1 - d[n][m] / Math.max(n, m));
}

// ---------- Syllable and word scores ----------

/** Score two rhyme units (vowel + following consonants). `final` = last syllable of the rhyme. */
export function unitScore(x, y, { final = true } = {}) {
    const wt = final ? RHYME_WEIGHTS.tail : RHYME_WEIGHTS.tailNonFinal;
    const v = vowelSim(x.vowel, y.vowel, x.stress, y.stress);
    let s = (1 - wt) * v + wt * clusterSim(x.tail, y.tail);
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
export function wordRhyme(a, b, { primaryOnly = false } = {}) {
    const A = typeof a === 'string' ? wordInfo(a) : a;
    const B = typeof b === 'string' ? wordInfo(b) : b;
    if (!A || !B) return { score: 0, kind: 'none' };
    if (A.word === B.word) return { score: 0, kind: 'repetition' };
    let best = { score: 0, kind: 'none' };
    // Try every pronunciation pair (e.g. "read" as R IY D or R EH D).
    const n = primaryOnly ? 1 : 3;
    for (const pa of A.variants.slice(0, n)) {
        for (const pb of B.variants.slice(0, n)) {
            const ia = pa === A.phones ? A : { ...A, ...reinfo(pa) };
            const ib = pb === B.phones ? B : { ...B, ...reinfo(pb) };
            const r = scoreTails(ia, ib);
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

function scoreTails(A, B) {
    const ta = rhymeTail(A);
    const tb = rhymeTail(B);
    const len = Math.max(ta.length, tb.length);
    if (!len) return { score: 0, kind: 'none' };
    let total = 0;
    for (let k = 1; k <= len; k++) {
        const x = ta[ta.length - k];
        const y = tb[tb.length - k];
        total += x && y ? unitScore(x, y, { final: k === 1 }) : 0.3; // an extra unmatched syllable ("fire"/"higher" vs "fire"/"hire")
    }
    let score = total / len;
    // Perfect means identical sounds from the stressed vowel on; anything else tops out at "near".
    const key = (t) => t.map((u) => `${u.vowel} ${u.tail.join(' ')}`).join(' | ');
    const exact = key(ta) === key(tb);
    if (!exact) score *= RHYME_WEIGHTS.inexact;
    const onsetA = A.syllables[A.lastStressed].onset.join(' ');
    const onsetB = B.syllables[B.lastStressed].onset.join(' ');
    const identity = exact && onsetA === onsetB;
    if (identity) score -= RHYME_WEIGHTS.identity;
    let kind = identity ? 'identity' : classify(score);
    if (kind === 'none' && score >= THRESHOLDS.assonance && ta.at(0)?.vowel === tb.at(0)?.vowel) kind = 'assonance';
    return { score: round(score), kind, syllables: len };
}

const round = (x) => Math.round(x * 1000) / 1000;

// ---------- Rhyme suggestions ----------

let INDEX = null;
// Never offered as suggestions (slurs and sexual insults). Users can still write
// whatever they like; the helper just won't volunteer these.
const NEVER_SUGGEST = new Set(['whore', 'whores', 'slut', 'sluts', 'fag', 'fags', 'faggot', 'dyke', 'tranny', 'retard', 'retarded', 'spic', 'chink', 'kike', 'gook', 'wetback', 'nigger', 'niggers', 'coon', 'coons', 'cunt', 'twat', 'hoe', 'hoes', 'skank']);
const SUGGEST_POOL = 40000; // most frequent spoken-English words that CMUdict knows

function buildIndex() {
    INDEX = new Map();
    const seen = new Set();
    for (const word of Object.keys(cmuDictionary)) {
        if (word.includes('(') || !/^[a-z']+$/.test(word) || seen.has(word)) continue;
        if (frequencyRank(word) > SUGGEST_POOL) continue;
        seen.add(word);
        const info = wordInfo(word);
        if (!info) continue;
        const v = info.syllables[info.lastStressed]?.vowel;
        if (!v) continue;
        if (!INDEX.has(v)) INDEX.set(v, []);
        INDEX.get(v).push(info);
    }
}

/**
 * Rhymes for a word, best first: perfect rhymes, then near and slant, each
 * ordered by how common the word is. Optionally filter by syllable count.
 */
export function suggestRhymes(word, { limit = 24, minScore = THRESHOLDS.rhyme, syllables } = {}) {
    const target = wordInfo(word);
    if (!target) return [];
    if (!INDEX) buildIndex();
    const v = target.syllables[target.lastStressed].vowel;
    const buckets = [...INDEX.keys()].filter((k) => vowelSim(v, k) >= 0.55);
    const out = [];
    for (const k of buckets) {
        for (const cand of INDEX.get(k)) {
            if (cand.word === target.word || cand.word.startsWith(target.word) && cand.word.length - target.word.length <= 2) continue;
            if (syllables && cand.syllables.length !== syllables) continue;
            if (cand.word.length < 2 || cand.source !== 'cmu' || cand.isFunction || NEVER_SUGGEST.has(cand.word)) continue;
            const r = wordRhyme(target, cand, { primaryOnly: true });
            if (r.score >= minScore && r.kind !== 'identity') out.push({ word: cand.word, score: r.score, kind: r.kind, syllables: cand.syllables.length, rank: cand.rank });
        }
    }
    const tier = (k) => ({ perfect: 0, near: 1, slant: 2 }[k] ?? 3);
    out.sort((a, b) => tier(a.kind) - tier(b.kind) || a.rank - b.rank);
    return out.slice(0, limit);
}

export { isVowel };
