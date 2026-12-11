#!/usr/bin/env node
// Write nested, composition-controlled corpus subsets S1 ⊂ S2 ⊂ ... plus a manifest.
//
//   node corpus/build-nested.js --name mixed \
//       --in data/corpora/mcflow-train.jsonl,data/corpora/gutenberg-songs.jsonl \
//       --strata genre --mix rap=0.5,folk=0.2,popular=0.15,hymn=0.15 \
//       --sizes 1250,2500,5000,10000 --seed 2027
//
// Sizes are in usable lines (what lyrics/corpus.js keeps). --mix auto keeps the pool's own
// stratum proportions. Each subset is written as <out-dir>/<name>-S<k>.jsonl and can be run
// with `node bench/run.js --corpus jsonl:<that file>`. The manifest records input hashes,
// per-subset sha256, counts per stratum, and the nesting check.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { CORPORA, readJsonl, sha256 } from './lib.js';
import { buildNested, parseMix } from './nested.js';

const { values: args } = parseArgs({
    options: {
        name: { type: 'string' },
        in: { type: 'string' },
        sizes: { type: 'string' },
        strata: { type: 'string', default: 'genre' },
        mix: { type: 'string', default: 'auto' },
        seed: { type: 'string', default: '2027' },
        'out-dir': { type: 'string', default: path.join(CORPORA, 'nested') },
        'allow-no-line-breaks': { type: 'boolean', default: false },
    },
});
for (const req of ['name', 'in', 'sizes']) if (!args[req]) throw new Error(`--${req} is required`);
if (!/^[a-z0-9][a-z0-9._-]*$/i.test(args.name)) throw new Error(`--name must be a simple file stem (got ${args.name})`);

const inputs = args.in.split(',').map((p) => p.trim()).filter(Boolean).map((file) => {
    const body = fs.readFileSync(file);
    const rows = readJsonl(file);
    if (!rows.length) throw new Error(`input ${file} has 0 rows`);
    return { file, sha256: sha256(body), rows };
});
const rows = inputs.flatMap((i) => i.rows);
const sizes = args.sizes.split(',').map(Number);
if (sizes.some((s) => !(s > 0) || !Number.isInteger(s))) throw new Error(`--sizes must be positive integers (got ${args.sizes})`);

const result = buildNested(rows, {
    sizes,
    strata: args.strata.split(',').map((s) => s.trim()),
    mix: parseMix(args.mix),
    seed: args.seed,
    requireLineBreaks: !args['allow-no-line-breaks'],
});

fs.mkdirSync(args['out-dir'], { recursive: true });
const subsets = result.subsets.map((s) => {
    const file = path.join(args['out-dir'], `${args.name}-${s.label}.jsonl`);
    const sorted = [...s.rows].sort((a, b) => (a.song_id < b.song_id ? -1 : a.song_id > b.song_id ? 1 : 0));
    const body = sorted.map((r) => JSON.stringify(r)).join('\n') + '\n';
    fs.writeFileSync(file, body);
    return {
        label: s.label,
        target_units: s.size,
        file: path.relative(process.cwd(), file),
        sha256: sha256(body),
        song_ids_sha256: sha256(sorted.map((r) => r.song_id).join('\n')),
        songs: sorted.length,
        units: s.units,
        by_stratum: s.byStratum,
        bench_command: `node bench/run.js --corpus jsonl:${path.relative(process.cwd(), file)} --seeds 10 --out bench/runs/${args.name}-${s.label}`,
    };
});

const manifest = {
    name: args.name,
    created_by: 'corpus/build-nested.js',
    unit: 'usable lines (lyrics/corpus.js lyricLines, >= 4 words)',
    seed: args.seed,
    strata: args.strata,
    mix: args.mix === 'auto' ? { auto: result.mix } : result.mix,
    sizes,
    inputs: inputs.map((i) => ({ file: path.relative(process.cwd(), i.file), sha256: i.sha256, rows: i.rows.length })),
    pool: result.pool,
    dropped: result.dropped,
    nested: true, // buildNested throws otherwise
    subsets,
};
const manifestFile = path.join(args['out-dir'], `${args.name}.manifest.json`);
fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
for (const s of subsets) {
    const mixStr = Object.entries(s.by_stratum).map(([k, v]) => `${k} ${(v.realized_share * 100).toFixed(1)}%`).join(', ');
    console.log(`${s.label}: ${s.songs} songs, ${s.units} lines [${mixStr}] -> ${s.file}`);
}
console.log(`manifest -> ${path.relative(process.cwd(), manifestFile)}`);
