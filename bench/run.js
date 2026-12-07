#!/usr/bin/env node
// Computational Linguistics Benchmark (100% offline, zero external LLM calls):
//
// Evaluates:
//   1. Line-level vs. Sub-line composition granularity (`line-random`, `deepbeat`, `subline`)
//      over form-constrained & genre-stratified briefs (`bench/prompts.json`), using either
//      the built-in prosodic corpus or held-out MCFlow lines/phrases (`--mcflow`).
//   2. Sub-line Structural Transfer without Lyrical Imitation (`structural-transfer`),
//      verifying 0% content-word overlap while measuring rhyme-topology F1 and prosodic match.
//   3. Immutable run manifests (`manifest.json`) keyed by SHA-256 configuration hash
//      (analyzer version, phoneme model hash, prompt hash, corpus hash, k, systems, seed)
//      so resuming a run refuses to mix incompatible configurations (`fail-loudly`).
//   4. Paired nonparametric bootstrap 95% confidence intervals comparing `subline` vs. `deepbeat`
//      and `deepbeat` vs. `line-random` on the exact same prompts.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ANALYZER_VERSION, analyze } from '../lyrics/analyze.js';
import { PHONEME_MODEL } from '../lyrics/rhyme.js';
import {
    compose, transferStructure, buildCompositionPool,
    BUILT_IN_CORPUS, mulberry32,
} from '../lyrics/compose.js';
import { loadMCFlowCorpus } from '../lyrics/mcflow.js';
import { splitArtists } from '../lyrics/fit_phonemes.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const { values: args } = parseArgs({
    options: {
        systems: { type: 'string', default: 'line-random,deepbeat,subline' },
        prompts: { type: 'string', default: path.join(here, 'prompts.json') },
        limit: { type: 'string' },
        genre: { type: 'string' },
        out: { type: 'string' },
        reference: { type: 'string', multiple: true, default: [] },
        k: { type: 'string', default: '64' },
        seed: { type: 'string', default: '2027' },
        mcflow: { type: 'string' }, // optional path to MCFlow Humdrum dir for held-out phrase pool
        'transfer-count': { type: 'string', default: '12' },
    },
});

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

const rawPromptsText = fs.readFileSync(args.prompts, 'utf8');
let prompts = JSON.parse(rawPromptsText);
if (args.genre) prompts = prompts.filter((p) => p.genre === args.genre);
if (args.limit) prompts = stratified(prompts, Number(args.limit));
if (!prompts.length) throw new Error('Benchmark resolved 0 prompts after filtering.');

// Build composition pool: either built-in original prosodic corpus or held-out MCFlow songs
let rawPoolLines = BUILT_IN_CORPUS;
let poolSource = 'built-in';
let transferSources = [];

const defaultMCFlow = path.resolve(here, '../data/mcflow/Humdrum');
const mcflowDir = args.mcflow || (fs.existsSync(defaultMCFlow) ? defaultMCFlow : null);

if (args.mcflow && !fs.existsSync(args.mcflow)) {
    throw new Error(`Requested --mcflow directory does not exist: ${args.mcflow}`);
}

if (mcflowDir) {
    const { songs, manifest } = loadMCFlowCorpus(mcflowDir);
    const { trainSongs, testSongs } = splitArtists(songs, { folds: 5, testFold: 0 });
    if (args.mcflow) {
        // Use training-split lines/phrases as retrieval pool and held-out test verses as transfer sources
        rawPoolLines = trainSongs.flatMap((s) => s.lines.map((l) => l.text)).filter((t) => t.split(/\s+/).length >= 4);
        poolSource = `mcflow-train:${manifest.sha256.slice(0, 12)}`;
    }
    // Extract 4-line excerpts from held-out test songs as structural transfer targets
    for (const ts of testSongs) {
        const vLines = ts.lines.filter((l) => l.verse === 0 && l.text.split(/\s+/).length >= 4).slice(0, 4);
        if (vLines.length === 4) {
            transferSources.push({ id: ts.id, artist: ts.artist, lyrics: vLines.map((l) => l.text).join('\n') });
        }
    }
}

if (!transferSources.length) {
    // Fallback structural transfer sources from built-in test verses (sliced disjointly during transfer)
    for (let i = 0; i + 4 <= BUILT_IN_CORPUS.length && transferSources.length < 6; i += 8) {
        transferSources.push({
            id: `builtin_verse_${i / 8 + 1}`,
            artist: 'synthetic',
            lyrics: BUILT_IN_CORPUS.slice(i, i + 4).join('\n'),
        });
    }
}

const pool = buildCompositionPool(rawPoolLines);
const systems = args.systems.split(',').map((s) => s.trim()).filter(Boolean);
const kVal = Number(args.k);
const baseSeed = Number(args.seed);

const configManifest = {
    benchmark_version: '2.0.0',
    analyzer_version: ANALYZER_VERSION,
    phoneme_model_version: PHONEME_MODEL.version,
    phoneme_model_dataset_sha256: PHONEME_MODEL.provenance.dataset_sha256,
    prompts_sha256: sha256(JSON.stringify(prompts.map((p) => p.id))),
    pool_source: poolSource,
    pool_lines: pool.lines.length,
    pool_phrases: pool.phrases.length,
    systems,
    k: kVal,
    seed: baseSeed,
};
const configHash = sha256(JSON.stringify(configManifest)).slice(0, 16);
configManifest.config_hash = configHash;

const outDir = path.resolve(args.out || path.join(here, 'runs', `comp-${configHash}`));
fs.mkdirSync(outDir, { recursive: true });
const manifestPath = path.join(outDir, 'manifest.json');
const resultsPath = path.join(outDir, 'results.jsonl');

// Strict reproducibility check on resume (`fail-loudly`): never mix runs with different config hashes!
if (fs.existsSync(manifestPath)) {
    const existing = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (existing.config_hash !== configHash) {
        throw new Error(`Refusing to resume in ${outDir}: existing manifest config_hash=${existing.config_hash} != current ${configHash}. Choose a new --out directory.`);
    }
} else {
    fs.writeFileSync(manifestPath, `${JSON.stringify({ ...configManifest, created_at: new Date().toISOString() }, null, 2)}\n`);
}

const done = new Set();
if (fs.existsSync(resultsPath)) {
    for (const line of fs.readFileSync(resultsPath, 'utf8').split('\n').filter(Boolean)) {
        const r = JSON.parse(line);
        if (!r.error && r.config_hash === configHash) done.add(`${r.id}|${r.system}`);
    }
}

const jobs = [];
for (const p of prompts) {
    for (const s of systems) {
        if (!done.has(`${p.id}|${s}`)) jobs.push({ p, s });
    }
}
for (const ref of args.reference) {
    const name = path.basename(ref).replace(/\.jsonl?$/, '');
    const rows = fs.readFileSync(ref, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    for (const row of rows) {
        const p = prompts.find((x) => x.id === row.id);
        if (p && !done.has(`${p.id}|ref:${name}`)) jobs.push({ p, s: `ref:${name}`, row });
    }
}

console.log(`Config ${configHash} · ${jobs.length} pending runs (${prompts.length} prompts × ${systems.join(', ')}) · pool ${pool.lines.length} lines / ${pool.phrases.length} phrases → ${path.relative(process.cwd(), outDir)}`);

for (const [idx, { p, s, row }] of jobs.entries()) {
    const brief = { prompt: p.prompt, genre: p.genre, title: p.title, targets: p.targets, structure: p.structure };
    const rec = {
        config_hash: configHash,
        id: p.id,
        genre: p.genre,
        system: s,
        targeted: Boolean(p.targets),
    };
    try {
        let result;
        if (row) {
            const analysis = analyze(row.lyrics, { genre: p.genre, title: row.title, targets: p.targets, structure: p.structure });
            result = { title: row.title || '', lyrics: row.lyrics, analysis, meta: { candidates_evaluated: 0, ms: 0 } };
        } else {
            result = compose(s, brief, { pool, k: kVal, seed: baseSeed + idx * 17 });
        }
        const a = result.analysis;
        Object.assign(rec, {
            title: result.title,
            lyrics: result.lyrics,
            score: a.score.total,
            subscores: a.score.subscores,
            pattern: a.pattern ? {
                total: a.pattern.total,
                scheme: a.pattern.scheme,
                syllables: a.pattern.syllables,
                syllables_exact: a.pattern.syllables_exact,
                missing_sections: a.pattern.missing_sections,
            } : null,
            stats: pick(a.summary, [
                'lines', 'phrases', 'phrases_per_line', 'syllables_per_line',
                'end_rhyme_rate', 'rhyme_density', 'graded_rhyme_density',
                'internal_rhymes_per_line', 'caesura_rhymes', 'multisyllabic_per_line',
                'mosaic_crossword_rhymes', 'cliche_count', 'lines_in_syllable_band',
            ]),
            candidates_evaluated: result.meta.candidates_evaluated ?? 0,
            ms: result.meta.ms ?? 0,
        });
    } catch (err) {
        rec.error = err.message;
    }
    fs.appendFileSync(resultsPath, `${JSON.stringify(rec)}\n`);
}

// Run Sub-Line Structural Transfer evaluation on held-out source skeletons
const nTransfer = Math.min(Number(args['transfer-count']), transferSources.length);
const transferResults = [];
for (let ti = 0; ti < nTransfer; ti++) {
    const src = transferSources[ti];
    const tr = transferStructure(src.lyrics, {
        pool,
        prompt: prompts[ti % prompts.length].prompt,
        genre: 'hip-hop',
        seed: baseSeed + 9000 + ti,
    });
    transferResults.push({
        source_id: src.id,
        source_artist: src.artist,
        fidelity: tr.fidelity,
    });
}

const allRows = fs.readFileSync(resultsPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const summary = summarize(allRows, transferResults, configManifest);
fs.writeFileSync(path.join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
fs.writeFileSync(path.join(outDir, 'summary.md'), `${markdown(summary)}\n`);
console.log(`\n${markdown(summary)}`);

// ---------- Statistical & summary helpers ----------

function stratified(list, n) {
    // Stratify across genres AND prioritize form-targeted prompts first within each genre
    // so subset runs (--limit) always test both rhyme-scheme and syllable-targeted briefs.
    const by = new Map();
    for (const p of list) {
        if (!by.has(p.genre)) by.set(p.genre, []);
        by.get(p.genre).push(p);
    }
    for (const arr of by.values()) {
        arr.sort((a, b) => Number(Boolean(b.targets)) - Number(Boolean(a.targets)));
    }
    const out = [];
    for (let i = 0; out.length < n && out.length < list.length; i++) {
        for (const g of by.values()) if (g[i] && out.length < n) out.push(g[i]);
    }
    return out;
}

function pick(o, keys) { return Object.fromEntries(keys.map((k) => [k, o[k]])); }
function mean(xs) { return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; }
function r1(x, d = 3) { return x == null ? null : Math.round(x * 10 ** d) / 10 ** d; }

/** Paired nonparametric bootstrap 95% CI on mean(A - B) across shared prompt IDs. */
export function pairedBootstrapCI(rowsA, rowsB, metricFn, { iters = 1000, seed = 12345 } = {}) {
    const byIdB = new Map(rowsB.map((r) => [r.id, r]));
    const diffs = [];
    for (const ra of rowsA) {
        const rb = byIdB.get(ra.id);
        if (!rb) continue;
        const va = metricFn(ra);
        const vb = metricFn(rb);
        if (va != null && vb != null) diffs.push(va - vb);
    }
    if (!diffs.length) return null;
    const rand = mulberry32(seed);
    const boot = [];
    for (let b = 0; b < iters; b++) {
        let s = 0;
        for (let i = 0; i < diffs.length; i++) s += diffs[Math.floor(rand() * diffs.length)];
        boot.push(s / diffs.length);
    }
    boot.sort((x, y) => x - y);
    const delta = mean(diffs);
    const lo = boot[Math.floor(0.025 * iters)];
    const hi = boot[Math.floor(0.975 * iters)];
    return {
        n_paired: diffs.length,
        mean_diff: r1(delta, 3),
        ci95: [r1(lo, 3), r1(hi, 3)],
        significant: lo > 0 || hi < 0,
    };
}

function summarize(rows, transfers, manifest) {
    const latest = new Map();
    for (const r of rows) if (!r.error || !latest.has(`${r.id}|${r.system}`)) latest.set(`${r.id}|${r.system}`, r);
    const all = [...latest.values()];
    const systemsSeen = [...new Set(all.map((r) => r.system))];
    const sysOut = {};
    const bySystemRows = {};

    for (const s of systemsSeen) {
        const rs = all.filter((r) => r.system === s);
        const ok = rs.filter((r) => !r.error);
        bySystemRows[s] = ok;
        const tgt = ok.filter((r) => r.pattern);
        sysOut[s] = {
            n: rs.length,
            failures: rs.length - ok.length,
            structural_conformance: r1(mean(ok.map((r) => r.score)), 2),
            pattern_accuracy: r1(mean(tgt.map((r) => r.pattern.total)), 3),
            scheme_accuracy: r1(mean(tgt.map((r) => r.pattern.scheme).filter((x) => x != null)), 3),
            syllable_accuracy: r1(mean(tgt.map((r) => r.pattern.syllables).filter((x) => x != null)), 3),
            syllable_exact_accuracy: r1(mean(tgt.map((r) => r.pattern.syllables_exact).filter((x) => x != null)), 3),
            end_rhyme_rate: r1(mean(ok.map((r) => r.stats.end_rhyme_rate)), 3),
            raplyzer_density: r1(mean(ok.map((r) => r.stats.rhyme_density)), 3),
            graded_rhyme_density: r1(mean(ok.map((r) => r.stats.graded_rhyme_density)), 3),
            internal_rhymes_per_line: r1(mean(ok.map((r) => r.stats.internal_rhymes_per_line)), 3),
            multisyllabic_per_line: r1(mean(ok.map((r) => r.stats.multisyllabic_per_line)), 3),
            phrases_per_line: r1(mean(ok.map((r) => r.stats.phrases_per_line)), 2),
            candidates_evaluated: r1(mean(ok.map((r) => r.candidates_evaluated)), 1),
            ms_mean: r1(mean(ok.map((r) => r.ms)), 1),
        };
    }

    const paired = {};
    if (bySystemRows.subline && bySystemRows.deepbeat) {
        paired.subline_vs_deepbeat = {
            structural_conformance: pairedBootstrapCI(bySystemRows.subline, bySystemRows.deepbeat, (r) => r.score),
            pattern_accuracy: pairedBootstrapCI(bySystemRows.subline, bySystemRows.deepbeat, (r) => r.pattern?.total ?? null),
            internal_rhymes_per_line: pairedBootstrapCI(bySystemRows.subline, bySystemRows.deepbeat, (r) => r.stats.internal_rhymes_per_line),
            end_rhyme_rate: pairedBootstrapCI(bySystemRows.subline, bySystemRows.deepbeat, (r) => r.stats.end_rhyme_rate),
        };
    }
    if (bySystemRows.deepbeat && bySystemRows['line-random']) {
        paired.deepbeat_vs_random = {
            structural_conformance: pairedBootstrapCI(bySystemRows.deepbeat, bySystemRows['line-random'], (r) => r.score),
            end_rhyme_rate: pairedBootstrapCI(bySystemRows.deepbeat, bySystemRows['line-random'], (r) => r.stats.end_rhyme_rate),
        };
    }

    const transferSummary = transfers.length ? {
        n_verses: transfers.length,
        within_1_syllable_rate: r1(mean(transfers.map((t) => t.fidelity.within_1_syllable_rate)), 3),
        mean_syllable_mae: r1(mean(transfers.map((t) => t.fidelity.mean_syllable_mae)), 3),
        stress_contour_similarity: r1(mean(transfers.map((t) => t.fidelity.stress_contour_similarity)), 3),
        rhyme_topology_f1: r1(mean(transfers.map((t) => t.fidelity.rhyme_topology_f1)), 3),
        max_content_word_overlap: r1(Math.max(...transfers.map((t) => t.fidelity.content_word_overlap)), 4),
    } : null;

    return { manifest, systems: sysOut, paired_comparisons: paired, structural_transfer: transferSummary };
}

function markdown(sum) {
    const S = Object.keys(sum.systems);
    const row = (label, key, fmt = (x) => x ?? '–') => `| ${label} | ${S.map((s) => fmt(sum.systems[s][key])).join(' | ')} |`;
    const lines = [
        `# Computational Linguistics Lyric Granularity Benchmark (\`${sum.manifest.config_hash}\`)`,
        '',
        `Analyzer v${sum.manifest.analyzer_version} · Phoneme model v${sum.manifest.phoneme_model_version} · Pool: \`${sum.manifest.pool_source}\` (${sum.manifest.pool_lines} lines, ${sum.manifest.pool_phrases} sub-line phrases). Zero external LLM calls.`,
        '',
        `| Metric | ${S.join(' | ')} |`,
        `|---|${S.map(() => '---').join('|')}|`,
        `| songs (failures) | ${S.map((s) => `${sum.systems[s].n}${sum.systems[s].failures ? ` (${sum.systems[s].failures})` : ''}`).join(' | ')} |`,
        row('structural conformance (0–100)', 'structural_conformance'),
        row('requested pattern accuracy', 'pattern_accuracy'),
        row('  rhyme scheme accuracy', 'scheme_accuracy'),
        row('  syllable accuracy (±1)', 'syllable_accuracy'),
        row('  syllable accuracy (exact)', 'syllable_exact_accuracy'),
        row('end-rhyme rate', 'end_rhyme_rate'),
        row('Raplyzer vowel density (l≥2)', 'raplyzer_density'),
        row('graded graph rhyme density', 'graded_rhyme_density'),
        row('internal rhymes / line', 'internal_rhymes_per_line'),
        row('multisyllabic rhymes / line', 'multisyllabic_per_line'),
        row('sub-line phrases / line', 'phrases_per_line'),
        row('candidates evaluated / song', 'candidates_evaluated'),
        row('mean runtime (ms)', 'ms_mean'),
    ];

    if (Object.keys(sum.paired_comparisons).length) {
        lines.push('', '## Paired Bootstrap 95% Confidence Intervals', '');
        for (const [compName, metrics] of Object.entries(sum.paired_comparisons)) {
            for (const [mKey, st] of Object.entries(metrics)) {
                if (!st) continue;
                lines.push(`- **${compName}** on \`${mKey}\` (n=${st.n_paired}): Δ = **${st.mean_diff >= 0 ? '+' : ''}${st.mean_diff}** [${st.ci95[0]}, ${st.ci95[1]}] ${st.significant ? '(significant)' : '(ns)'}`);
            }
        }
    }

    if (sum.structural_transfer) {
        const t = sum.structural_transfer;
        lines.push(
            '',
            '## Sub-Line Structural Transfer (Lexical Imitation Firewall)',
            '',
            `- **Held-out source verses transferred**: ${t.n_verses}`,
            `- **Sub-line rhyme topology F1**: ${t.rhyme_topology_f1}`,
            `- **Prosodic phrase within ±1 syllable**: ${t.within_1_syllable_rate} (MAE ${t.mean_syllable_mae} syllables)`,
            `- **Stress-contour similarity**: ${t.stress_contour_similarity}`,
            `- **Max content-word overlap with source**: ${t.max_content_word_overlap} (0.0 = strict zero lexical imitation)`,
        );
    }

    return lines.join('\n');
}
