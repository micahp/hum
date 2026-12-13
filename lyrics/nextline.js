// Context-aware next-line candidates for one slot of a draft (Spitfire P0, POC-04/05/06).
// Candidates come from the composition pool of an approved corpus: whole source lines, and sub-line
// recombinations (a lead phrase + a cadence phrase, as the subline composer does). Every candidate
// carries the scores that ranked it; nothing is invented when the pool has no suitable line.
import { wordInfo } from './phonetics.js';
import { wordRhyme, vowelSim, THRESHOLDS } from './rhyme.js';
import { lemmatize } from './referential.js';

export const NEXTLINE_VERSION = '1.1.0'; // 1.1.0: order-independent recombination sampling; exclude (refresh) and exhaustion
const STOP = new Set('a an the of and or to in on at for with about from my your our his her their that this these is are was it its be me i you we they he she them us so but if into onto through from over just like all im dont got get up down out what when where how who no not yeah oh'.split(' '));
const wordsOf = (s) => String(s || '').toLowerCase().match(/[a-z']+/g) || [];
const lemmas = (s) => new Set(wordsOf(s).filter((w) => !STOP.has(w) && w.length > 2).map((w) => lemmatize(w) || w));
const endVowel = (info) => info?.syllables[info.lastStressed]?.vowel;

/** The rhyme anchor a slot would normally take: the end word of the nearest nonempty line above. */
export function defaultAnchor(lines, slot) {
    for (let i = slot - 1; i >= 0; i--) { const w = wordsOf(lines[i]).at(-1); if (w) return w; }
    return null;
}

/** FNV-1a 32-bit hash of a string: a stable, corpus-order-independent sort key. */
export function textHash(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h >>> 0;
}
const byHash = (xs) => [...new Map(xs.map((x) => [x.text, x])).values()].map((x) => [textHash(x.text), x]).sort((a, b) => a[0] - b[0] || (a[1].text < b[1].text ? -1 : 1)).map(([, x]) => x);

/**
 * Candidate lines for a slot: every eligible whole line, plus at most maxRecombined lead + cadence
 * recombinations. The recombinations are spread over ALL eligible cadences (each gets about
 * maxRecombined / cadences leads, chosen by a hash stride over the hash-ordered leads), so the result
 * depends on the set of phrases, not on corpus order (audit B3). The full Cartesian product is never built.
 */
export function candidatesFor(pool, anchorInfo, { maxRecombined = 4000 } = {}) {
    const out = [];
    const vowelOk = (info) => !anchorInfo || vowelSim(endVowel(anchorInfo), endVowel(info), 1, 1) >= 0.45;
    for (const ln of byHash(pool.lines)) if (vowelOk(ln.endInfo)) out.push({ text: ln.text, syllables: ln.syllables, endWord: ln.endWord, endInfo: ln.endInfo, origin: 'line' });
    const leads = byHash(pool.phrases.filter((p) => p.role === 'lead'));
    const cadences = byHash(pool.phrases.filter((p) => p.role === 'cadence' && vowelOk(p.endInfo)));
    if (!leads.length || !cadences.length) return out;
    // more cadences than budget: an even stride over the hash-ordered cadences, one lead each
    const cs = cadences.length > maxRecombined ? Array.from({ length: maxRecombined }, (_, i) => cadences[Math.floor((i * cadences.length) / maxRecombined)]) : cadences;
    const base = Math.floor(maxRecombined / cs.length);
    const extra = maxRecombined - base * cs.length;
    for (const [ci, c] of cs.entries()) {
        const per = Math.min(leads.length, base + (ci < extra ? 1 : 0));
        const step = Math.max(1, Math.floor(leads.length / Math.max(1, per)));
        const off = textHash(c.text) % leads.length;
        for (let j = 0; j < per; j++) {
            const l = leads[(off + j * step) % leads.length];
            if (l.endWord === c.endWord) continue;
            out.push({ text: `${l.text}, ${c.text.charAt(0).toLowerCase()}${c.text.slice(1)}`, syllables: l.syllables + c.syllables, endWord: c.endWord, endInfo: c.endInfo, origin: 'recombined', cadence: c.text });
        }
    }
    return out;
}

/**
 * @param pool    buildCompositionPool() output of an approved corpus
 * @param draft   { lines: string[], slot: number, keywords?: string[], rhyme?: boolean, anchor?: string|null, limit?: number,
 *                  exclude?: string[] }  exclude = texts already shown for this slot (refresh: the next ones)
 * @returns { candidates: [{ text, origin, score, components }], anchor, keywords, keywords_unmatched, considered, reason? }
 */
export function nextLineCandidates(pool, { lines = [], slot = lines.length, keywords = [], rhyme = false, anchor = null, limit = 8, exclude = [] } = {}) {
    const shown = new Set(exclude.map((t) => String(t).trim().toLowerCase()));
    const kw = [...new Set(keywords.map((k) => String(k).toLowerCase().trim()).filter(Boolean))].slice(0, 12);
    const kwLemmas = kw.map((k) => [k, lemmatize(k) || k]);
    const anchorWord = rhyme ? (anchor ? wordsOf(anchor).at(-1) : defaultAnchor(lines, slot)) : null;
    if (rhyme && !anchorWord) return { candidates: [], anchor: null, keywords: kw, keywords_unmatched: kw, considered: 0, reason: 'No rhyme anchor: write a line above this one or pick an anchor word.' };
    const anchorInfo = anchorWord ? wordInfo(anchorWord) : null;
    if (rhyme && !anchorInfo) return { candidates: [], anchor: anchorWord, keywords: kw, keywords_unmatched: kw, considered: 0, reason: `No pronunciation known for "${anchorWord}", so no rhyme can be scored.` };
    const preceding = lines.slice(0, slot).filter((l) => String(l).trim());
    const context = lemmas(preceding.slice(-2).join(' '));
    const prev = preceding.at(-1);
    const prevSyl = prev ? wordsOf(prev).reduce((s, w) => s + (wordInfo(w)?.syllables.length || 1), 0) : null;
    const used = new Set(lines.map((l) => String(l).trim().toLowerCase()).filter(Boolean));
    const usedEnds = new Set(lines.map((l) => wordsOf(l).at(-1)).filter(Boolean));
    const head = (t) => wordsOf(String(t).split(',')[0]).join(' ');
    const usedHeads = new Set(lines.map(head).filter((h) => h.split(' ').length >= 3));
    const scored = [];
    const pool2 = candidatesFor(pool, rhyme ? anchorInfo : null);
    for (const c of pool2) {
        if (used.has(c.text.toLowerCase()) || usedHeads.has(head(c.text)) || shown.has(c.text.toLowerCase())) continue;
        let rhymeScore = null;
        if (rhyme) {
            if (c.endWord === anchorWord || usedEnds.has(c.endWord)) continue;
            rhymeScore = wordRhyme(anchorInfo, c.endInfo).score;
            if (rhymeScore < THRESHOLDS.rhyme) continue;
        }
        const L = lemmas(c.text);
        const matched = kwLemmas.filter(([k, l]) => L.has(l) || L.has(k)).map(([k]) => k);
        const ctx = [...L].filter((w) => context.has(w)).length;
        const meter = prevSyl == null ? 0 : Math.abs(c.syllables - prevSyl);
        const score = (rhymeScore ?? 0) * 3 + matched.length * 1.5 + Math.min(ctx, 3) * 0.5 - meter * 0.1 - (c.origin === 'recombined' ? 0.2 : 0);
        scored.push({ text: c.text, origin: c.origin, score: +score.toFixed(3), components: { rhyme: rhymeScore == null ? null : +rhymeScore.toFixed(3), end_word: c.endWord, keywords_matched: matched, context_overlap: ctx, syllables: c.syllables, syllable_delta: prevSyl == null ? null : c.syllables - prevSyl } });
    }
    scored.sort((a, b) => b.score - a.score || a.text.localeCompare(b.text));
    // one candidate per end word, so the list is not one rhyme repeated
    const seen = new Set();
    const candidates = [];
    for (const s of scored) { if (seen.has(s.components.end_word)) continue; seen.add(s.components.end_word); candidates.push(s); if (candidates.length >= limit) break; }
    const hit = new Set(candidates.flatMap((c) => c.components.keywords_matched));
    const exhausted = !candidates.length && shown.size > 0 && scored.length === 0;
    return {
        candidates, anchor: anchorWord, keywords: kw, keywords_unmatched: kw.filter((k) => !hit.has(k)), considered: pool2.length, excluded: shown.size, exhausted,
        ...(candidates.length ? {} : { reason: exhausted ? `No more candidates: all ${shown.size} suitable lines were already shown${rhyme ? ` for "${anchorWord}"` : ''}. Change the keywords, the anchor or the line above.` : rhyme ? `No line in the corpus rhymes with "${anchorWord}".` : 'The corpus has no unused line for this slot.' }),
    };
}

/** Fill EMPTY slots only, top to bottom; odd slots rhyme with the line above (AABB couplets). */
export function fillEmpty(pool, { lines = [], keywords = [] } = {}) {
    const out = [...lines];
    const filled = [];
    const failed = [];
    for (let i = 0; i < out.length; i++) {
        if (String(out[i] ?? '').trim()) continue;
        const rhyme = i % 2 === 1 && Boolean(String(out[i - 1] ?? '').trim());
        const r = nextLineCandidates(pool, { lines: out, slot: i, keywords, rhyme, limit: 1 });
        if (r.candidates[0]) { out[i] = r.candidates[0].text; filled.push({ slot: i, rhyme, anchor: r.anchor, ...r.candidates[0] }); }
        else failed.push({ slot: i, rhyme, reason: r.reason });
    }
    return { lines: out, filled, failed };
}
