// Regression tests for the corrected C03/C08 evaluation v2 (docs/CREATIVITY-PILOT-AUDIT.md A1-A6).
// WordNet is gitignored data; tests that need it skip when it is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadWordNet } from '../lyrics/wordnet.js';
import { realize, licensedSynonym, VARIANTS } from '../lyrics/realize.js';
import { composeConcept, composeConceptLine } from '../lyrics/concept.js';
import { discoverRelational, relationMatch } from '../lyrics/discover.js';
import { measureLine, aggregate, dev1OperandAggregate, lexicalMatchDiag, discoveryOutcomes } from '../bench/creativity/metrics-v2.js';
import { fileEntry, setHash, manifestHash, importClosure, root } from '../bench/creativity/manifest.js';

const wn = loadWordNet();
const fams = fs.readFileSync(path.join(root, 'bench/creativity/dev-families.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const dev1 = fs.readFileSync(path.join(root, 'bench/creativity/results/dev1/results.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const d01 = fams.find((f) => f.id === 'd01');
const row = (o) => ({ produced: true, status: 'produced', rhyme_ok: false, syllables_in_window: false, tenor_present: false, vehicle_present: false, oracle_ground_words: 0, ...o });

// ---------- A4 ----------
test('A4: joint operand presence is a per-row conjunction (disjoint presence counterexample)', () => {
    const rows = [row({ tenor_present: true }), row({ vehicle_present: true })];
    assert.equal(dev1OperandAggregate(rows), 0.5, 'the dev1 aggregate reports 50%');
    assert.equal(aggregate(rows).unconditional.literal_operands_both_diag, 0, 'no single line has both operands');
    assert.equal(aggregate([row({ tenor_present: true, vehicle_present: true }), row({})]).unconditional.literal_operands_both_diag, 0.5);
});

test('A4: references and Hum use the same per-line measure', () => {
    const m = measureLine('Gentrification is musical chairs', d01, 'T3');
    assert.equal(m.literal_operands_both, true);
    assert.equal(measureLine('Rent is musical chairs', d01, 'T3').literal_operands_both, false);
    assert.deepEqual(measureLine(null, d01, 'T3'), { produced: false, task: 'T3' });
});

// ---------- A3 (aggregation side) ----------
test('A3: 11 of 20 outputs: unconditional and conditional rates with both denominators', () => {
    const rows = [...Array.from({ length: 11 }, () => row({ rhyme_ok: true, syllables_in_window: true })), ...Array.from({ length: 9 }, () => ({ produced: false, status: 'no_output' }))];
    const a = aggregate(rows);
    assert.equal(a.assigned, 20); assert.equal(a.produced, 11); assert.equal(a.coverage, 0.55); assert.equal(a.no_output, 9);
    assert.equal(a.unconditional.both_constraints, 0.55);
    assert.equal(a.conditional.both_constraints, 1);
});

test('A3: a system that abstains on every family scores 0 unconditional, null conditional', () => {
    const a = aggregate(Array.from({ length: 20 }, () => ({ produced: false, status: 'no_output' })));
    assert.equal(a.coverage, 0); assert.equal(a.unconditional.both_constraints, 0); assert.equal(a.conditional.both_constraints, null);
});

// ---------- A5 ----------
test('A5: a content change with the same name and size changes the input hash and the manifest hash', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-manifest-'));
    const f = path.join(dir, 'book.txt');
    fs.writeFileSync(f, 'the cat sat on the mat');
    const a = fileEntry(f);
    const m1 = { inputs: { books: [a], set: setHash([a]) }, created_at: 'x' };
    fs.writeFileSync(f, 'the bat sat on the mat'); // same name, same byte count, same token count
    const b = fileEntry(f);
    assert.equal(a.bytes, b.bytes);
    assert.notEqual(a.sha256, b.sha256);
    const m2 = { inputs: { books: [b], set: setHash([b]) }, created_at: 'y' };
    assert.notEqual(manifestHash(m1), manifestHash(m2));
    assert.equal(manifestHash(m1), manifestHash({ ...m1, created_at: 'z' }), 'wall clock does not change identity');
    fs.rmSync(dir, { recursive: true });
});

test('A5: the implementation closure covers transitive imports and package versions', () => {
    const c = importClosure(['bench/creativity/run-v2.js']);
    const files = c.files.map((x) => x.file);
    for (const f of ['lyrics/realize.js', 'lyrics/phonetics.js', 'lyrics/rhyme.js', 'lyrics/concept.js', 'lyrics/analyze.js', 'bench/creativity/metrics.js', 'bench/creativity/manifest.js']) assert.ok(files.includes(f), f);
    assert.ok('cmu-pronouncing-dictionary' in c.packages);
});

// ---------- A2 ----------
test('A2: the old composer still reproduces dev1 exactly (unconstrained diagnostic is preserved)', () => {
    for (const f of fams) {
        const cm = composeConcept({ prompt: `${f.subject_a} and ${f.subject_b}`, genre: 'hip-hop' }, { k: 64, seed: 1, mappings: true });
        const line = cm.meta.experiment.comparisons[0]?.line ?? cm.lyrics.split('\n').find((l) => l.trim() && !/^\[/.test(l));
        assert.equal(line, dev1.find((r) => r.family === f.id && r.system === 'concept-map-e2e').text, f.id);
    }
});

test('A2: both constraints reach the constrained concept-map generation path', () => {
    const brief = { prompt: 'grief and tides', genre: 'hip-hop' };
    const run = (c) => composeConceptLine(brief, { constraints: c, k: 64, seed: 1, mappings: true });
    const f = (c) => ({ ...d01, constraints: c });
    const a = run({ rhyme_anchor: 'ocean', syllables: [8, 12] });
    const b = run({ rhyme_anchor: 'fire', syllables: [8, 12] });
    assert.ok(measureLine(a.text, f({ rhyme_anchor: 'ocean', syllables: [8, 12] }), 'T3').rhyme_score > measureLine(a.text, f({ rhyme_anchor: 'fire', syllables: [8, 12] }), 'T3').rhyme_score, 'anchor steers the end word');
    assert.ok(measureLine(b.text, f({ rhyme_anchor: 'fire', syllables: [8, 12] }), 'T3').rhyme_score > measureLine(b.text, f({ rhyme_anchor: 'ocean', syllables: [8, 12] }), 'T3').rhyme_score);
    const short = run({ rhyme_anchor: 'ocean', syllables: [4, 7] });
    const long = run({ rhyme_anchor: 'ocean', syllables: [15, 18] });
    assert.ok(measureLine(short.text, d01, 'T3').syllables < measureLine(long.text, d01, 'T3').syllables, 'window steers length');
    assert.equal(a.candidates_evaluated, 64);
});

test('A2: an infeasible window is reported as a failure, not repaired', () => {
    const c = { rhyme_anchor: 'ocean', syllables: [40, 45] };
    const out = composeConceptLine({ prompt: 'grief and tides', genre: 'hip-hop' }, { constraints: c, k: 64, seed: 1 });
    const m = measureLine(out.text, { ...d01, constraints: c }, 'T3');
    assert.equal(m.syllables_in_window, false);
    assert.equal(m.both_constraints, false);
    assert.throws(() => composeConceptLine({ prompt: 'x' }, { k: 8 }), /needs constraints/);
});

// ---------- A6 ----------
test('A6: the four dev1 realizer variants reproduce dev1 T3 output exactly', { skip: !wn && 'WordNet not fetched' }, () => {
    const similes = JSON.parse(fs.readFileSync(path.join(root, 'data/referential/similes-pg.json'), 'utf8'));
    for (const f of fams) for (const v of ['legacy', 'notags', 'morph', 'compat']) {
        const frame = { tenor: f.tenor, vehicle: f.vehicle, ground: f.relations[0].ground, correspondences: f.relations[0].correspondences };
        const got = realize(frame, { variant: v, constraints: f.constraints, k: 64, seed: 1, wn, similes }).text;
        assert.equal(got, dev1.find((r) => r.family === f.id && r.system === `realize:${v}` && r.frame === 'oracle' && r.task === 'T3' && r.seed === 1).text, `${f.id} ${v}`);
    }
});

test('A6: a related but disconnected word is not licensed; a synonym in the same slot is', { skip: !wn && 'WordNet not fetched' }, () => {
    assert.equal(licensedSynonym(wn, 'chairs', 'standing'), null, 'compat appended ", standing": related, not licensed');
    assert.equal(licensedSynonym(wn, 'chair', 'seat'), null, 'hypernym, not synonym');
    assert.equal(licensedSynonym(wn, 'round', 'bound'), null, 'rhyme alone licenses nothing');
    assert.ok(licensedSynonym(wn, 'compression', 'concretion'));
    assert.equal(licensedSynonym(wn, 'chairs', 'seats'), null, 'inflected slot is not substituted');
});

test('A6: licensed never appends a detached addition; compat does', { skip: !wn && 'WordNet not fetched' }, () => {
    const similes = JSON.parse(fs.readFileSync(path.join(root, 'data/referential/similes-pg.json'), 'utf8'));
    assert.ok(VARIANTS.includes('licensed'));
    let compatAdds = 0;
    for (const f of fams) {
        const frame = { tenor: f.tenor, vehicle: f.vehicle, ground: f.relations[0].ground, correspondences: f.relations[0].correspondences };
        const lic = realize(frame, { variant: 'licensed', constraints: f.constraints, k: 64, seed: 1, wn, similes });
        assert.equal(lic.used.addition, null, f.id);
        if (lic.used.substitution) assert.ok(licensedSynonym(wn, lic.used.substitution.from, lic.used.substitution.to));
        compatAdds += realize(frame, { variant: 'compat', constraints: f.constraints, k: 64, seed: 1, wn, similes }).used.addition ? 1 : 0;
    }
    assert.ok(compatAdds > 0, 'the compat condition does use detached additions');
});

// ---------- A1 ----------
test('A1 adversarial: lexical overlap fails a valid paraphrase and passes a wrong relation', () => {
    const paraphrase = { method: 'x', ground: 'displaced residents vanish quietly', ground_words: ['displaced residents vanish quietly'] };
    const wrong = { method: 'y', ground: 'both are round', ground_words: ['round'] };
    assert.equal(lexicalMatchDiag(paraphrase, d01).any, false, 'valid relation, no reference word');
    assert.equal(lexicalMatchDiag(wrong, d01).any, true, 'shares "round" with "fewer seats every round"');
    const proposals = [{ family: 'd01', method: 'x', produced: true, correspondences: [['chair removed', 'unit lost']] }, { family: 'd01', method: 'y', produced: true, correspondences: [] },
        { family: 'd02', method: 'x', produced: false }, { family: 'd02', method: 'y', produced: false }];
    const J = (label, correspondence = 'none_given', kind = 'human') => ({ judge: `j-${label}`, judge_kind: kind, label, correspondence });
    const judgments = { 'd01|x': [J('valid_novel', 'correct'), J('valid_conventional', 'correct'), J('strained', 'partly_correct')], 'd01|y': [J('unrelated'), J('literal'), J('valid_novel', 'none_given', 'ai')] };
    const o = discoveryOutcomes(proposals, judgments);
    assert.equal(o.x.analogy_valid_unconditional, 0.5, 'valid on d01, missing on d02 counts as failure');
    assert.equal(o.x.correspondence_correct_unconditional, 0.5);
    assert.equal(o.x.judges_disagree_on_validity, 1);
    assert.equal(o.y.analogy_valid_unconditional, 0, 'lexical match does not make it valid; the AI label is not human evidence');
    const ai = discoveryOutcomes(proposals, judgments, { judgeKind: 'ai' });
    assert.equal(ai.x.unjudged, 1); assert.equal(ai.x.analogy_valid_unconditional, null, 'not all outputs judged: no unconditional claim');
});

test('A1: relational discovery returns correspondences, not only words; generic verb roots do not count', { skip: !wn && 'WordNet not fetched' }, () => {
    assert.equal(relationMatch('change', 'change', wn), null, 'a root of the verb hierarchy is not a relation in common');
    assert.equal(relationMatch('devour', 'gobble', wn).via, 'eat');
    const d = discoverRelational({ tenor: 'gentrification', vehicle: 'musical chairs' }, { wn });
    assert.ok(d === null || Array.isArray(d.correspondences));
});

// ---------- C04 wordplay baseline ----------
import { analyzePun, homophones } from '../lyrics/wordplay.js';
test('C04: homophones come from identical CMU phones; a two-sense pun is located with both senses', { skip: !wn && 'WordNet not fetched' }, () => {
    assert.ok(homophones('knight').includes('night'));
    assert.deepEqual(homophones('zzzqx'), []);
    const r = analyzePun('The bank raised its rates as the river rose over the bank', { wn });
    assert.equal(r.word, 'bank');
    assert.equal(r.senses.length, 2);
    assert.notEqual(r.senses[0], r.senses[1]);
    const plain = analyzePun('We walked home', { wn });
    assert.ok(plain.score < r.score);
});
