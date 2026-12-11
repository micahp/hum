#!/usr/bin/env node
// Re-score source overlap of a finished run with the common / distinctive / substantial classes
// (lyrics/overlap.js) without touching the run's own results.
//
//   node bench/overlap-audit.js <run-dir> [--reference file.jsonl ...] [--mcflow dir]
//
// Rebuilds the source index from the corpus named in the run manifest and refuses to run if the
// corpus hash differs from the manifest. A --reference cohort (text written outside Hum) is
// scored against the same corpus as an external control: it never saw the corpus, so its
// matches show what chance overlap looks like for fluent text.
// Writes <run-dir>/overlap-audit.json and prints a table.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadCorpus } from '../lyrics/corpus.js';
import { buildSourceIndex, sourceOverlap, OVERLAP_DEFAULTS } from '../lyrics/overlap.js';

const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: { reference: { type: 'string', multiple: true, default: [] }, mcflow: { type: 'string' } },
});
const run = positionals[0];
if (!run) { console.error('usage: node bench/overlap-audit.js <run-dir> [--reference file.jsonl]'); process.exit(1); }
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const manifest = JSON.parse(fs.readFileSync(path.join(run, 'manifest.json'), 'utf8'));
const corpus = loadCorpus(manifest.corpus, { mcflowDir: args.mcflow || path.join(root, 'data/mcflow/Humdrum') });
if (corpus.sha256 !== manifest.corpus_sha256) throw new Error(`corpus ${manifest.corpus} hash ${corpus.sha256} != manifest ${manifest.corpus_sha256}`);
const index = buildSourceIndex(corpus.rawLines);

const rows = fs.readFileSync(path.join(run, 'results.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    .filter((r) => !r.error && r.config_hash === manifest.config_hash && r.lyrics);
for (const ref of args.reference) {
    const name = `ref:${path.basename(ref).replace(/\.jsonl?$/, '')}`;
    for (const l of fs.readFileSync(ref, 'utf8').split('\n').filter(Boolean)) rows.push({ ...JSON.parse(l), system: name });
}

const KEYS = ['verbatim_line_rate', 'ngram_copy_rate', 'common_ngram_copy_rate', 'distinctive_ngram_copy_rate', 'substantial_copy_word_rate'];
const agg = new Map();
for (const r of rows) {
    const o = sourceOverlap(r.lyrics, index);
    const a = agg.get(r.system) || { n: 0, with_substantial: 0, sums: Object.fromEntries(KEYS.map((k) => [k, 0])) };
    a.n++;
    if (o.substantial_spans > 0) a.with_substantial++;
    for (const k of KEYS) a.sums[k] += o[k] ?? 0;
    agg.set(r.system, a);
}
const table = [...agg.entries()].map(([system, a]) => ({
    system, songs: a.n, songs_with_substantial_span: a.with_substantial / a.n,
    ...Object.fromEntries(KEYS.map((k) => [k, a.sums[k] / a.n])),
}));
const out = { run, corpus: manifest.corpus, corpus_sha256: corpus.sha256, thresholds: OVERLAP_DEFAULTS, n_index_ngrams: index.size, table };
fs.writeFileSync(path.join(run, 'overlap-audit.json'), JSON.stringify(out, null, 2));
const f = (x) => x.toFixed(3);
console.log(`${run}  corpus=${manifest.corpus}  thresholds=${JSON.stringify(OVERLAP_DEFAULTS)}`);
console.log('system                 songs  verbatim  4gram  common  distinct  substantial_words  songs_w_substantial');
for (const t of table) console.log(`${t.system.padEnd(22)} ${String(t.songs).padStart(5)}  ${f(t.verbatim_line_rate)}    ${f(t.ngram_copy_rate)}  ${f(t.common_ngram_copy_rate)}   ${f(t.distinctive_ngram_copy_rate)}     ${f(t.substantial_copy_word_rate)}              ${f(t.songs_with_substantial_span)}`);
