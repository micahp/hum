// Realize ONE comparison frame { tenor, vehicle, ground, correspondences } as one bar, optionally under
// phonological constraints { rhyme_anchor, syllables: [min, max] }. Four variants, switchable:
//
//   legacy   the concept-first realizer of lyrics/concept.js v1.0.0 (its clause templates, its
//            rule-only morphology and "a"/"my" rendering, raw ground pasted into the clause, and
//            arbitrary rhyme suffixes "in/on/with/by the X" when a rhyme is required)
//   notags   legacy without the arbitrary rhyme suffixes
//   morph    notags + corrected morphology and grammar: WordNet irregular forms, agreement, articles
//            and mass nouns (lyrics/morph.js), and clause templates that fit the ground's phrase type
//            (adjective, verb phrase without subject, or a full clause/noun phrase after a comma)
//   compat   morph + semantic compatibility: a rhyme-bearing addition is allowed only if it is related
//            to the frame in WordNet (shares a gloss/synonym/hypernym word with tenor, vehicle or ground),
//            or is a property the simile harvest attests for the vehicle; unrelated rhyme words are refused.
//            NOTE (audit A6): relatedness does not license the word grammatically; the ", a X" addition is
//            a detached tag. Kept as the dev1 condition, not as a grammatical realization.
//   licensed morph + rhyme only inside a licensed role: no addition at all; the clause-final word may be
//            replaced by a WordNet synonym of it (same part of speech, shared synset among its first three
//            senses, uninflected base form, single word), so the rhyme word keeps that word's grammatical
//            role and meaning. "morph" is the matched no-detached-tag baseline for this ablation.
//
// Candidates are enumerated deterministically, scored, and the best is kept; at most k are evaluated.
// Nothing here is a phrase inventory: the content words come from the frame, WordNet or the harvest.
import { wordInfo, frequencyRank } from './phonetics.js';
import { wordRhyme, suggestRhymes, THRESHOLDS } from './rhyme.js';
import { tagTokens, tokenize, HAND_LEXICON, lemmatize } from './referential.js';
import { makeMorph } from './morph.js';
import { a as legacyA, s3 as legacyS3 } from './concept.js';
import { mulberry32, hashSeed } from './compose.js';

export const REALIZE_VERSION = '1.0.0';
export const VARIANTS = ['legacy', 'notags', 'morph', 'compat', 'licensed'];
const FILLERS = [['', 0], ['yeah, ', 1], ['now ', 1], ['and ', 1], ['still, ', 1], ['see, ', 1], ['and now ', 2]];
const TAG_PREPS = ['in the', 'on the', 'with the', 'by the'];
const STOP = new Set('a an the of to in on at by for with and or but is are was be been it its that this who which what when while as like than from into one ones'.split(' '));

const words = (s) => String(s).toLowerCase().match(/[a-z']+/g) || [];
export function syllables(text) {
    let n = 0;
    for (const w of words(text)) n += wordInfo(w)?.syllables.length || Math.max(1, (w.match(/[aeiouy]+/g) || []).length);
    return n;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Vowel nuclei from the last primary stress of the anchor phrase to its end. */
function tailVowels(text) {
    const syl = [];
    for (const w of words(text)) {
        const info = wordInfo(w);
        if (!info) return null;
        for (const s of info.syllables) syl.push({ v: s.vowel, stress: s.stress, fn: info.isFunction });
    }
    let i = syl.length - 1;
    while (i > 0 && !(syl[i].stress === 1 && !syl[i].fn)) i--;
    return syl.slice(i).map((s) => s.v);
}
/** End-rhyme of a line against the anchor: last-word rhyme score and multisyllabic vowel match. */
export function rhymeAgainst(line, anchor) {
    const lw = words(line).at(-1);
    const aw = words(anchor).at(-1);
    if (!lw || !aw) return { score: 0, multi: 0, ok: false };
    const li = wordInfo(lw);
    const ai = wordInfo(aw);
    const score = lw === aw ? 0 : li && ai ? wordRhyme(li, ai).score : 0;
    const at = tailVowels(anchor);
    const lineWords = words(line);
    let multi = 0;
    if (at && at.length) {
        const lt = [];
        for (let j = lineWords.length - 1; j >= 0 && lt.length < at.length; j--) {
            const info = wordInfo(lineWords[j]);
            if (!info) break;
            const vs = info.syllables.map((s) => s.vowel);
            lt.unshift(...vs);
        }
        const tail = lt.slice(-at.length);
        multi = tail.length === at.length ? at.filter((v, i) => v === tail[i]).length / at.length : 0;
    }
    return { score, multi, ok: score >= THRESHOLDS.rhyme && multi >= 0.99 };
}

function groundType(ground) {
    if (!ground) return 'none';
    const t = tagTokens(tokenize(ground));
    if (!t.length) return 'none';
    const hasVerb = t.some((x) => x.tag === 'VERB' || x.tag === 'AUX');
    if (t.every((x) => ['ADJ', 'CONJ', 'ADV'].includes(x.tag)) || (t.length <= 3 && t[0].tag === 'ADJ' && !hasVerb)) return 'adj';
    // a gerund-led ground ("digging destroys the site", "paying to reach your bed") follows a comma
    if (/ing$/.test(t[0].lower) && t.length >= 2) return 'clause';
    if (t[0].tag === 'VERB') return 'vp';
    return 'clause';
}

/** Words semantically tied to the frame: WordNet synonyms, hypernyms, gloss words; harvest properties. */
export function relatedBag(frame, { wn = null, similes = null } = {}) {
    const bag = new Set();
    const addText = (s) => { for (const w of words(s)) if (!STOP.has(w) && w.length > 2) { bag.add(w); bag.add(lemmatize(w)); } };
    for (const x of [frame.tenor, frame.vehicle, frame.ground, ...(frame.correspondences || []).flat()]) if (x) addText(x);
    if (wn) {
        for (const term of [frame.tenor, frame.vehicle]) {
            const cands = [term, String(term).split(' ').at(-1)];
            for (const c of cands) for (const s of wn.synsets(c, 'noun').slice(0, 2)) {
                for (const w of s.words) addText(w.replace(/_/g, ' '));
                addText(s.gloss.split(';')[0]);
                for (const h of wn.hypernyms(s)) for (const w of h.words) addText(w.replace(/_/g, ' '));
            }
        }
    }
    if (similes) {
        const v = String(frame.vehicle).split(' ').at(-1);
        for (const p of Object.keys(similes.byVehicle[lemmatize(v)] || similes.byVehicle[v] || {})) if (!p.startsWith('~')) bag.add(p);
    }
    return bag;
}

const WN_TAG = { noun: 'NOUN', verb: 'VERB', adj: 'ADJ' };
/**
 * Is "to" licensed in the slot of "from"? Only as a WordNet synonym: same part of speech, a shared synset
 * among the first three senses of "from", both single uninflected words. Returns the licence or null.
 * Semantic relatedness alone (gloss, hypernym, simile property) never licenses a word here.
 */
export function licensedSynonym(wn, from, to) {
    if (!wn || !from || !to) return null;
    const f = String(from).toLowerCase();
    const t = String(to).toLowerCase();
    if (f === t || !/^[a-z]+$/.test(t)) return null;
    for (const pos of ['noun', 'verb', 'adj']) {
        const lemma = lemmatize(f, WN_TAG[pos]) || f;
        if (lemma !== f) continue; // inflected slot: a base-form synonym would break agreement
        for (const s of wn.synsets(f, pos).slice(0, 3)) if (s.words.includes(t)) return { from: f, to: t, pos, synset: s.offset };
    }
    return null;
}
/** Clause variants whose final word is replaced by a licensed synonym that rhymes with the anchor. */
function licensedVariants(base, anchor, wn) {
    const out = [];
    for (const c of base) {
        const m = c.match(/([A-Za-z]+)$/);
        if (!m) continue;
        const last = m[1].toLowerCase();
        const syns = new Set();
        for (const pos of ['noun', 'verb', 'adj']) for (const s of wn.synsets(last, pos).slice(0, 3)) for (const w of s.words) syns.add(w);
        for (const w of syns) {
            const lic = licensedSynonym(wn, last, w);
            if (!lic) continue;
            const text = c.slice(0, m.index) + w;
            if (rhymeAgainst(text, anchor).score >= THRESHOLDS.rhyme) out.push({ text, sub: lic });
        }
    }
    return out;
}

function legacyRender(t) {
    // concept.js v1.0.0: an abstract hand-lexicon noun gets "my", a person/kin noun "my", else "the"
    const head = String(t).split(' ').at(-1);
    if (HAND_LEXICON.nounType(head) === 'PERSON' || HAND_LEXICON.abstractness(head) === 1) return `my ${t}`;
    return `the ${t}`;
}

/** Clause candidates (before fillers and rhyme additions). */
function clauses(frame, variant, morph) {
    const out = [];
    const { tenor, vehicle } = frame;
    const g = frame.ground ? String(frame.ground).trim() : null;
    if (variant === 'legacy' || variant === 'notags') {
        // concept.js comparisonClauses, verbatim logic: the ground is pasted raw
        const T = legacyRender(tenor);
        const V = legacyA(vehicle);
        if (g) {
            if (/ed$/.test(g)) out.push(`${T} ${g} me like ${V}`);
            else if (/s$/.test(g)) { out.push(`${T} ${g} like ${V}`); out.push(`${T} ${g} me like ${V}`); }
            else out.push(`${T} ${g} as ${V}`);
        }
        out.push(`${T} is ${V}`);
        return out;
    }
    // morph / compat: grammar fitted to the ground's phrase type
    const DET = /^(a|an|the|my|your|his|her|their|our|its|this|that|these|those)\s/i;
    const T = DET.test(tenor) || /^[a-z]+ing\b/.test(tenor) || morph.isMass(tenor) || morph.isPlural(tenor) || /^[A-Z]/.test(tenor) ? tenor : `the ${tenor}`;
    const be = morph.be(tenor);
    const V = morph.article(vehicle);
    const type = groundType(g);
    if (type === 'adj') { out.push(`${T} ${be} ${g} like ${V}`); out.push(`like ${V}, ${T} ${be} ${g}`); }
    if (type === 'vp') {
        const toks = g.split(' ');
        const v0 = lemmatize(toks[0].toLowerCase(), 'VERB') || toks[0];
        const verb = morph.isPlural(tenor) ? v0 : morph.s3(v0);
        out.push(`${T} ${verb} ${toks.slice(1).join(' ')} like ${V}`.replace(/\s+/g, ' '));
        out.push(`like ${V}, ${T} ${verb} ${toks.slice(1).join(' ')}`.replace(/\s+/g, ' ').trim());
    }
    if (type === 'clause') { out.push(`${T} ${be} ${V}, ${g}`); out.push(`${T} ${be} like ${V}: ${g}`); }
    out.push(`${T} ${be} ${V}`);
    for (const [ve, te] of frame.correspondences || []) {
        if (words(ve).length <= 4 && words(te).length <= 4) out.push(`${te} ${morph.be(te)} ${DET.test(ve) ? ve : `the ${ve}`}`);
    }
    return out.map((c) => c.replace(/\s+,/g, ','));
}

/**
 * @returns {{ text, candidates_evaluated, ms, rhyme, syllables, used }}
 */
export function realize(frame, { variant = 'morph', constraints = null, k = 64, seed = 1, wn = null, similes = null } = {}) {
    const t0 = Date.now();
    if (!VARIANTS.includes(variant)) throw new Error(`unknown variant ${variant}`);
    const morph = makeMorph(variant === 'legacy' || variant === 'notags' ? null : wn);
    const rand = mulberry32(seed ?? hashSeed(`${frame.tenor}|${frame.vehicle}`));
    const base = clauses(frame, variant, morph);
    const subs = new Map();
    if (variant === 'licensed' && constraints?.rhyme_anchor && wn) {
        for (const v of licensedVariants(base, constraints.rhyme_anchor, wn)) if (!base.includes(v.text)) { base.push(v.text); subs.set(v.text, v.sub); }
    }
    // a second clause (correspondence or alternative) may be joined to reach the syllable window
    const pairs = [];
    for (const c1 of base) { pairs.push([c1]); for (const c2 of base) if (c2 !== c1 && !c2.startsWith(c1.split(' ')[0] + ' ' + c1.split(' ')[1])) pairs.push([c1, c2]); }
    // rhyme additions
    let additions = [''];
    if (constraints?.rhyme_anchor) {
        const anchorLast = words(constraints.rhyme_anchor).at(-1);
        const rhymes = suggestRhymes(anchorLast, { limit: 80 }).map((x) => x.word || x).filter((w) => /^[a-z]+$/.test(w) && w !== anchorLast && frequencyRank(w) <= 20000);
        if (variant === 'legacy') {
            additions = ['', ...rhymes.filter((w) => HAND_LEXICON.canBeNoun(w) || !HAND_LEXICON.canBeVerb(w)).slice(0, 12).flatMap((w) => TAG_PREPS.map((p) => ` ${p} ${w}`))];
        } else if (variant === 'compat') {
            const bag = relatedBag(frame, { wn, similes });
            const related = rhymes.filter((w) => bag.has(w) || bag.has(lemmatize(w)));
            additions = ['', ...related.filter((w) => wn?.has(w, 'noun')).slice(0, 8).map((w) => `, ${morph.article(w)}`)];
        }
    }
    const cands = [];
    for (const p of pairs) for (const ad of additions) for (const [f] of FILLERS) cands.push({ p, ad, f });
    // deterministic shuffle, then evaluate at most k (unconstrained: canonical order, first k)
    if (constraints) for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [cands[i], cands[j]] = [cands[j], cands[i]]; }
    let best = null;
    let evaluated = 0;
    for (const c of cands.slice(0, Math.max(k, 1) * (constraints ? 1 : 0) || cands.length)) {
        const body = c.p.join(', ') + c.ad;
        const text = cap(`${c.f}${body}`);
        evaluated++;
        const syl = syllables(text);
        let s = 0;
        let rh = null;
        if (constraints) {
            const [lo, hi] = constraints.syllables || [0, 99];
            s -= syl < lo ? 0.5 * (lo - syl) : syl > hi ? 0.5 * (syl - hi) : -1.5;
            if (constraints.rhyme_anchor) { rh = rhymeAgainst(text, constraints.rhyme_anchor); s += rh.ok ? 4 : 2 * rh.score + 2 * rh.multi - 1.5; }
            s -= 0.4 * c.f.split(' ').filter(Boolean).length;
            s -= c.p.length > 1 ? 0.3 : 0;
        } else {
            // unconstrained: one clause, no filler, prefer the clause that states the ground
            if (c.f || c.p.length > 1 || c.ad) continue;
            const lw = body.toLowerCase();
            s = (frame.ground && lw.includes(String(frame.ground).toLowerCase().split(' ')[0]) ? 1 : 0)
                + (lw.includes(String(frame.tenor).toLowerCase().split(' ').at(-1)) && lw.includes(String(frame.vehicle).toLowerCase().split(' ').at(-1)) ? 1 : 0) - 0.01 * syl;
        }
        if (!best || s > best.s) best = { s, text, syl, rh, used: c };
    }
    return {
        text: best?.text ?? null,
        candidates_evaluated: evaluated,
        ms: Date.now() - t0,
        syllables: best?.syl ?? null,
        rhyme: best?.rh ?? (constraints?.rhyme_anchor && best ? rhymeAgainst(best.text, constraints.rhyme_anchor) : null),
        used: best ? { clauses: best.used.p.length, addition: best.used.ad || null, filler: best.used.f || null, substitution: best.used.p.map((x) => subs.get(x)).find(Boolean) ?? null } : null,
    };
}
