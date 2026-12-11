#!/usr/bin/env node
// Originality proxy for the rating-round bars: share of a bar's word 4-grams found in (a) the US-PD
// training text of the n-gram baseline and the realizer's sources, (b) the dev families' example bars.
//   node bench/creativity/overlap.js bench/creativity/rating-r1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTrainingTexts } from '../../lyrics/ngram.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dir = process.argv[2] || path.join(root, 'bench/creativity/rating-r1');
const w = (s) => String(s).toLowerCase().match(/[a-z']+/g) || [];
const grams = (ws) => { const o = []; for (let i = 0; i + 4 <= ws.length; i++) o.push(ws.slice(i, i + 4).join(' ')); return o; };
const books = fs.readdirSync(path.join(root, 'data/corpora/raw/pg-books')).sort().slice(0, 25).map((f) => path.join(root, 'data/corpora/raw/pg-books', f));
const texts = [...loadTrainingTexts(books), ...fs.readFileSync(path.join(root, 'data/corpora/gutenberg-songs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).lyrics)];
const pd = new Set();
for (const t of texts) for (const line of t.split(/[.!?;:\n]+/)) for (const g of grams(w(line))) pd.add(g);
const ex = new Set(fs.readFileSync(path.join(root, 'bench/creativity/dev-families.jsonl'), 'utf8').trim().split('\n').flatMap((l) => grams(w(JSON.parse(l).example_bar))));
const fams = Object.fromEntries(fs.readFileSync(path.join(root, 'bench/creativity/dev-families.jsonl'), 'utf8').trim().split('\n').map((l) => { const f = JSON.parse(l); return [f.id, f]; }));
const g3 = (ws) => { const o = []; for (let i = 0; i + 3 <= ws.length; i++) o.push(ws.slice(i, i + 3).join(' ')); return o; };
const relGrams = (f) => new Set(f.relations.flatMap((r) => [r.ground, ...(r.correspondences || []).flat()]).flatMap((t) => g3(w(t))));
const key = JSON.parse(fs.readFileSync(path.join(dir, 'key.json'), 'utf8'));
const items = fs.readFileSync(path.join(dir, 'judge-items.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const agg = {};
for (const it of items) {
    const g = grams(w(it.text));
    const s = (agg[key.items[it.item].system] ??= { n: 0, pd: 0, example: 0, any_pd: 0, relation_3gram: 0 });
    s.n++;
    const t3 = g3(w(it.text)); const rg = relGrams(fams[key.items[it.item].family]);
    if (t3.length) s.relation_3gram += t3.filter((x) => rg.has(x)).length / t3.length;
    if (g.length) { s.pd += g.filter((x) => pd.has(x)).length / g.length; s.example += g.filter((x) => ex.has(x)).length / g.length; s.any_pd += g.some((x) => pd.has(x)) ? 1 : 0; }
}
for (const s of Object.values(agg)) { s.pd = +(s.pd / s.n).toFixed(3); s.example = +(s.example / s.n).toFixed(3); s.any_pd = +(s.any_pd / s.n).toFixed(2); s.relation_3gram = +(s.relation_3gram / s.n).toFixed(3); }
const out = { note: 'mean share of 4-grams found; any_pd = share of bars with at least one PD 4-gram; relation_3gram = share of 3-grams copied from the supplied oracle relation text', pd_4grams: pd.size, systems: agg };
fs.writeFileSync(path.join(dir, 'overlap.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out, null, 1));
