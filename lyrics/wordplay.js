// C04 wordplay baseline, non-LLM (Workstream B): can WordNet sense inventories and the CMU dictionary
// detect and locate a pun and name its two meanings? This is the classic knowledge-based approach:
//   - sense support: Lesk-style overlap between each sense's signature (synonyms, gloss, hypernyms)
//     and the lexical neighbourhood of the other words in the sentence, weighted by inverse frequency;
//   - a pun is two DISTINCT senses (different WordNet lexicographer files) that are BOTH supported, by
//     DIFFERENT context words (ambiguity and distinctiveness, after Kao, Levy and Goodman 2016);
//   - homophonic puns: the second meaning may belong to a sound-alike word (identical CMU phones).
// Discovery (which senses) and realization (writing a pun) are separate; this module only analyses.
import { cmuDictionary, frequencyRank } from './phonetics.js';
import { lemmatize } from './referential.js';
import { neighbourhood } from './discover.js';

export const WORDPLAY_VERSION = '1.0.0';
const STOP = new Set('a an the of to in on at by for with and or but is are was were be been being it its that this these those who which what when where while as like than from into i you he she we they me him her us them my your his our their im its not no so if just all one get got do does did have has had will would can could should up out down over about then there here very really still'.split(' '));
const words = (s) => String(s).toLowerCase().match(/[a-z']+/g) || [];
const idf = (w) => Math.log(2 + Math.min(frequencyRank(w), 60000) / 500);

let phoneIndex = null;
/** Words with identical phones (stress ignored), frequent ones only. */
export function homophones(word, { maxRank = 30000 } = {}) {
    if (!phoneIndex) {
        phoneIndex = new Map();
        for (const [w, p] of Object.entries(cmuDictionary)) {
            if (!/^[a-z']+$/.test(w)) continue;
            const k = String(p).replace(/\d/g, '');
            (phoneIndex.get(k) || phoneIndex.set(k, []).get(k)).push(w);
        }
    }
    const p = cmuDictionary[String(word).toLowerCase()];
    if (!p) return [];
    return (phoneIndex.get(String(p).replace(/\d/g, '')) || []).filter((w) => w !== word && frequencyRank(w) <= maxRank);
}

function contextBag(tokens, skip, wn) {
    const bag = new Map();
    for (const [i, t] of tokens.entries()) {
        if (i === skip || STOP.has(t) || t.length < 3) continue;
        const l = lemmatize(t) || t;
        bag.set(l, Math.max(bag.get(l) || 0, 1));
        const nb = neighbourhood(t, wn);
        if (nb) for (const [w, x] of nb) bag.set(w, Math.max(bag.get(w) || 0, 0.5 * x));
    }
    return bag;
}

function signature(s, pos, wn) {
    const sig = new Set();
    const add = (text) => { for (const w of words(text)) if (!STOP.has(w) && w.length > 2) sig.add(lemmatize(w) || w); };
    for (const w of s.words) add(w.replace(/_/g, ' '));
    add(s.gloss.replace(/"[^"]*"/g, ''));
    for (const h of wn.hypernyms(s, pos)) { for (const w of h.words) add(w.replace(/_/g, ' ')); add(h.gloss.split(';')[0]); }
    return sig;
}

/** Support of each sense of `word` from a context bag: [{ synset, pos, lex, gloss, support, matched }]. */
export function senseSupport(word, bag, wn, { perPos = 4 } = {}) {
    const out = [];
    for (const pos of ['noun', 'verb', 'adj']) {
        const lem = lemmatize(word, pos === 'noun' ? 'NOUN' : pos === 'verb' ? 'VERB' : 'ADJ') || word;
        for (const s of wn.synsets(lem, pos).slice(0, perPos)) {
            const sig = signature(s, pos, wn);
            sig.delete(lem); sig.delete(word);
            const matched = [...sig].filter((w) => bag.has(w));
            out.push({ word, synset: s.offset, pos, lex: s.lex, gloss: s.gloss.split(';')[0], support: matched.reduce((a, w) => a + bag.get(w) * idf(w), 0), matched });
        }
    }
    return out.sort((a, b) => b.support - a.support);
}

function bestPair(A, B) {
    let best = null;
    for (const x of A.slice(0, 6)) for (const y of B.slice(0, 6)) {
        if (x.synset === y.synset || x.lex === y.lex) continue; // same sense, or near senses in one lexicographer file
        const u = new Set([...x.matched, ...y.matched]);
        const inter = x.matched.filter((w) => y.matched.includes(w)).length;
        const distinct = u.size ? 1 - inter / u.size : 0;
        const score = Math.min(x.support, y.support) * (0.5 + 0.5 * distinct);
        if (!best || score > best.score) best = { score, sense_1: x, sense_2: y, distinctiveness: +distinct.toFixed(2) };
    }
    return best;
}

/**
 * Analyse one sentence. Returns the pun score (max over words), the located word, the two senses and,
 * for a homophonic reading, the sound-alike word. score 0 = no word has two distinct supported senses.
 */
export function analyzePun(text, { wn, homophonic = true } = {}) {
    if (!wn) throw new Error('analyzePun needs WordNet');
    const toks = words(text);
    const cands = [];
    for (const [i, t] of toks.entries()) {
        if (STOP.has(t) || t.length < 3) continue;
        const bag = contextBag(toks, i, wn);
        const own = senseSupport(t, bag, wn);
        const pair = bestPair(own, own);
        if (pair) cands.push({ index: i, word: t, kind: 'homographic', alt_word: null, ...pair });
        if (homophonic) for (const h of homophones(t)) {
            const alt = senseSupport(h, bag, wn);
            const hp = bestPair(own.length ? own : [{ synset: 'self', lex: 'self', support: 0.0001, matched: [] }], alt);
            if (hp) cands.push({ index: i, word: t, kind: 'homophonic', alt_word: h, ...hp });
        }
    }
    cands.sort((a, b) => b.score - a.score || a.index - b.index);
    const top = cands[0];
    const polysemy = Math.max(0, ...toks.filter((t) => !STOP.has(t)).map((t) => ['noun', 'verb', 'adj'].reduce((n, p) => n + wn.synsets(lemmatize(t) || t, p).length, 0)));
    return {
        score: top ? +top.score.toFixed(3) : 0, word: top?.word ?? null, index: top?.index ?? null, kind: top?.kind ?? null, alt_word: top?.alt_word ?? null,
        senses: top ? [top.sense_1.gloss, top.sense_2.gloss] : null, evidence: top ? [top.sense_1.matched.slice(0, 5), top.sense_2.matched.slice(0, 5)] : null,
        max_polysemy: polysemy,
    };
}
