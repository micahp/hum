#!/usr/bin/env node
// Corpus-scaling comparison across benchmark runs that share prompts, seeds, k and systems.
//
//   node bench/compare.js bench/runs/E0-builtin bench/runs/E1-mcflow-train bench/runs/E2-mcflow-all
//
// Prints, per system, key metrics for each corpus, then paired bootstrap 95% CIs of the
// corpus effect (later run minus the FIRST run) resampling prompts. Refuses to compare runs
// whose prompts, seeds, k or analyzer differ, because then a difference is not a corpus effect.
import fs from 'node:fs';
import path from 'node:path';
import { mulberry32 } from '../lyrics/compose.js';

const dirs = process.argv.slice(2);
if (dirs.length < 2) {
    console.error('usage: node bench/compare.js <run-dir> <run-dir> [...]');
    process.exit(1);
}

const runs = dirs.map((d) => {
    const manifest = JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'), 'utf8'));
    const rows = fs.readFileSync(path.join(d, 'results.jsonl'), 'utf8').split('\n').filter(Boolean)
        .map((l) => JSON.parse(l)).filter((r) => r.config_hash === manifest.config_hash && !r.error);
    return { dir: d, manifest, rows };
});

for (const key of ['prompts_sha256', 'seed', 'seeds', 'k', 'analyzer_version', 'phoneme_model_dataset_sha256']) {
    const vals = new Set(runs.map((r) => JSON.stringify(r.manifest[key])));
    if (vals.size > 1) throw new Error(`Runs differ in ${key}: ${[...vals].join(' vs ')}. Not comparable.`);
}

const METRICS = {
    structural_conformance: (r) => r.score,
    syllable_exact_accuracy: (r) => r.pattern?.syllables_exact ?? null,
    end_rhyme_rate: (r) => r.stats.end_rhyme_rate,
    internal_rhymes_per_line: (r) => r.stats.internal_rhymes_per_line,
    keyword_coverage: (r) => r.keyword_coverage,
    ngram_copy_rate: (r) => r.overlap?.ngram_copy_rate ?? null,
    verbatim_line_rate: (r) => r.overlap?.verbatim_line_rate ?? null,
    ms: (r) => r.ms,
};
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const nn = (xs) => xs.filter((x) => x != null && Number.isFinite(x));
const r3 = (x) => (x == null ? '–' : Math.round(x * 1000) / 1000);

function promptMeans(rows, system, f) {
    const by = new Map();
    for (const r of rows.filter((x) => x.system === system)) {
        const v = f(r);
        if (v == null) continue;
        if (!by.has(r.id)) by.set(r.id, []);
        by.get(r.id).push(v);
    }
    return new Map([...by].map(([id, vs]) => [id, mean(vs)]));
}

function pairedCI(a, b, iters = 1000) {
    const diffs = [];
    for (const [id, va] of a) if (b.has(id)) diffs.push(va - b.get(id));
    if (!diffs.length) return null;
    const rand = mulberry32(777);
    const boot = [];
    for (let i = 0; i < iters; i++) {
        let s = 0;
        for (let j = 0; j < diffs.length; j++) s += diffs[Math.floor(rand() * diffs.length)];
        boot.push(s / diffs.length);
    }
    boot.sort((x, y) => x - y);
    const lo = boot[Math.floor(0.025 * iters)];
    const hi = boot[Math.floor(0.975 * iters)];
    return { n: diffs.length, d: mean(diffs), lo, hi, sig: lo > 0 || hi < 0 };
}

const systems = [...new Set(runs[0].rows.map((r) => r.system))];
const out = ['# Corpus comparison', ''];
for (const r of runs) {
    out.push(`- \`${r.manifest.corpus}\` — ${r.manifest.corpus_songs || 'n/a'} songs, ${r.manifest.corpus_lines} lines, held-out-valid: ${r.manifest.corpus_heldout_valid ? 'yes' : 'no'} (${r.manifest.config_hash})`);
}
for (const [mName, f] of Object.entries(METRICS)) {
    out.push('', `### ${mName}`, '', `| system | ${runs.map((r) => r.manifest.corpus).join(' | ')} |`, `|---|${runs.map(() => '---').join('|')}|`);
    for (const s of systems) {
        out.push(`| ${s} | ${runs.map((r) => r3(mean(nn(r.rows.filter((x) => x.system === s).map(f))))).join(' | ')} |`);
    }
}

out.push('', `## Corpus effect vs \`${runs[0].manifest.corpus}\` (paired over prompts, 95% bootstrap CI)`, '');
for (const s of systems.filter((x) => x !== 'template')) {
    for (const m of ['structural_conformance', 'syllable_exact_accuracy', 'end_rhyme_rate', 'ngram_copy_rate', 'keyword_coverage']) {
        const base = promptMeans(runs[0].rows, s, METRICS[m]);
        for (const r of runs.slice(1)) {
            const ci = pairedCI(promptMeans(r.rows, s, METRICS[m]), base);
            if (ci) out.push(`- **${s}** \`${m}\` ${r.manifest.corpus}: Δ ${ci.d >= 0 ? '+' : ''}${r3(ci.d)} [${r3(ci.lo)}, ${r3(ci.hi)}] n=${ci.n} ${ci.sig ? '(significant)' : '(ns)'}`);
        }
    }
}
console.log(out.join('\n'));
