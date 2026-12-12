#!/usr/bin/env node
// C03/C08 development pilot, corrected evaluation v2 (audit A1-A6). DEV ONLY: the sealed families are
// never read. bench/creativity/run.js and results/dev1 are the original pilot and stay unchanged.
//
//   node bench/creativity/run-v2.js [--out bench/runs/creativity-dev2] [--seeds 3] [--k 64] [--no-ngram]
//
// Changes from dev1:
//   - every assigned (family, condition, task, seed) is a row, produced or not; rates use all assigned
//     rows (no-output = failure) and are also reported conditional on output, with both denominators
//   - joint operand presence is a per-row conjunction, labelled a literal diagnostic (A4)
//   - concept-map: the dev1 extraction is kept as an UNCONSTRAINED diagnostic (task T3-diag, excluded from
//     T3); the constrained condition calls composeConceptLine, which receives the rhyme anchor and the
//     syllable window, generates one line with the same k, seeds 1..S like the realizer (A2)
//   - realize:licensed is the grammatical rhyme realization; realize:morph is its no-tag baseline (A6)
//   - discovery adds the minimal relational method; dev1's overlap score is kept as lexical_match_diag;
//     association is reference-free; validity and correspondence accuracy come only from judgments (A1)
//   - the manifest hashes the exact bytes of every input and the transitive implementation (A5)
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { realize, VARIANTS, REALIZE_VERSION } from '../../lyrics/realize.js';
import { discoverInventory, discoverGloss, discoverRelational, neighbourhood, DISCOVER_VERSION } from '../../lyrics/discover.js';
import { trainTrigram, loadTrainingTexts, generateConstrained, NGRAM_VERSION } from '../../lyrics/ngram.js';
import { composeConcept, composeConceptLine, CONCEPT_VERSION } from '../../lyrics/concept.js';
import { loadWordNet } from '../../lyrics/wordnet.js';
import { makeMorph } from '../../lyrics/morph.js';
import { measureLine, aggregate, contentLemmas, lexicalMatchDiag, operandAssociation, EVAL_VERSION } from './metrics-v2.js';
import { root, fileEntry, setHash, wordnetFiles, importClosure, manifestHash, runtimeInfo } from './manifest.js';

const { values: args } = parseArgs({ options: { out: { type: 'string', default: path.join(root, 'bench/runs/creativity-dev2') }, seeds: { type: 'string', default: '3' }, k: { type: 'string', default: '64' }, 'no-ngram': { type: 'boolean', default: false } } });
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
const songsFile = path.join(root, 'data/corpora/gutenberg-songs.jsonl');
if (!args['no-ngram']) {
    const dir = path.join(root, 'data/corpora/raw/pg-books');
    lmFiles = fs.readdirSync(dir).sort().slice(0, 25).map((f) => path.join(dir, f));
    const songs = fs.readFileSync(songsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l).lyrics);
    lm = trainTrigram([...loadTrainingTexts(lmFiles), ...songs]);
}

const books = lmFiles.map(fileEntry);
const wnFiles = wordnetFiles();
const impl = importClosure(['bench/creativity/run-v2.js']);
const manifest = {
    pilot: 'C03/C08 dev pilot, evaluation v2', split: 'dev', eval_version: EVAL_VERSION, created_at: new Date().toISOString(),
    supersedes: null, original: { dir: 'bench/creativity/results/dev1', note: 'dev1 is preserved unchanged; v2 is a new versioned result' },
    versions: { realize: REALIZE_VERSION, discover: DISCOVER_VERSION, ngram: NGRAM_VERSION, concept: CONCEPT_VERSION, eval: EVAL_VERSION },
    runtime: runtimeInfo(),
    inputs: {
        dev_families: fileEntry(devFile),
        wordnet: { files: wnFiles, set_sha256: setHash(wnFiles) },
        similes: { ...fileEntry(simFile), instances: similes.instances },
        ngram_training: lm ? { books, books_set_sha256: setHash(books), songs: fileEntry(songsFile), tokens: lm.total, vocab: lm.vocab, min_count: 2 } : null,
    },
    implementation: impl,
    budgets: { k: K, seeds: SEEDS, ngram: { beam: 48, maxGap: 4, deterministic: true, seed_note: 'beam search has no randomness; run once per family and task' } },
    selection_protocol: {
        realize: 'T2: one canonical-order search, best unconstrained single clause, seed 0. T3: per seed, a seeded shuffle of all candidates, at most k scored, best kept; one line per seed.',
        ngram: 'one beam search per family and task; the best complete line is kept; no line = no output.',
        'concept-map:constrained': 'composeConceptLine: one line per seed, k draws, the best-scoring draw kept as is.',
        'concept-map:unconstrained-diag': 'dev1 extraction: the first comparison line of a whole song composed without the constraints. Diagnostic only, never compared on T3.',
        discovery: 'one call per family and method; deterministic.',
    },
    sealed_test_read: false,
};
manifest.manifest_sha256 = manifestHash(manifest);

const measure = (text, f, task) => measureLine(text, f, task, { lm });
const rows = [];
const run = (meta, f, task, fn) => {
    let out;
    try { out = fn(); } catch (e) { rows.push({ ...meta, family: f.id, task, status: 'error', error: String(e.message || e), produced: false }); return; }
    const m = measure(out?.text ?? null, f, task.replace('-diag', ''));
    rows.push({ ...meta, family: f.id, task, status: m.produced ? 'produced' : 'no_output', text: out?.text ?? null, ms: out?.ms ?? null, candidates_evaluated: out?.candidates_evaluated ?? null, ...(out?.extra || {}), ...m, task });
};

fs.mkdirSync(args.out, { recursive: true });
const discovery = [];
for (const f of fams) {
    const disc = { inventory: discoverInventory(f), gloss: discoverGloss(f, { wn, similes }), relational: discoverRelational(f, { wn }) };
    for (const [m, d] of Object.entries(disc)) {
        const lex = lexicalMatchDiag(d, f);
        discovery.push({
            family: f.id, method: m, produced: Boolean(d), ground: d?.ground ?? null, ground_words: d?.ground_words ?? null,
            correspondences: d?.correspondences?.length > 1 ? d.correspondences.slice(1) : [], evidence: d?.evidence ?? null,
            lexical_match_diag: lex.any, lexical_match_relations: lex.relations,
            association: operandAssociation(d, f, { neighbourhood, wn, similes }),
        });
    }
    const frames = {
        oracle: { tenor: f.tenor, vehicle: f.vehicle, ground: f.relations[0].ground, correspondences: f.relations[0].correspondences },
        inventory: { tenor: f.tenor, vehicle: f.vehicle, ground: disc.inventory?.ground ?? null, correspondences: [] },
        gloss: { tenor: f.tenor, vehicle: f.vehicle, ground: disc.gloss?.ground ?? null, correspondences: [] },
        relational: { tenor: f.tenor, vehicle: f.vehicle, ground: disc.relational ? disc.relational.relation.tenor_verb : null, correspondences: disc.relational?.correspondences?.slice(1) ?? [] },
    };
    for (const [src, frame] of Object.entries(frames)) {
        const discovered = src === 'oracle' || Boolean(frame.ground);
        for (const v of VARIANTS) {
            run({ system: `realize:${v}`, frame: src, discovered, seed: 0 }, f, 'T2', () => realize(frame, { variant: v, wn, similes }));
            for (const seed of SEEDS) {
                run({ system: `realize:${v}`, frame: src, discovered, seed }, f, 'T3', () => {
                    const c = realize(frame, { variant: v, constraints: f.constraints, k: K, seed, wn, similes });
                    return { ...c, extra: { addition: c.used?.addition ?? null, substitution: c.used?.substitution ?? null } };
                });
            }
        }
    }
    if (lm) {
        const span = [f.tenor.toLowerCase().split(/\s+/), ['like', ...morph.article(f.vehicle.toLowerCase()).split(/\s+/)]];
        const g = [...contentLemmas(f.relations[0].ground)].slice(0, 2);
        for (const [src, req] of [['none', span], ['oracle', [...span, ...(g.length ? [g] : [])]]]) {
            run({ system: 'ngram', frame: src, seed: 0 }, f, 'T2', () => generateConstrained(lm, { required: req }));
            run({ system: 'ngram', frame: src, seed: 1 }, f, 'T3', () => generateConstrained(lm, { required: req, constraints: f.constraints }));
        }
    }
    const brief = { prompt: `${f.subject_a} and ${f.subject_b}`, genre: 'hip-hop' };
    run({ system: 'concept-map:unconstrained-diag', frame: 'inventory', seed: 1 }, f, 'T3-diag', () => {
        const cm = composeConcept(brief, { k: K, seed: 1, mappings: true });
        return { text: cm.meta.experiment.comparisons[0]?.line ?? cm.lyrics.split('\n').find((l) => l.trim() && !/^\[/.test(l)), ms: cm.meta.ms, candidates_evaluated: cm.meta.candidates_evaluated };
    });
    for (const seed of SEEDS) {
        run({ system: 'concept-map:constrained', frame: 'inventory', seed }, f, 'T3', () => {
            const c = composeConceptLine(brief, { constraints: f.constraints, k: K, seed, mappings: true });
            return { ...c, extra: { comparison: c.comparison } };
        });
    }
}

// ---------- summary ----------
const groups = {};
for (const r of rows) (groups[`${r.task} ${r.system} [${r.frame}]`] ??= []).push(r);
const conditions = Object.fromEntries(Object.entries(groups).sort().map(([k, rs]) => [k, aggregate(rs)]));
const dsum = {};
for (const d of discovery) {
    const s = (dsum[d.method] ??= { assigned: 0, produced: 0, correspondences_produced: 0, association_both: 0, lexical_match_diag: 0 });
    s.assigned++; s.produced += d.produced ? 1 : 0; s.correspondences_produced += d.correspondences.length ? 1 : 0;
    s.association_both += d.association?.both ? 1 : 0; s.lexical_match_diag += d.lexical_match_diag ? 1 : 0;
}
for (const s of Object.values(dsum)) s.note = 'counts over all assigned families; validity and correspondence accuracy need judgments (bench/creativity/discovery-eval.js)';
const summary = { eval_version: EVAL_VERSION, manifest_sha256: manifest.manifest_sha256, discovery: dsum, conditions };
fs.writeFileSync(path.join(args.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
fs.writeFileSync(path.join(args.out, 'results.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(args.out, 'discovery.jsonl'), discovery.map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(args.out, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log('discovery', JSON.stringify(dsum, (k, v) => (k === 'note' ? undefined : v)));
for (const [k, v] of Object.entries(conditions)) if (k.startsWith('T3')) console.log(k.padEnd(44), `n=${v.assigned} prod=${v.produced} both=${v.unconditional.both_constraints} (cond ${v.conditional.both_constraints}) ops=${v.unconditional.literal_operands_both_diag}`);
