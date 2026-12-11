#!/usr/bin/env node
// Computational Linguistics Benchmark (100% offline, zero external LLM calls):
//
//   node bench/run.js --corpus mcflow-all --seeds 10 --out bench/runs/E2
//
// Evaluates, for one generation corpus at a time:
//   1. Line-level vs. sub-line composition (`line-random`, `deepbeat`, `subline`) plus the
//      shipped `template` generator as a reference floor, over form-constrained briefs
//      (`bench/prompts.json`, set "form") and meaning/story/originality briefs
//      (`bench/prompts-semantic.json`, set "meaning"), N seeds each.
//   2. Copying: share of output that is verbatim / near-verbatim source text.
//   3. Sub-line structural transfer with a 0% content-word overlap firewall.
//   4. Immutable run manifests (SHA-256 config hash incl. corpus hash, seeds, prompt text).
//   5. Paired bootstrap 95% CIs, resampling PROMPTS (seeds are averaged inside a prompt).
//
// Corpora (see lyrics/corpus.js): builtin (E0), mcflow-train (E1), mcflow-all (E2), jsonl:<path>.
// External LLM outputs can be scored as a reference with --reference <file.jsonl>
// ({ id, title?, lyrics } per line); they are never generated or required here.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ANALYZER_VERSION, analyze } from '../lyrics/analyze.js';
import { PHONEME_MODEL } from '../lyrics/rhyme.js';
import {
    compose, transferStructure, buildCompositionPool,
    mulberry32, hashSeed, extractKeywords,
} from '../lyrics/compose.js';
import { loadMCFlowCorpus } from '../lyrics/mcflow.js';
import { splitArtists } from '../lyrics/fit_phonemes.js';
import { loadCorpus } from '../lyrics/corpus.js';
import { buildSourceIndex, sourceOverlap, keywordCoverage, keywordCoverageV2, KEYWORD_METRIC_VERSIONS, OVERLAP_DEFAULTS } from '../lyrics/overlap.js';
import { filterPool } from '../lyrics/content.js';
import { EXPERIMENT_SYSTEMS, EXPERIMENTS_VERSION, runExperimentSystem, prepareExperiments } from '../lyrics/experiments.js';
import { execFileSync } from 'node:child_process';
import { templatePlan } from '../server/writer.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const { values: args } = parseArgs({
    options: {
        systems: { type: 'string', default: 'line-random,deepbeat,subline,template' },
        prompts: { type: 'string', default: path.join(here, 'prompts.json') },
        'extra-prompts': { type: 'string', default: path.join(here, 'prompts-semantic.json') },
        limit: { type: 'string' }, // applies to --prompts (the form set) only
        genre: { type: 'string' },
        out: { type: 'string' },
        reference: { type: 'string', multiple: true, default: [] },
        k: { type: 'string', default: '64' },
        seed: { type: 'string', default: '2027' },
        seeds: { type: 'string', default: '1' },
        corpus: { type: 'string', default: 'mcflow-train' },
        mcflow: { type: 'string' }, // MCFlow Humdrum directory
        'transfer-count': { type: 'string', default: '12' },
        // Generation-time content policy (lyrics/content.js). Default off: the frozen baseline is unfiltered.
        'content-policy': { type: 'string', default: 'off' },
    },
});

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- prompts ----------
const readPrompts = (file, set) => JSON.parse(fs.readFileSync(file, 'utf8')).map((p) => ({ ...p, set }));
let prompts = readPrompts(args.prompts, 'form');
if (args.genre) prompts = prompts.filter((p) => p.genre === args.genre);
if (args.limit) prompts = stratified(prompts, Number(args.limit));
if (args['extra-prompts']) {
    let extra = readPrompts(args['extra-prompts'], 'meaning');
    if (args.genre) extra = extra.filter((p) => p.genre === args.genre);
    prompts = prompts.concat(extra);
}
if (!prompts.length) throw new Error('Benchmark resolved 0 prompts after filtering.');
if (new Set(prompts.map((p) => p.id)).size !== prompts.length) throw new Error('Duplicate prompt ids across prompt files.');
const promptKeywords = new Map(prompts.map((p) => [p.id, extractKeywords(p.prompt)]));

// ---------- corpus ----------
const defaultMCFlow = path.resolve(here, '../data/mcflow/Humdrum');
const mcflowDir = args.mcflow || (fs.existsSync(defaultMCFlow) ? defaultMCFlow : null);
if (args.mcflow && !fs.existsSync(args.mcflow)) {
    throw new Error(`Requested --mcflow directory does not exist: ${args.mcflow}`);
}
const corpus = loadCorpus(args.corpus, { mcflowDir });

// Held-out MCFlow verses are the structural-transfer sources (valid for any corpus).
const transferSources = [];
if (mcflowDir) {
    const { songs } = loadMCFlowCorpus(mcflowDir);
    const { testSongs } = splitArtists(songs, { folds: 5, testFold: 0 });
    for (const ts of testSongs) {
        const vLines = ts.lines.filter((l) => l.verse === 0 && l.text.split(/\s+/).length >= 4).slice(0, 4);
        if (vLines.length === 4) {
            transferSources.push({ id: ts.id, artist: ts.artist, lyrics: vLines.map((l) => l.text).join('\n') });
        }
    }
}
if (!transferSources.length) {
    throw new Error('No structural-transfer sources: stage MCFlow at data/mcflow/Humdrum or pass --mcflow.');
}

const tPool = Date.now();
const basePool = buildCompositionPool(corpus.rawLines);
const pool = filterPool(basePool, args['content-policy']);
const poolBuildMs = Date.now() - tPool;
const sourceIndex = buildSourceIndex(corpus.rawLines);
const rssAfterPoolMb = Math.round(process.memoryUsage().rss / 1048576);

const systems = args.systems.split(',').map((s) => s.trim()).filter(Boolean);
const kVal = Number(args.k);
const baseSeed = Number(args.seed);
const nSeeds = Number(args.seeds);
if (!(nSeeds >= 1)) throw new Error(`--seeds must be >= 1 (got ${args.seeds})`);

// Every input that can change a generated lyric is hashed into the config: prompt objects in full,
// corpus, pool, policy, options, and the source of every module that generates or scores. A
// resumed run with any of these changed is refused. Git state is recorded but kept out of the hash.
const root = path.resolve(here, '..');
const fileSha = (rel) => sha256(fs.readFileSync(path.join(root, rel)));
const IMPLEMENTATION_FILES = [
    ...fs.readdirSync(path.join(root, 'lyrics')).filter((f) => /\.(js|json)$/.test(f)).sort().map((f) => `lyrics/${f}`),
    'server/writer.js', 'bench/run.js', 'package-lock.json',
];
const implementation = Object.fromEntries(IMPLEMENTATION_FILES.map((f) => [f, fileSha(f).slice(0, 16)]));
const experimentInputs = prepareExperiments({ systems: args.systems.split(',').map((x) => x.trim()), root });
const configManifest = {
    benchmark_version: '4.0.0',
    experiments_version: EXPERIMENTS_VERSION,
    node_version: process.version,
    implementation,
    experiment_inputs: experimentInputs.manifest,
    metric_versions: { ...KEYWORD_METRIC_VERSIONS, overlap_thresholds: OVERLAP_DEFAULTS },
    content_policy: args['content-policy'],
    content_removed: pool.content_removed || { lines: 0, phrases: 0 },
    prompt_files: [args.prompts, args['extra-prompts']].filter(Boolean).map((f) => ({ file: path.relative(root, path.resolve(f)), sha256: sha256(fs.readFileSync(f)).slice(0, 16) })),
    prompt_filter: { limit: args.limit ?? null, genre: args.genre ?? null },
    prompts_full_sha256: sha256(JSON.stringify(prompts)),
    transfer_count: Number(args['transfer-count']),
    references: args.reference.map((f) => ({ file: path.relative(root, path.resolve(f)), sha256: sha256(fs.readFileSync(f)).slice(0, 16) })),
    analyzer_version: ANALYZER_VERSION,
    phoneme_model_version: PHONEME_MODEL.version,
    phoneme_model_dataset_sha256: PHONEME_MODEL.provenance.dataset_sha256,
    prompts_sha256: sha256(JSON.stringify(prompts.map((p) => [p.id, p.prompt, p.targets || null]))),
    n_prompts: prompts.length,
    corpus: corpus.id,
    corpus_sha256: corpus.sha256,
    corpus_songs: corpus.songs,
    corpus_lines: corpus.lines,
    corpus_heldout_valid: Boolean(corpus.heldout_valid),
    pool_lines: pool.lines.length,
    pool_phrases: pool.phrases.length,
    systems,
    k: kVal,
    seed: baseSeed,
    seeds: nSeeds,
};
const configHash = sha256(JSON.stringify(configManifest)).slice(0, 16);
configManifest.config_hash = configHash;
let git = { commit: null, dirty: null };
try {
    git = {
        commit: execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
        dirty: execFileSync('git', ['-C', root, 'status', '--porcelain', '--', 'lyrics', 'bench/run.js', 'server/writer.js'], { encoding: 'utf8' }).trim().length > 0,
    };
} catch { /* not a git checkout: recorded as null */ }
configManifest.provenance = { git };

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

const nn = (xs) => xs.filter((x) => x != null && Number.isFinite(x));

// One definition per reported metric; `targeted` metrics only exist on form-constrained prompts.
const METRICS = {
    structural_conformance: (r) => r.score,
    pattern_accuracy: (r) => r.pattern?.total ?? null,
    scheme_accuracy: (r) => r.pattern?.scheme ?? null,
    syllable_accuracy: (r) => r.pattern?.syllables ?? null,
    syllable_exact_accuracy: (r) => r.pattern?.syllables_exact ?? null,
    end_rhyme_rate: (r) => r.stats.end_rhyme_rate,
    raplyzer_density: (r) => r.stats.rhyme_density,
    graded_rhyme_density: (r) => r.stats.graded_rhyme_density,
    internal_rhymes_per_line: (r) => r.stats.internal_rhymes_per_line,
    multisyllabic_per_line: (r) => r.stats.multisyllabic_per_line,
    phrases_per_line: (r) => r.stats.phrases_per_line,
    verbatim_line_rate: (r) => r.overlap?.verbatim_line_rate ?? null,
    ngram_copy_rate: (r) => r.overlap?.ngram_copy_rate ?? null,
    near_copy_line_rate: (r) => r.overlap?.near_copy_line_rate ?? null,
    longest_copied_run: (r) => r.overlap?.longest_copied_run ?? null,
    keyword_coverage: (r) => r.keyword_coverage,
    keyword_coverage_v2: (r) => r.keyword_coverage_v2 ?? null,
    distinctive_ngram_copy_rate: (r) => r.overlap?.distinctive_ngram_copy_rate ?? null,
    substantial_copy_word_rate: (r) => r.overlap?.substantial_copy_word_rate ?? null,
    candidates_evaluated: (r) => r.candidates_evaluated,
    ms: (r) => r.ms,
};

const PAIRS = [['subline', 'deepbeat'], ['deepbeat', 'line-random'], ['subline', 'line-random']];
const PAIRED_METRICS = [
    'structural_conformance', 'pattern_accuracy', 'syllable_exact_accuracy', 'end_rhyme_rate',
    'internal_rhymes_per_line', 'ngram_copy_rate', 'distinctive_ngram_copy_rate', 'keyword_coverage', 'keyword_coverage_v2',
];
// Every experimental condition is also compared against the frozen subline composer (R0).
for (const s of Object.keys(EXPERIMENT_SYSTEMS)) PAIRS.push([s, 'subline']);

const done = new Set();
if (fs.existsSync(resultsPath)) {
    for (const line of fs.readFileSync(resultsPath, 'utf8').split('\n').filter(Boolean)) {
        const r = JSON.parse(line);
        if (!r.error && r.config_hash === configHash) done.add(`${r.id}|${r.system}|${r.seed_idx}`);
    }
}

const jobs = [];
for (const p of prompts) {
    for (const s of systems) {
        for (let si = 0; si < nSeeds; si++) {
            if (!done.has(`${p.id}|${s}|${si}`)) jobs.push({ p, s, si });
        }
    }
}
for (const ref of args.reference) {
    const name = path.basename(ref).replace(/\.jsonl?$/, '');
    const rows = fs.readFileSync(ref, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    for (const row of rows) {
        const p = prompts.find((x) => x.id === row.id);
        if (p && !done.has(`${p.id}|ref:${name}|0`)) jobs.push({ p, s: `ref:${name}`, si: 0, row });
    }
}

console.log(`Config ${configHash} · corpus ${corpus.id} (${corpus.songs || 'n/a'} songs, ${corpus.lines} lines) · ${jobs.length} pending runs (${prompts.length} prompts × ${systems.join(', ')} × ${nSeeds} seeds) · pool ${pool.lines.length} lines / ${pool.phrases.length} phrases built in ${poolBuildMs} ms → ${path.relative(process.cwd(), outDir)}`);

for (const { p, s, si, row } of jobs) {
    const brief = { prompt: p.prompt, genre: p.genre, title: p.title, targets: p.targets, structure: p.structure };
    const rec = {
        config_hash: configHash,
        id: p.id,
        set: p.set,
        genre: p.genre,
        system: s,
        seed_idx: si,
        targeted: Boolean(p.targets),
    };
    try {
        let result;
        const opts = { genre: p.genre, targets: p.targets, structure: p.structure };
        if (row) {
            result = { title: row.title || '', lyrics: row.lyrics, analysis: analyze(row.lyrics, { ...opts, title: row.title }), meta: { candidates_evaluated: 0, ms: 0 } };
        } else if (s === 'template') {
            const t0 = Date.now();
            const plan = templatePlan({ idea: p.prompt, title: p.title, style: p.genre });
            result = { title: plan.title, lyrics: plan.lyrics, analysis: analyze(plan.lyrics, { ...opts, title: plan.title }), meta: { candidates_evaluated: 0, ms: Date.now() - t0 } };
        } else if (EXPERIMENT_SYSTEMS[s]) {
            result = runExperimentSystem(s, brief, { pool, k: kVal, seed: hashSeed(`${baseSeed}:${p.id}:${si}`), inputs: experimentInputs });
        } else {
            // Same seed for every system on a (prompt, seed) pair: common random numbers.
            result = compose(s, brief, { pool, k: kVal, seed: hashSeed(`${baseSeed}:${p.id}:${si}`) });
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
            overlap: sourceOverlap(result.lyrics, sourceIndex),
            keyword_coverage: keywordCoverage(result.lyrics, promptKeywords.get(p.id)),
            keyword_coverage_v2: keywordCoverageV2(result.lyrics, promptKeywords.get(p.id)),
            experiment: result.meta.experiment ?? null,
            candidates_evaluated: result.meta.candidates_evaluated ?? 0,
            ms: result.meta.ms ?? 0,
        });
    } catch (err) {
        rec.error = err.message;
    }
    fs.appendFileSync(resultsPath, `${JSON.stringify(rec)}\n`);
}

// Sub-line structural transfer on held-out source skeletons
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
    transferResults.push({ source_id: src.id, source_artist: src.artist, fidelity: tr.fidelity });
}

const allRows = fs.readFileSync(resultsPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    .filter((r) => r.config_hash === configHash);
const runtime = {
    pool_build_ms: poolBuildMs,
    rss_after_pool_mb: rssAfterPoolMb,
    peak_rss_mb: Math.round(process.resourceUsage().maxRSS / 1024),
    note: 'peak_rss_mb covers this process only (pool + index + generation)',
};
const summary = summarize(allRows, transferResults, configManifest, runtime);
fs.writeFileSync(path.join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
fs.writeFileSync(path.join(outDir, 'summary.md'), `${markdown(summary)}\n`);
fs.writeFileSync(path.join(outDir, 'lyrics.md'), `${lyricsMarkdown(allRows, prompts)}\n`);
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
/** Average each metric over seeds inside a prompt, so the unit of resampling is the prompt. */
function perPromptMeans(rows) {
    const by = new Map();
    for (const r of rows) {
        if (!by.has(r.id)) by.set(r.id, []);
        by.get(r.id).push(r);
    }
    return [...by.entries()].map(([id, rs]) => ({
        id,
        m: Object.fromEntries(Object.entries(METRICS).map(([k, f]) => [k, mean(nn(rs.map(f)))])),
    }));
}

/** Paired nonparametric bootstrap 95% CI on mean(A - B) across shared prompt ids. */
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

function systemTable(rows) {
    const out = {};
    for (const s of [...new Set(rows.map((r) => r.system))]) {
        const rs = rows.filter((r) => r.system === s);
        const ok = rs.filter((r) => !r.error);
        out[s] = { n: rs.length, failures: rs.length - ok.length };
        for (const [k, f] of Object.entries(METRICS)) {
            out[s][k] = r1(mean(nn(ok.map(f))), k === 'ms' || k === 'candidates_evaluated' ? 1 : 3);
        }
        out[s].structural_conformance = r1(mean(nn(ok.map(METRICS.structural_conformance))), 2);
    }
    return out;
}

function summarize(rows, transfers, manifest, runtime) {
    const latest = new Map();
    for (const r of rows) {
        const key = `${r.id}|${r.system}|${r.seed_idx}`;
        if (!r.error || !latest.has(key)) latest.set(key, r);
    }
    const all = [...latest.values()];
    const sets = [...new Set(all.map((r) => r.set))];

    const paired = {};
    for (const scope of ['all', ...sets]) {
        const rs = scope === 'all' ? all : all.filter((r) => r.set === scope);
        const bySys = {};
        for (const s of new Set(rs.map((r) => r.system))) bySys[s] = perPromptMeans(rs.filter((r) => r.system === s && !r.error));
        for (const [a, b] of PAIRS) {
            if (!bySys[a] || !bySys[b]) continue;
            const key = `${a}_vs_${b}`;
            paired[key] ??= {};
            paired[key][scope] = Object.fromEntries(PAIRED_METRICS.map((m) => [m, pairedBootstrapCI(bySys[a], bySys[b], (r) => r.m[m])]));
        }
    }

    const transferSummary = transfers.length ? {
        n_verses: transfers.length,
        within_1_syllable_rate: r1(mean(transfers.map((t) => t.fidelity.within_1_syllable_rate)), 3),
        mean_syllable_mae: r1(mean(transfers.map((t) => t.fidelity.mean_syllable_mae)), 3),
        stress_contour_similarity: r1(mean(transfers.map((t) => t.fidelity.stress_contour_similarity)), 3),
        rhyme_topology_f1: r1(mean(transfers.map((t) => t.fidelity.rhyme_topology_f1)), 3),
        max_content_word_overlap: r1(Math.max(...transfers.map((t) => t.fidelity.content_word_overlap)), 4),
        sources_held_out_from_corpus: Boolean(manifest.corpus_heldout_valid) || manifest.corpus === 'builtin',
    } : null;

    return {
        manifest,
        runtime,
        systems: systemTable(all),
        by_set: Object.fromEntries(sets.map((s) => [s, systemTable(all.filter((r) => r.set === s))])),
        paired_comparisons: paired,
        structural_transfer: transferSummary,
    };
}

function markdown(sum) {
    const S = Object.keys(sum.systems);
    const m = sum.manifest;
    const fmt = (x) => x ?? '–';
    const row = (label, key) => `| ${label} | ${S.map((s) => fmt(sum.systems[s][key])).join(' | ')} |`;
    const lines = [
        `# Lyric Composition Benchmark — corpus \`${m.corpus}\` (\`${m.config_hash}\`)`,
        '',
        `Analyzer v${m.analyzer_version} · Phoneme model v${m.phoneme_model_version} · Corpus: ${m.corpus_songs || 'n/a'} songs, ${m.corpus_lines} lines → pool ${m.pool_lines} lines / ${m.pool_phrases} phrases · ${m.n_prompts} prompts × ${m.seeds} seed(s) · k=${m.k} · held-out-valid corpus: **${m.corpus_heldout_valid ? 'yes' : 'no'}**. Zero external LLM calls.`,
        '',
        `Runtime: pool build ${sum.runtime.pool_build_ms} ms · RSS after pool ${sum.runtime.rss_after_pool_mb} MB · peak RSS ${sum.runtime.peak_rss_mb} MB.`,
        '',
        `| Metric | ${S.join(' | ')} |`,
        `|---|${S.map(() => '---').join('|')}|`,
        `| songs (failures) | ${S.map((s) => `${sum.systems[s].n}${sum.systems[s].failures ? ` (${sum.systems[s].failures})` : ''}`).join(' | ')} |`,
        row('structural conformance (0–100)', 'structural_conformance'),
        row('requested pattern accuracy (form prompts)', 'pattern_accuracy'),
        row('  rhyme scheme accuracy', 'scheme_accuracy'),
        row('  syllable accuracy (±1)', 'syllable_accuracy'),
        row('  syllable accuracy (exact)', 'syllable_exact_accuracy'),
        row('end-rhyme rate', 'end_rhyme_rate'),
        row('Raplyzer vowel density (l≥2)', 'raplyzer_density'),
        row('graded graph rhyme density', 'graded_rhyme_density'),
        row('internal rhymes / line', 'internal_rhymes_per_line'),
        row('multisyllabic rhymes / line', 'multisyllabic_per_line'),
        row('sub-line phrases / line', 'phrases_per_line'),
        row('prompt keyword coverage v1 (legacy, counts "song"/"about")', 'keyword_coverage'),
        row('prompt keyword coverage v2 (boilerplate removed)', 'keyword_coverage_v2'),
        row('verbatim source lines', 'verbatim_line_rate'),
        row('copied 4-gram windows', 'ngram_copy_rate'),
        row('near-copy lines (≥80% words in copied 4-grams)', 'near_copy_line_rate'),
        row('longest copied run (words)', 'longest_copied_run'),
        row('distinctive copied 4-grams', 'distinctive_ngram_copy_rate'),
        row('words in substantial copied spans', 'substantial_copy_word_rate'),
        row('candidates evaluated / song', 'candidates_evaluated'),
        row('mean runtime (ms)', 'ms'),
    ];

    const sets = Object.keys(sum.by_set);
    if (sets.length > 1) {
        lines.push('', '## By prompt set', '');
        for (const set of sets) {
            const T = sum.by_set[set];
            lines.push(`**${set}** — ${S.map((s) => `${s}: conformance ${fmt(T[s]?.structural_conformance)}, keywords ${fmt(T[s]?.keyword_coverage)}, copied 4-grams ${fmt(T[s]?.ngram_copy_rate)}`).join(' · ')}`, '');
        }
    }

    if (Object.keys(sum.paired_comparisons).length) {
        lines.push('', '## Paired bootstrap 95% CIs (resampling prompts; seeds averaged within a prompt)', '');
        for (const [name, scopes] of Object.entries(sum.paired_comparisons)) {
            for (const [scope, metrics] of Object.entries(scopes)) {
                if (scope !== 'all') continue;
                for (const [mKey, st] of Object.entries(metrics)) {
                    if (!st) continue;
                    lines.push(`- **${name}** \`${mKey}\` (n=${st.n_paired}): Δ = **${st.mean_diff >= 0 ? '+' : ''}${st.mean_diff}** [${st.ci95[0]}, ${st.ci95[1]}] ${st.significant ? '(significant)' : '(ns)'}`);
                }
            }
        }
    }

    if (sum.structural_transfer) {
        const t = sum.structural_transfer;
        lines.push(
            '',
            '## Sub-line structural transfer (lexical imitation firewall)',
            '',
            `- Source verses transferred: ${t.n_verses} (held out from the generation corpus: ${t.sources_held_out_from_corpus ? 'yes' : '**no**'})`,
            `- Rhyme topology F1: ${t.rhyme_topology_f1}`,
            `- Prosodic phrase within ±1 syllable: ${t.within_1_syllable_rate} (MAE ${t.mean_syllable_mae})`,
            `- Stress-contour similarity: ${t.stress_contour_similarity}`,
            `- Max content-word overlap with source: ${t.max_content_word_overlap}`,
        );
    }
    return lines.join('\n');
}

/** Seed-0 output of every system for every prompt, for human reading and blind-packet building. */
function lyricsMarkdown(rows, prompts) {
    const out = ['# Generated lyrics (seed 0)', ''];
    for (const p of prompts) {
        out.push(`## ${p.id} — ${p.prompt}`, '');
        for (const r of rows.filter((x) => x.id === p.id && x.seed_idx === 0 && !x.error)) {
            out.push(`### ${r.system}`, '', '```', r.lyrics, '```', '');
        }
    }
    return out.join('\n');
}
