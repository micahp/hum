// Simple statistical generation baseline: a word trigram model (stupid backoff, Brants et al. 2007)
// trained on US-public-domain text, with lexically constrained beam search. A line must contain the
// required words in order (tenor ... "like" ... vehicle, optionally ground words) and, under constraints,
// end on a word that rhymes with the anchor within the syllable window. No templates, no mappings.
import fs from 'node:fs';
import { wordInfo } from './phonetics.js';
import { suggestRhymes } from './rhyme.js';
import { rhymeAgainst, syllables } from './realize.js';

export const NGRAM_VERSION = '1.0.0';
const BOS = '<s>';
const EOS = '</s>';

export function trainTrigram(texts, { minCount = 2 } = {}) {
    const uni = new Map();
    const bi = new Map();
    const tri = new Map();
    let total = 0;
    const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    for (const t of texts) {
        for (const sent of String(t).toLowerCase().split(/[.!?;:\n]+/)) {
            const w = sent.match(/[a-z']+/g);
            if (!w || w.length < 3) continue;
            const s = [BOS, BOS, ...w, EOS];
            for (let i = 2; i < s.length; i++) {
                inc(uni, s[i]); total++;
                inc(bi, `${s[i - 1]} ${s[i]}`);
                inc(tri, `${s[i - 2]} ${s[i - 1]} ${s[i]}`);
            }
        }
    }
    // successor lists for proposal, pruned
    const next = new Map();
    for (const [k, c] of bi) { if (c < minCount) continue; const [a, b] = k.split(' '); (next.get(a) || next.set(a, []).get(a)).push([b, c]); }
    for (const [, v] of next) v.sort((x, y) => y[1] - x[1]).splice(25);
    const ctx = new Map();
    for (const [k, c] of bi) { const a = k.split(' ')[0]; ctx.set(a, (ctx.get(a) || 0) + c); }
    const ctx2 = new Map();
    for (const [k, c] of tri) { const ab = k.split(' ').slice(0, 2).join(' '); ctx2.set(ab, (ctx2.get(ab) || 0) + c); }
    return {
        total, vocab: uni.size,
        logp(a, b, c) {
            const t3 = tri.get(`${a} ${b} ${c}`);
            if (t3) return Math.log(t3 / ctx2.get(`${a} ${b}`));
            const t2 = bi.get(`${b} ${c}`);
            if (t2) return Math.log(0.4 * t2 / ctx.get(b));
            return Math.log(0.16 * ((uni.get(c) || 0.5) / total));
        },
        next: (a) => next.get(a) || [],
    };
}

export function loadTrainingTexts(files) {
    return files.map((f) => {
        const t = fs.readFileSync(f, 'utf8');
        const lines = t.split(/\r?\n/);
        const s = lines.findIndex((l) => /^\*\*\* ?START OF/.test(l));
        const e = lines.findIndex((l) => /^\*\*\* ?END OF/.test(l));
        return s >= 0 ? lines.slice(s + 1, e > s ? e : undefined).join('\n') : t;
    });
}

/**
 * Constrained beam search. required: array of word arrays (spans) that must appear in order.
 * @returns {{ text, candidates_evaluated, ms, logp }}
 */
export function generateConstrained(lm, { required, constraints = null, beam = 48, maxGap = 4, k = 64 } = {}) {
    const t0 = Date.now();
    const req = required.map((span) => span.map((w) => w.toLowerCase()));
    const [lo, hi] = constraints?.syllables || [6, 18];
    let endWords = null;
    if (constraints?.rhyme_anchor) {
        const aw = constraints.rhyme_anchor.toLowerCase().match(/[a-z']+/g).at(-1);
        endWords = suggestRhymes(aw, { limit: 60 }).map((x) => x.word || x).filter((w) => w !== aw && /^[a-z]+$/.test(w)).slice(0, 40);
    }
    // state: words, next required span index, gap used since last span, logp
    let states = [{ w: [], r: 0, gap: 0, lp: 0 }];
    const done = [];
    let evaluated = 0;
    for (let step = 0; step < 24 && states.length; step++) {
        const exp = [];
        for (const st of states) {
            const a = st.w.at(-2) || BOS;
            const b = st.w.at(-1) || BOS;
            const score = (ws) => { let lp = st.lp; let x = a; let y = b; for (const z of ws) { lp += lm.logp(x, y, z); x = y; y = z; } return lp; };
            if (st.r < req.length) {
                const span = req[st.r];
                exp.push({ w: [...st.w, ...span], r: st.r + 1, gap: 0, lp: score(span) });
            }
            if (st.gap < maxGap && (st.r > 0 || st.w.length < 2)) {
                for (const [z] of lm.next(b).slice(0, 8)) exp.push({ w: [...st.w, z], r: st.r, gap: st.gap + 1, lp: score([z]) });
            }
            if (st.r === req.length && endWords) {
                for (const z of endWords) {
                    const lp = score([z]);
                    exp.push({ w: [...st.w, z], r: st.r, gap: 99, lp, final: true });
                }
            }
        }
        evaluated += exp.length;
        for (const e of exp) {
            const text = e.w.join(' ');
            const syl = syllables(text);
            const complete = e.r === req.length && (!endWords ? true : e.final);
            if (complete && syl >= lo && syl <= hi) {
                const rh = constraints?.rhyme_anchor ? rhymeAgainst(text, constraints.rhyme_anchor) : null;
                const end = lm.logp(e.w.at(-2) || BOS, e.w.at(-1), EOS);
                done.push({ text, lp: (e.lp + end) / (e.w.length + 1) + (rh ? (rh.ok ? 1 : -1) : 0), rh });
            }
        }
        states = exp.filter((e) => !e.final && syllables(e.w.join(' ')) < hi).sort((x, y) => y.lp / y.w.length - x.lp / x.w.length).slice(0, beam);
    }
    done.sort((x, y) => y.lp - x.lp);
    const best = done[0];
    return { text: best ? best.text.charAt(0).toUpperCase() + best.text.slice(1) : null, candidates_evaluated: evaluated, ms: Date.now() - t0, logp: best?.lp ?? null, rhyme: best?.rh ?? null, syllables: best ? syllables(best.text) : null, budget_note: `beam ${beam}, k ${k} not applicable` };
}
