#!/usr/bin/env node
// Score an LLM reference cohort with the same automatic measures as the pilot.
//   node bench/creativity/score-references.js bench/creativity/references/claude-opus-5-5.answers.jsonl
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureLine } from './metrics.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const file = process.argv[2];
const fams = Object.fromEntries(fs.readFileSync(path.join(root, 'bench/creativity/dev-families.jsonl'), 'utf8').trim().split('\n').map((l) => { const f = JSON.parse(l); return [f.id, f]; }));
const prompts = Object.fromEntries(fs.readFileSync(path.join(root, 'bench/creativity/reference-prompts.jsonl'), 'utf8').trim().split('\n').map((l) => { const p = JSON.parse(l); return [p.id, p]; }));
const answers = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const ids = new Set(answers.map((a) => a.id));
if (ids.size !== answers.length) throw new Error('duplicate answer ids');
const missing = Object.keys(prompts).filter((id) => !ids.has(id));
if (missing.length) throw new Error(`missing answers: ${missing.join(' ')}`);
const rows = answers.map((a) => {
    const fam = fams[prompts[a.id].family];
    const task = a.id.split('-').slice(1).join('-');
    return { id: a.id, family: fam.id, task, text: a.answer.bar, ground: a.answer.ground ?? null, ...measureLine(a.answer.bar, fam, task) };
});
const summary = {};
for (const r of rows) {
    const s = (summary[r.task] ??= { n: 0, rhyme_ok: 0, in_window: 0, both: 0, tenor_and_vehicle: 0, oracle_ground_words: 0 });
    s.n++; s.rhyme_ok += r.rhyme_ok; s.in_window += r.syllables_in_window; s.both += r.rhyme_ok && r.syllables_in_window; s.tenor_and_vehicle += r.tenor_present && r.vehicle_present; s.oracle_ground_words += r.oracle_ground_words > 0;
}
for (const s of Object.values(summary)) for (const k of Object.keys(s)) if (k !== 'n') s[k] = +(s[k] / s.n).toFixed(2);
const out = file.replace(/\.answers\.jsonl$/, '.scored.json');
fs.writeFileSync(out, `${JSON.stringify({ source: path.relative(root, file), summary, rows }, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 1));
