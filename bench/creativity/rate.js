#!/usr/bin/env node
// Build the focused blind rating round for C03/C08 (dev split): one bar per (family, system), T3
// (realization from the oracle relation under the frozen rhyme anchor and syllable window).
//
//   node bench/creativity/rate.js [--seed 7] [--repeat 8] [--out bench/creativity/rating-r1]
//
// Systems (codes only in the key): realize:legacy[oracle], realize:compat[oracle], ngram[none],
// Claude Opus 5.5 reference. GPT-6.2 High joins when its answers exist (bench/creativity/references/
// gpt-6.2-high.answers.jsonl); until then the round records it as pending.
// Raters score each bar 1-5 on five separate dimensions; there is no blended score:
//   grammar, fidelity (expresses the given relationship), aptness, originality, flow (can be rapped).
// Rhyme and syllable counts are measured automatically, not asked.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { mulberry32 } from '../../lyrics/compose.js';

export const RATING_DIMS = ['grammar', 'fidelity', 'aptness', 'originality', 'flow'];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { values: args } = parseArgs({ options: { seed: { type: 'string', default: '7' }, repeat: { type: 'string', default: '8' }, out: { type: 'string', default: path.join(root, 'bench/creativity/rating-r1') } } });
const readJsonl = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

const famFile = path.join(root, 'bench/creativity/dev-families.jsonl');
const resFile = path.join(root, 'bench/creativity/results/dev1/results.jsonl');
const fams = readJsonl(famFile);
const results = readJsonl(resFile);
const pick = (fid, system, frame) => results.find((r) => r.family === fid && r.system === system && r.frame === frame && r.task === 'T3' && (r.seed === 1));
const refs = {};
const inputs = { dev_families: sha(fs.readFileSync(famFile)), pilot_results: sha(fs.readFileSync(resFile)) };
for (const [code, file] of [['ref:claude-opus-5-5', 'claude-opus-5-5.answers.jsonl'], ['ref:gpt-6.2-high', 'gpt-6.2-high.answers.jsonl']]) {
    const p = path.join(root, 'bench/creativity/references', file);
    if (fs.existsSync(p)) { refs[code] = Object.fromEntries(readJsonl(p).map((a) => [a.id, a.answer.bar])); inputs[code] = sha(fs.readFileSync(p)); }
}
const systems = ['realize:legacy[oracle]', 'realize:compat[oracle]', 'ngram[none]', ...Object.keys(refs)];
const items = [];
const missing = [];
for (const f of fams) {
    for (const s of systems) {
        let text = null;
        if (s.startsWith('ref:')) text = refs[s][`${f.id}-T3`] ?? null;
        else { const [sys, frame] = s.replace(']', '').split('['); text = pick(f.id, sys, frame)?.text ?? null; }
        if (!text) { missing.push({ family: f.id, system: s }); continue; }
        items.push({ family: f.id, system: s, text, context: { tenor: f.tenor, vehicle: f.vehicle, ground: f.relations[0].ground, rhyme_anchor: f.constraints.rhyme_anchor } });
    }
}
const rand = mulberry32(Number(args.seed));
const shuffled = [...items];
for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
const roundId = `c03c08-r1-${sha(JSON.stringify(shuffled.map((x) => x.text))).slice(0, 10)}`;
const blind = shuffled.map((x, i) => ({ item: `i${String(i + 1).padStart(3, '0')}`, ...x }));
// repeats: re-shown at the end, for rater consistency only (never in the means)
const nrep = Math.min(Number(args.repeat), blind.length);
const reps = blind.slice(0, blind.length).filter((_, i) => i % Math.max(1, Math.floor(blind.length / nrep)) === 0).slice(0, nrep)
    .map((x, i) => ({ ...x, item: `r${String(i + 1).padStart(3, '0')}`, repeat_of: x.item }));
const all = [...blind, ...reps];
const key = { round_id: roundId, created_at: new Date().toISOString(), split: 'dev', task: 'T3', dims: RATING_DIMS, systems, pending: refs['ref:gpt-6.2-high'] ? [] : ['ref:gpt-6.2-high'], missing, inputs, min_raters_for_claims: 3,
    items: Object.fromEntries(all.map((x) => [x.item, { family: x.family, system: x.system, repeat_of: x.repeat_of ?? null }])) };
const pub = all.map((x) => ({ item: x.item, text: x.text, context: x.context }));
fs.mkdirSync(args.out, { recursive: true });
fs.writeFileSync(path.join(args.out, 'key.json'), `${JSON.stringify(key, null, 2)}\n`);
fs.writeFileSync(path.join(args.out, 'judge-items.jsonl'), pub.filter((x) => x.item.startsWith('i')).map((x) => JSON.stringify(x)).join('\n') + '\n');
const html = fs.readFileSync(path.join(root, 'bench/creativity/rate.template.html'), 'utf8')
    .replace('__ROUND__', roundId).replace('__DIMS__', JSON.stringify(RATING_DIMS)).replace('__ITEMS__', JSON.stringify(pub).replace(/</g, '\\u003c'));
fs.writeFileSync(path.join(args.out, 'rate.html'), html);
console.log(`${roundId}: ${blind.length} items + ${reps.length} repeats; systems ${systems.join(', ')}; missing ${missing.length}; pending ${key.pending.join(',') || 'none'}`);
