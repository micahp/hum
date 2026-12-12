#!/usr/bin/env node
// Spitfire P0 latency against a RUNNING server, measured as a user would see it (HTTP round trip).
// Reports p50 / p95 / max per endpoint over a fixed, reproducible set of drafts and words.
//   node bench/spitfire/latency.js [--base http://127.0.0.1:3000] [--rounds 40]
import { parseArgs } from 'node:util';

const { values: a } = parseArgs({ options: { base: { type: 'string', default: 'http://127.0.0.1:3000' }, rounds: { type: 'string', default: '40' } } });
const WORDS = ['night', 'vision', 'reason', 'pressure', 'decision', 'money', 'city', 'fire', 'tonight', 'struggle', 'ocean', 'pain', 'hustle', 'dream', 'home', 'cold', 'gold', 'remember', 'mystery', 'landing'];
const DRAFTS = [['Built a vision in the dark tonight', ''], ['I came up from nothing', 'now the city knows my name', ''], ['Money on my mind', ''], ['We ride until the morning', 'never looking back', '', '']];
const post = (p, body) => fetch(a.base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const pct = (xs, p) => { const s = [...xs].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)].toFixed(1); };
const time = async (fn) => { const t0 = performance.now(); const r = await fn(); if (!r.ok) throw new Error(`HTTP ${r.status}`); await r.json(); return performance.now() - t0; };

const info = await (await fetch(`${a.base}/api/spitfire/info`)).json();
const res = { rhymes: [], candidates: [], candidates_rhyme: [], fill: [] };
for (let i = 0; i < Number(a.rounds); i++) {
    const w = WORDS[i % WORDS.length]; const d = DRAFTS[i % DRAFTS.length];
    res.rhymes.push(await time(() => fetch(`${a.base}/api/lyrics/rhymes?word=${w}`)));
    res.candidates.push(await time(() => post('/api/spitfire/candidates', { lines: d, slot: d.length - 1, keywords: i % 2 ? ['night'] : [] })));
    res.candidates_rhyme.push(await time(() => post('/api/spitfire/candidates', { lines: d, slot: d.length - 1, rhyme: true })));
    if (i % 4 === 0) res.fill.push(await time(() => post('/api/spitfire/fill', { lines: d })));
}
const out = { base: a.base, corpus: info.provenance?.corpus, corpus_lines: info.provenance?.lines, measured_at: new Date().toISOString(), node: process.version };
for (const [k, xs] of Object.entries(res)) out[k] = { calls: xs.length, p50_ms: pct(xs, 0.5), p95_ms: pct(xs, 0.95), max_ms: +Math.max(...xs).toFixed(1) };
console.log(JSON.stringify(out, null, 1));
