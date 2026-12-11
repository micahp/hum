#!/usr/bin/env node
// Nested corpus ladders: SIZE effects within each ladder, COMPOSITION effects at a fixed size.
//
//   node bench/experiments/ladders.js [--runs bench/runs] [--system subline]
//
// Reads bench/runs/L-<ladder>-S<k>/ (bench/run.js output on data/corpora/nested/<ladder>-S<k>.jsonl).
// Size: each rung vs S1 of the SAME ladder (nested, constant composition), paired over prompts.
// Composition: rap-S3 vs mixed-S3 vs nonrap-S3 (all ~5,000 lines), paired over prompts.
// Interval: 95% bootstrap over prompts (2,000 resamples) of the per-prompt seed mean difference.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { textLemmas } from '../../lyrics/referential.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { values: args } = parseArgs({ options: { runs: { type: 'string', default: path.join(root, 'bench/runs') }, system: { type: 'string', default: 'subline' } } });
const gold = new Map(JSON.parse(fs.readFileSync(path.join(root, 'bench/referential/gold.json'), 'utf8')).items.map((g) => [g.id, g]));
const LADDERS = { rap: ['S1', 'S2', 'S3'], mixed: ['S1', 'S2', 'S3', 'S4'], nonrap: ['S1', 'S2', 'S3', 'S4', 'S5'] };
const METRICS = {
    score: (r) => r.score,
    pattern: (r) => r.pattern?.total,
    end_rhyme_rate: (r) => r.stats?.end_rhyme_rate,
    rhyme_density: (r) => r.stats?.rhyme_density,
    keyword_coverage_v2: (r) => r.keyword_coverage_v2,
    gold_theme_cov: (r) => {
        if (r.set !== 'meaning') return null;
        const g = gold.get(r.id);
        const t = g.themes.filter((x) => !g.named_entities.some(([n]) => n.toLowerCase() === x));
        const have = textLemmas(r.lyrics);
        return t.length ? t.filter((x) => have.has(x)).length / t.length : null;
    },
    distinctive_ngram_copy_rate: (r) => r.overlap?.distinctive_ngram_copy_rate,
    substantial_copy_word_rate: (r) => r.overlap?.substantial_copy_word_rate,
};

function load(name) {
    const dir = path.join(args.runs, `L-${name}`);
    if (!fs.existsSync(path.join(dir, 'results.jsonl'))) return null;
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const rows = fs.readFileSync(path.join(dir, 'results.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
        .filter((r) => r.system === args.system && !r.error && r.config_hash === m.config_hash);
    const per = {};
    for (const [k, f] of Object.entries(METRICS)) {
        per[k] = {};
        for (const r of rows) { const v = f(r); if (v != null && !Number.isNaN(v)) (per[k][r.id] ??= []).push(v); }
        for (const id of Object.keys(per[k])) per[k][id] = per[k][id].reduce((a, b) => a + b, 0) / per[k][id].length;
    }
    return { name, lines: m.corpus_lines ?? null, songs: m.corpus_songs ?? null, rows: rows.length, per };
}
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function diff(a, b, k) {
    const ids = Object.keys(a.per[k]).filter((id) => id in b.per[k]);
    if (!ids.length) return null;
    const d = ids.map((id) => a.per[k][id] - b.per[k][id]);
    const mean = d.reduce((x, y) => x + y, 0) / d.length;
    const rand = rng(2027);
    const boots = [];
    for (let i = 0; i < 2000; i++) { let s = 0; for (let j = 0; j < d.length; j++) s += d[Math.floor(rand() * d.length)]; boots.push(s / d.length); }
    boots.sort((x, y) => x - y);
    return { diff: mean, lo: boots[50], hi: boots[1949], n: ids.length };
}
const meanOf = (o) => { const v = Object.values(o); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const f = (x) => (x == null ? 'n/a' : x.toFixed(3));
const fd = (d) => (d ? `${d.diff >= 0 ? '+' : ''}${d.diff.toFixed(3)}${d.lo > 0 || d.hi < 0 ? '*' : ' '}` : 'n/a');

const out = { system: args.system, size: {}, composition: {} };
const ks = Object.keys(METRICS);
console.log(`system ${args.system}. Size: rung mean (diff vs S1, * = 95% CI excludes 0).`);
console.log(['rung'.padEnd(11), 'lines'.padStart(6), ...ks.map((k) => k.replace(/_/g, ' ').slice(0, 15).padStart(22))].join(''));
for (const [lad, rungs] of Object.entries(LADDERS)) {
    const loaded = rungs.map((r) => load(`${lad}-${r}`));
    const s1 = loaded[0];
    out.size[lad] = [];
    for (const L of loaded) {
        if (!L) continue;
        const row = { rung: L.name, lines: L.lines, songs: L.songs, rows: L.rows };
        for (const k of ks) row[k] = { mean: meanOf(L.per[k]), vs_s1: L === s1 || !s1 ? null : diff(L, s1, k) };
        out.size[lad].push(row);
        console.log([L.name.padEnd(11), String(L.lines ?? '?').padStart(6), ...ks.map((k) => `${f(row[k].mean)} (${fd(row[k].vs_s1)})`.padStart(22))].join(''));
    }
}
const S3 = ['rap', 'mixed', 'nonrap'].map((l) => load(`${l}-S3`));
if (S3.every(Boolean)) {
    console.log('\nComposition at ~5,000 lines (row minus column, * = 95% CI excludes 0):');
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
        const key = `${S3[a].name} - ${S3[b].name}`;
        out.composition[key] = Object.fromEntries(ks.map((k) => [k, diff(S3[a], S3[b], k)]));
        console.log([key.padEnd(24), ...ks.map((k) => fd(out.composition[key][k]).padStart(18))].join(''));
    }
}
fs.writeFileSync(path.join(args.runs, `ladders-${args.system}.json`), `${JSON.stringify(out, null, 2)}\n`);
