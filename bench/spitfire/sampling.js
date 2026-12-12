#!/usr/bin/env node
// Audit B3: recombination coverage, latency and corpus-order sensitivity, old (1.0.0 nested corpus-order
// loops) vs new (hash-stride over all eligible cadences).
//   node bench/spitfire/sampling.js [--corpus jsonl:data/corpora/gutenberg-songs.jsonl] [--lines 3000]
import { parseArgs } from 'node:util';
import { loadCorpus } from '../../lyrics/corpus.js';
import { buildCompositionPool, mulberry32 } from '../../lyrics/compose.js';
import { candidatesFor, nextLineCandidates } from '../../lyrics/nextline.js';
import { wordInfo } from '../../lyrics/phonetics.js';

const { values: a } = parseArgs({ options: { corpus: { type: 'string', default: 'jsonl:data/corpora/gutenberg-songs.jsonl' }, lines: { type: 'string', default: '3000' } } });
const raw = loadCorpus(a.corpus).rawLines.slice(0, Number(a.lines));
const shuffle = (xs, seed) => { const r = mulberry32(seed); const y = [...xs]; for (let i = y.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [y[i], y[j]] = [y[j], y[i]]; } return y; };
function oldCandidates(pool, max = 4000) { // 1.0.0, unconstrained (no anchor), recombinations only
    const leads = pool.phrases.filter((p) => p.role === 'lead'); const cads = pool.phrases.filter((p) => p.role === 'cadence');
    const out = []; let n = 0;
    for (const c of cads) for (const l of leads) { if (n++ >= max) break; if (l.endWord !== c.endWord) out.push({ text: `${l.text}, ${c.text.charAt(0).toLowerCase()}${c.text.slice(1)}`, cadence: c.text }); }
    return out;
}
const pct = (xs, p) => { const s = [...xs].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const jac = (A, B) => { const a2 = new Set(A); const b2 = new Set(B); const i = [...a2].filter((x) => b2.has(x)).length; return +(i / (a2.size + b2.size - i || 1)).toFixed(3); };
const poolA = buildCompositionPool(raw);
const poolB = buildCompositionPool(shuffle(raw, 99));
const cads = new Set(poolA.phrases.filter((p) => p.role === 'cadence').map((p) => p.text));
const oldA = oldCandidates(poolA); const oldB = oldCandidates(poolB);
const newA = candidatesFor(poolA, null).filter((c) => c.origin === 'recombined'); const newB = candidatesFor(poolB, null).filter((c) => c.origin === 'recombined');
const cov = (xs) => +(new Set(xs.map((x) => x.cadence)).size / cads.size).toFixed(3);
const drafts = [['I came up from nothing', ''], ['the city never sleeps tonight', ''], ['money on my mind', ''], ['we ride until the morning', '']];
const lat = []; const top = { A: [], B: [] };
for (const [i, d] of drafts.entries()) for (const rhyme of [false, true]) {
    for (const [k, pool] of [['A', poolA], ['B', poolB]]) {
        const t0 = performance.now(); const r = nextLineCandidates(pool, { lines: d, slot: 1, rhyme, keywords: i % 2 ? ['night'] : [] }); lat.push(performance.now() - t0);
        top[k].push(...r.candidates.map((c) => `${i}${rhyme}${c.text}`));
    }
}
console.log(JSON.stringify({
    corpus: a.corpus, lines: raw.length, eligible_cadences: cads.size, leads: poolA.phrases.filter((p) => p.role === 'lead').length,
    old: { recombined: oldA.length, cadence_coverage: cov(oldA), reorder_jaccard: jac(oldA.map((x) => x.text), oldB.map((x) => x.text)) },
    new: { recombined: newA.length, cadence_coverage: cov(newA), reorder_jaccard: jac(newA.map((x) => x.text), newB.map((x) => x.text)), top_candidates_reorder_jaccard: jac(top.A, top.B) },
    latency_ms: { calls: lat.length, p50: +pct(lat, 0.5).toFixed(1), p95: +pct(lat, 0.95).toFixed(1), max: +Math.max(...lat).toFixed(1) },
}, null, 1));
void wordInfo;
