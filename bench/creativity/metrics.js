// Automatic, independent line measures for the C03/C08 pilot. None of them is a quality score:
// rhyme and syllables are form; tenor/vehicle/ground-word presence is a crude fidelity proxy;
// LM log-probability is a fluency proxy only. Grammaticality, aptness and originality need judges.
import { rhymeAgainst, syllables } from '../../lyrics/realize.js';
import { lemmatize } from '../../lyrics/referential.js';

export const contentLemmas = (s) => new Set((String(s || '').toLowerCase().match(/[a-z']+/g) || []).filter((w) => w.length > 3).map((w) => lemmatize(w) || w));
export const oracleBag = (f) => { const b = new Set(); for (const r of f.relations) for (const x of [r.ground, ...(r.correspondences || []).flat()]) for (const w of contentLemmas(x)) b.add(w); return b; };

export function measureLine(text, f, task, { lm = null } = {}) {
    if (!text) return { produced: false };
    const lw = contentLemmas(text);
    const has = (term) => [...contentLemmas(term)].some((w) => lw.has(w)) || String(text).toLowerCase().includes(String(term).toLowerCase());
    const bag = oracleBag(f);
    const groundHit = [...lw].filter((w) => bag.has(w) && !contentLemmas(`${f.tenor} ${f.vehicle}`).has(w));
    const syl = syllables(text);
    const rh = rhymeAgainst(text, f.constraints.rhyme_anchor);
    const ws = String(text).toLowerCase().match(/[a-z']+/g) || [];
    return {
        produced: true, syllables: syl,
        syllables_in_window: syl >= f.constraints.syllables[0] && syl <= f.constraints.syllables[1],
        syllable_error: syl < f.constraints.syllables[0] ? f.constraints.syllables[0] - syl : syl > f.constraints.syllables[1] ? syl - f.constraints.syllables[1] : 0,
        rhyme_ok: rh.ok, rhyme_score: +rh.score.toFixed(3), rhyme_multi: +rh.multi.toFixed(3),
        tenor_present: has(f.tenor), vehicle_present: has(f.vehicle),
        oracle_ground_words: groundHit.length,
        lm_logp_per_word: lm ? +(ws.reduce((s, w, i) => s + lm.logp(ws[i - 2] || '<s>', ws[i - 1] || '<s>', w), 0) / Math.max(1, ws.length)).toFixed(3) : null,
        task,
    };
}

