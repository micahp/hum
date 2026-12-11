#!/usr/bin/env node
// C03/C08 development pilot: discovery vs realization vs constrained realization.
//
//   node bench/creativity/run.js [--out bench/runs/creativity-dev1] [--seeds 3] [--k 64] [--no-ngram]
//
// DEV ONLY: reads bench/creativity/dev-families.jsonl. The sealed test families are never read here.
// Tasks:  T1 discovery (inventory | gloss) scored against the oracle relations
//         T2 realization from a frame, no form constraints
//         T3 realization under the family's frozen rhyme anchor and syllable window
// Frames: oracle (independently authored relations[0]) | inventory | gloss (T1 output) | none
// Systems: realize.js variants legacy | notags | morph | compat; ngram baseline (no mapping, or oracle
//          ground words as constraints); concept-map end to end (lyrics/concept.js v1.0.0, unchanged).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { realize, VARIANTS, REALIZE_VERSION, rhymeAgainst, syllables } from '../../lyrics/realize.js';
import { discoverInventory, discoverGloss, DISCOVER_VERSION } from '../../lyrics/discover.js';
import { trainTrigram, loadTrainingTexts, generateConstrained, NGRAM_VERSION } from '../../lyrics/ngram.js';
import { composeConcept } from '../../lyrics/concept.js';
import { loadWordNet } from '../../lyrics/wordnet.js';
import { makeMorph } from '../../lyrics/morph.js';
import { lemmatize } from '../../lyrics/referential.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { values: args } = parseArgs({ options: { out: { type: 'string', default: path.join(root, 'bench/runs/creativity-dev1') }, seeds: { type: 'string', default: '3' }, k: { type: 'string', default: '64' }, 'no-ngram': { type: 'boolean', default: false } } });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const K = Number(args.k);
const SEEDS = Array.from({ length: Number(args.seeds) }, (_, i) => i + 1);
const devFile = path.join(root, 'bench/creativity/dev-families.jsonl');
const fams = fs.readFileSync(devFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const wn = loadWordNet();
if (!wn) throw new Error('WordNet missing: data/referential/wordnet/dict (see docs/CREATIVITY-PILOT.md)');
const simFile = path.join(root, 'data/referential/similes-pg.json');
const similes = JSON.parse(fs.readFileSync(simFile, 'utf8'));
const morph = makeMorph(wn);

let lm = null;
let lmFiles = [];
if (!args['no-ngram']) {
    const dir = path.join(root, 'data/corpora/raw/pg-books');
    lmFiles = fs.readdirSync(dir).sort().slice(0, 25).map((f) => path.join(dir, f));
    const songs = fs.readFileSync(path.join(root, 'data/corpora/gutenberg-songs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).lyrics);
    lm = trainTrigram([...loadTrainingTexts(lmFiles), ...songs]);
}

const IMPL = ['lyrics/realize.js', 'lyrics/discover.js', 'lyrics/ngram.js', 'lyrics/morph.js', 'lyrics/wordnet.js', 'lyrics/concept.js', 'lyrics/mappings.js', 'lyrics/rhyme.js', 'lyrics/phonetics.js', 'lyrics/referential.js', 'bench/creativity/run.js'];
const manifest = {
    pilot: 'C03/C08 dev pilot 1', split: 'dev', created_at: new Date().toISOString(), node_version: process.version,
    versions: { realize: REALIZE_VERSION, discover: DISCOVER_VERSION, ngram: NGRAM_VERSION },
    inputs: {
        dev_families: { file: 'bench/creativity/dev-families.jsonl', sha256: sha(fs.readFileSync(devFile)) },
        wordnet_data_noun_sha16: wn.sha256,
        similes: { file: 'data/referential/similes-pg.json', sha256: sha(fs.readFileSync(simFile)), instances: similes.instances },
        ngram_training: { books: lmFiles.map((f) => path.basename(f)), songs: 'data/corpora/gutenberg-songs.jsonl', tokens: lm?.total ?? null },
    },
    implementation: Object.fromEntries(IMPL.map((f) => [f, sha(fs.readFileSync(path.join(root, f))).slice(0, 16)])),
    seeds: SEEDS, k: K,
    sealed_test_read: false,
};
manifest.config_hash = sha(JSON.stringify({ ...manifest, created_at: null })).slice(0, 16);

const contentLemmas = (s) => new Set((String(s || '').toLowerCase().match(/[a-z']+/g) || []).filter((w) => w.length > 3).map((w) => lemmatize(w) || w));
const oracleBag = (f) => { const b = new Set(); for (const r of f.relations) for (const x of [r.ground, ...(r.correspondences || []).flat()]) for (const w of contentLemmas(x)) b.add(w); return b; };

function measure(text, f, task) {
    if (!text) return { produced: false };
    const lw = contentLemmas(text);
    const has = (term) => [...contentLemmas(term)].some((w) => lw.has(w)) || String(text).toLowerCase().includes(String(term).toLowerCase());
    const bag = oracleBag(f);
    const groundHit = [...lw].filter((w) => bag.has(w) && !contentLemmas(`${f.tenor} ${f.vehicle}`).has(w));
    const syl = syllables(text);
    const rh = rhymeAgainst(text, f.constraints.rhyme_anchor);
    const ws = String(text).toLowerCase().match(/[a-z']+/g) || [];
    return {
        produced: true, syllables: syl,
        syllables_in_window: syl >= f.constraints.syllables[0] && syl <= f.constraints.syllables[1],
        syllable_error: syl < f.constraints.syllables[0] ? f.constraints.syllables[0] - syl : syl > f.constraints.syllables[1] ? syl - f.constraints.syllables[1] : 0,
        rhyme_ok: rh.ok, rhyme_score: +rh.score.toFixed(3), rhyme_multi: +rh.multi.toFixed(3),
        tenor_present: has(f.tenor), vehicle_present: has(f.vehicle),
        oracle_ground_words: groundHit.length,
        lm_logp_per_word: lm ? +(ws.reduce((s, w, i) => s + lm.logp(ws[i - 2] || '<s>', ws[i - 1] || '<s>', w), 0) / Math.max(1, ws.length)).toFixed(3) : null,
        task,
    };
}

fs.mkdirSync(args.out, { recursive: true });
const rows = [];
const push = (r) => rows.push(r);
const discovery = [];
for (const f of fams) {
    const disc = { inventory: discoverInventory(f), gloss: discoverGloss(f, { wn, similes }) };
    const bag = oracleBag(f);
    for (const [m, d] of Object.entries(disc)) {
        const hit = d ? d.ground_words.some((w) => [...contentLemmas(w)].some((x) => bag.has(x))) : false;
        discovery.push({ family: f.id, method: m, produced: Boolean(d), ground: d?.ground ?? null, evidence: d?.evidence ?? null, matches_oracle: hit });
    }
    const frames = {
        oracle: { tenor: f.tenor, vehicle: f.vehicle, ground: f.relations[0].ground, correspondences: f.relations[0].correspondences },
        inventory: { tenor: f.tenor, vehicle: f.vehicle, ground: disc.inventory?.ground ?? null, correspondences: [] },
        gloss: { tenor: f.tenor, vehicle: f.vehicle, ground: disc.gloss?.ground ?? null, correspondences: [] },
    };
    for (const [src, frame] of Object.entries(frames)) {
        for (const v of VARIANTS) {
            const u = realize(frame, { variant: v, wn, similes });
            push({ family: f.id, system: `realize:${v}`, frame: src, discovered: src === 'oracle' || Boolean(frame.ground), task: 'T2', seed: 0, text: u.text, ms: u.ms, candidates_evaluated: u.candidates_evaluated, ...measure(u.text, f, 'T2') });
            for (const seed of SEEDS) {
                const c = realize(frame, { variant: v, constraints: f.constraints, k: K, seed, wn, similes });
                push({ family: f.id, system: `realize:${v}`, frame: src, discovered: src === 'oracle' || Boolean(frame.ground), task: 'T3', seed, text: c.text, ms: c.ms, candidates_evaluated: c.candidates_evaluated, addition: c.used?.addition ?? null, ...measure(c.text, f, 'T3') });
            }
        }
    }
    if (lm) {
        const span = [f.tenor.toLowerCase().split(/\s+/), ['like', ...morph.article(f.vehicle.toLowerCase()).split(/\s+/)]];
        const g = [...contentLemmas(f.relations[0].ground)].slice(0, 2);
        for (const [src, req] of [['none', span], ['oracle', [...span, ...(g.length ? [g] : [])]]]) {
            const u = generateConstrained(lm, { required: req });
            push({ family: f.id, system: 'ngram', frame: src, task: 'T2', seed: 0, text: u.text, ms: u.ms, candidates_evaluated: u.candidates_evaluated, ...measure(u.text, f, 'T2') });
            const c = generateConstrained(lm, { required: req, constraints: f.constraints });
            push({ family: f.id, system: 'ngram', frame: src, task: 'T3', seed: 1, text: c.text, ms: c.ms, candidates_evaluated: c.candidates_evaluated, ...measure(c.text, f, 'T3') });
        }
    }
    // the existing concept-first system end to end, as shipped (brief text only, its own inventory)
    const cm = composeConcept({ prompt: `${f.subject_a} and ${f.subject_b}`, genre: 'hip-hop' }, { k: K, seed: 1, mappings: true });
    const line = cm.meta.experiment.comparisons[0]?.line ?? cm.lyrics.split('\n').find((l) => l.trim() && !/^\[/.test(l));
    push({ family: f.id, system: 'concept-map-e2e', frame: 'inventory', task: 'T3', seed: 1, text: line, ms: cm.meta.ms, candidates_evaluated: cm.meta.candidates_evaluated, ...measure(line, f, 'T3') });
}
fs.writeFileSync(path.join(args.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
fs.writeFileSync(path.join(args.out, 'results.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(args.out, 'discovery.jsonl'), discovery.map((r) => JSON.stringify(r)).join('\n') + '\n');

// summary
const groups = {};
for (const r of rows) {
    const key = `${r.task} ${r.system} [${r.frame}]`;
    const g = (groups[key] ??= { n: 0, produced: 0, rhyme_ok: 0, in_window: 0, both: 0, tenor: 0, vehicle: 0, ground: 0, lm: 0, ms: 0, cand: 0 });
    g.n++; g.ms += r.ms || 0; g.cand += r.candidates_evaluated || 0;
    if (!r.produced) continue;
    g.produced++; g.rhyme_ok += r.rhyme_ok ? 1 : 0; g.in_window += r.syllables_in_window ? 1 : 0; g.both += r.rhyme_ok && r.syllables_in_window ? 1 : 0;
    g.tenor += r.tenor_present ? 1 : 0; g.vehicle += r.vehicle_present ? 1 : 0; g.ground += r.oracle_ground_words > 0 ? 1 : 0; g.lm += r.lm_logp_per_word || 0;
}
const summary = Object.fromEntries(Object.entries(groups).sort().map(([k, g]) => [k, {
    n: g.n, produced: g.produced, rhyme_ok: +(g.rhyme_ok / g.n).toFixed(2), syllables_in_window: +(g.in_window / g.n).toFixed(2), both_constraints: +(g.both / g.n).toFixed(2),
    tenor_and_vehicle: +(Math.min(g.tenor, g.vehicle) / g.n).toFixed(2), oracle_ground_words: +(g.ground / g.n).toFixed(2), lm_logp_per_word: g.produced ? +(g.lm / g.produced).toFixed(2) : null,
    ms_mean: +(g.ms / g.n).toFixed(1), candidates_mean: Math.round(g.cand / g.n),
}]));
const dsum = {};
for (const d of discovery) { const s = (dsum[d.method] ??= { families: 0, produced: 0, matches_oracle: 0 }); s.families++; s.produced += d.produced ? 1 : 0; s.matches_oracle += d.matches_oracle ? 1 : 0; }
fs.writeFileSync(path.join(args.out, 'summary.json'), `${JSON.stringify({ config_hash: manifest.config_hash, discovery: dsum, conditions: summary }, null, 2)}\n`);
console.log('discovery', JSON.stringify(dsum));
for (const [k, v] of Object.entries(summary)) console.log(k.padEnd(36), JSON.stringify(v));
