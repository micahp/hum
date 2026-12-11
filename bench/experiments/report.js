#!/usr/bin/env node
// Six-way + R-condition report from one bench/run.js results directory.
//
//   node bench/experiments/report.js bench/runs/X1-referential-concept [--examples meaning-01]
//
// Meaning is scored against the HAND GOLD (bench/referential/gold.json), not against the extractor
// that drives the R conditions and the concept generator. The gold was written by the same author as
// the extractor and the mapping inventory, so it is a claim, and the meaning numbers below are biased
// toward systems built from the same reading (see docs/REFERENTIAL-SPEC.md section 12).
// Paired differences vs subline (R0): mean over prompts of the per-prompt seed mean, 95% bootstrap
// interval over prompts (2,000 resamples, fixed seed).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { textLemmas, lemmatize } from '../../lyrics/referential.js';
import { extractComparisons } from '../../lyrics/comparison.js';
import { loadNounSupersenses } from '../../lyrics/lexicon-files.js';
import { validateRun } from './validate-run.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const dir = argv.find((a) => !a.startsWith('--'));
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
if (!dir) throw new Error('usage: report.js <run dir> [--examples prompt-id]');
const SS = loadNounSupersenses(root)?.map || null;
const gold = new Map(JSON.parse(fs.readFileSync(path.join(root, 'bench/referential/gold.json'), 'utf8')).items.map((g) => [g.id, g]));
const checked = validateRun(dir, { allowFailures: argv.includes('--allow-failures') });
const { rows, manifest } = checked;
if (checked.failures.length) console.log(`WARNING: ${checked.failures.length} failed rows excluded: ${[...new Set(checked.failures.map((r) => r.system))].join(', ')}`);

const FIG = new Set(['simile', 'metaphor', 'extended_metaphor']);
const body = (lyrics) => String(lyrics).split('\n').filter((l) => l.trim() && !/^\[.*\]$/.test(l.trim()));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function meaning(r, g) {
    const lines = body(r.lyrics);
    const text = lines.join('\n');
    const have = textLemmas(text);
    const low = text.toLowerCase();
    const themes = g.themes.filter((t) => !g.named_entities.some(([n]) => n.toLowerCase() === t));
    const share = (xs, hit) => (xs.length ? xs.filter(hit).length / xs.length : null);
    const lineLemmas = lines.map((l) => textLemmas(l));
    const rels = g.relations.filter(([, p]) => p !== 'coref');
    const frames = lines.flatMap((l) => extractComparisons(l, { supersenses: SS }).frames);
    const fig = frames.filter((f) => FIG.has(f.kind));
    const onBrief = new Set([...g.themes, ...g.referents.map(([x]) => x), ...g.named_entities.map(([n]) => n.toLowerCase())]);
    const tenorOnBrief = fig.filter((f) => onBrief.has(lemmatize(String(f.tenor).split(' ').at(-1))) || onBrief.has(String(f.tenor).toLowerCase()));
    return {
        gold_theme_cov: share(themes, (t) => have.has(t)),
        gold_named_cov: share(g.named_entities, ([n]) => new RegExp(`\\b${esc(n.toLowerCase())}\\b`).test(low)),
        gold_referent_cov: share(g.referents, ([x]) => have.has(x)),
        gold_relation_cooc: share(rels, ([h, , a]) => lineLemmas.some((s) => s.has(h) && s.has(a))),
        fig_per_song: fig.length,
        nonsense_per_song: frames.filter((f) => f.kind === 'nonsensical').length,
        on_brief_comparisons: tenorOnBrief.length,
        comparisons: fig.map((f) => ({ kind: f.kind, tenor: f.tenor, vehicle: f.vehicle, ground: f.ground, mapping: f.mapping, line: lines[f.line] ?? null })),
    };
}

const METRICS = [
    ['gold_theme_cov', 'meaning'], ['gold_named_cov', 'meaning'], ['gold_referent_cov', 'meaning'], ['gold_relation_cooc', 'meaning'],
    ['keyword_coverage', 'all'], ['keyword_coverage_v2', 'all'],
    ['fig_per_song', 'meaning'], ['on_brief_comparisons', 'meaning'], ['nonsense_per_song', 'meaning'],
    ['score', 'all'], ['pattern', 'all'], ['end_rhyme_rate', 'all'], ['syllables_exact', 'all'],
    ['ngram_copy_rate', 'all'], ['distinctive_ngram_copy_rate', 'all'], ['substantial_copy_word_rate', 'all'], ['verbatim_line_rate', 'all'],
    ['ms', 'all'], ['candidates_evaluated', 'all'],
];
function value(r, m, mm) {
    if (m in mm) return mm[m];
    if (m === 'pattern') return r.pattern?.total ?? null;
    if (m === 'syllables_exact') return r.pattern?.syllables_exact ?? null;
    if (m === 'end_rhyme_rate') return r.stats?.end_rhyme_rate ?? null;
    if (r.overlap && m in r.overlap) return r.overlap[m];
    return r[m] ?? null;
}

// per system -> per prompt -> [values]
const table = {};
const perRow = [];
for (const r of rows) {
    const g = gold.get(r.id);
    const mm = g ? meaning(r, g) : {};
    perRow.push({ r, mm });
    for (const [m, scope] of METRICS) {
        if (scope === 'meaning' && r.set !== 'meaning') continue;
        const v = value(r, m, mm);
        if (v == null || Number.isNaN(v)) continue;
        ((table[r.system] ??= {})[m] ??= {});
        (table[r.system][m][r.id] ??= []).push(v);
    }
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const promptMeans = (sys, m) => Object.fromEntries(Object.entries(table[sys]?.[m] || {}).map(([id, v]) => [id, mean(v)]));
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function pairedDiff(sys, base, m) {
    const a = promptMeans(sys, m);
    const b = promptMeans(base, m);
    const ids = Object.keys(a).filter((id) => id in b);
    if (!ids.length) return null;
    const d = ids.map((id) => a[id] - b[id]);
    const rand = rng(2027);
    const boots = [];
    for (let i = 0; i < 2000; i++) { let s = 0; for (let j = 0; j < d.length; j++) s += d[Math.floor(rand() * d.length)]; boots.push(s / d.length); }
    boots.sort((x, y) => x - y);
    return { diff: mean(d), lo: boots[50], hi: boots[1949], n: ids.length };
}

const systems = [...new Set(rows.map((r) => r.system))];
const base = systems.includes('subline') ? 'subline' : systems[0];
const summary = {};
for (const s of systems) {
    summary[s] = {};
    for (const [m] of METRICS) {
        const pm = Object.values(promptMeans(s, m));
        if (!pm.length) continue;
        summary[s][m] = { mean: mean(pm), n_prompts: pm.length, vs_r0: s === base ? null : pairedDiff(s, base, m) };
    }
}

// R-condition retrieval stats
const retrieval = {};
for (const { r } of perRow) {
    if (!r.experiment || r.experiment.relevant_phrases == null) continue;
    const x = (retrieval[r.system] ??= { rows: 0, fired: 0, meaning_rows: 0, meaning_fired: 0, relevant: [] });
    x.rows++; if (r.experiment.copies > 0) x.fired++;
    if (r.set === 'meaning') { x.meaning_rows++; if (r.experiment.copies > 0) x.meaning_fired++; }
    x.relevant.push(r.experiment.relevant_phrases);
}
for (const x of Object.values(retrieval)) { x.relevant_median = x.relevant.sort((a, b) => a - b)[Math.floor(x.relevant.length / 2)]; delete x.relevant; }

// generated comparisons, for independent judging
const compSample = [];
for (const { r, mm } of perRow) {
    if (r.set !== 'meaning' || r.seed_idx !== 0 || !mm.comparisons) continue;
    for (const c of mm.comparisons) compSample.push({ system: r.system, prompt: r.id, ...c });
}

const out = { run: dir, config_hash: manifest.config_hash, manifest_sha256: checked.manifest_sha256, failures: checked.failures.length, corpus: manifest.corpus?.id ?? manifest.corpus, base, summary, retrieval, comparisons_seed0: compSample.length };
// Never write into the run directory (frozen runs are checksummed): reports go to bench/runs/reports/<run>/.
const outDir = opt('--out') || path.join(root, 'bench/runs/reports', path.basename(path.resolve(dir)));
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'report.json'), `${JSON.stringify(out, null, 2)}\n`);
fs.writeFileSync(path.join(outDir, 'generated-comparisons-seed0.jsonl'), compSample.map((c) => JSON.stringify(c)).join('\n') + '\n');

const f = (x, d = 3) => (x == null ? 'n/a' : Number(x).toFixed(d));
const show = ['gold_theme_cov', 'gold_named_cov', 'gold_relation_cooc', 'keyword_coverage_v2', 'on_brief_comparisons', 'nonsense_per_song', 'score', 'pattern', 'end_rhyme_rate', 'distinctive_ngram_copy_rate', 'substantial_copy_word_rate', 'ms', 'candidates_evaluated'];
console.log(`run ${dir} · config ${manifest.config_hash} · base ${base}`);
console.log(['system'.padEnd(18), ...show.map((m) => ` ${m.replace(/_/g, ' ').replace('coverage', 'cov').replace('candidates evaluated', 'candidates').replace('distinctive ngram copy rate', 'distinct copy').replace('substantial copy word rate', 'subst copy').replace('on brief comparisons', 'on-brief cmp').replace('nonsense per song', 'nonsense').slice(0, 13)}`.padStart(14))].join(''));
for (const s of systems) {
    console.log([s.padEnd(18), ...show.map((m) => {
        const v = summary[s][m];
        if (!v) return 'n/a'.padStart(14);
        const d = v.vs_r0;
        const big = ['ms', 'candidates_evaluated'].includes(m);
        const star = d && (d.lo > 0 || d.hi < 0) ? '*' : ' ';
        return `${f(v.mean, big ? 0 : m === 'score' ? 1 : 3)}${star}`.padStart(14);
    })].join(''));
}
console.log('* = paired 95% bootstrap interval vs base excludes 0. Meaning columns: 20 meaning briefs only.');
console.log('retrieval:', JSON.stringify(retrieval));

const ex = opt('--examples');
if (ex) {
    for (const s of systems) {
        const hit = perRow.find(({ r }) => r.id === ex && r.system === s && r.seed_idx === 0);
        if (!hit) continue;
        console.log(`\n=== ${s} · ${ex} seed 0 · gold themes ${f(hit.mm.gold_theme_cov)} named ${f(hit.mm.gold_named_cov)} · distinctive copy ${f(hit.r.overlap?.distinctive_ngram_copy_rate)}`);
        console.log(hit.r.lyrics);
    }
}
