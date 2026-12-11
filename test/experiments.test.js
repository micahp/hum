import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildCompositionPool, composeSubLine, BUILT_IN_CORPUS } from '../lyrics/compose.js';
import { poolView, runExperimentSystem, EXPERIMENT_SYSTEMS } from '../lyrics/experiments.js';
import { composeConcept, past, ger, a } from '../lyrics/concept.js';
import { extractComparisons } from '../lyrics/comparison.js';
import { filterPool, violatesPolicy } from '../lyrics/content.js';
import { keywordCoverage, keywordCoverageV2 } from '../lyrics/overlap.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pool = buildCompositionPool(BUILT_IN_CORPUS);
const brief = { prompt: 'A song about counting footsteps in the rain under streetlights.', genre: 'hip-hop' };

test('R conditions: no relevant phrase -> the view IS the pool and output equals frozen subline exactly', () => {
    const none = { prompt: 'Zyxwv qwertz plonk.', genre: 'hip-hop' };
    const v = poolView(pool, none, ['theme']);
    assert.equal(v.pool, pool);
    const r0 = composeSubLine(none, { pool, k: 16, seed: 3 });
    const r1 = runExperimentSystem('r1-theme', none, { pool, k: 16, seed: 3 });
    assert.equal(r1.lyrics, r0.lyrics);
    assert.equal(r1.meta.candidates_evaluated, r0.meta.candidates_evaluated);
});

test('R conditions: relevant phrases are oversampled without changing the candidate budget', () => {
    const v = poolView(pool, brief, ['theme']);
    assert.ok(v.relevant > 0 && v.copies > 0);
    const rel = v.pool.phrases.filter((p) => /rain|streetlight|footstep|count/i.test(p.text)).length / v.pool.phrases.length;
    assert.ok(rel > 0.15, `relevant share ${rel}`);
    const r0 = composeSubLine(brief, { pool, k: 16, seed: 3 });
    const r1 = runExperimentSystem('r1-theme', brief, { pool, k: 16, seed: 3 });
    assert.ok(Math.abs(r1.meta.candidates_evaluated - r0.meta.candidates_evaluated) <= r0.meta.candidates_evaluated * 0.1);
    for (const s of Object.keys(EXPERIMENT_SYSTEMS)) assert.ok(runExperimentSystem(s, brief, { pool, k: 16, seed: 3 }).lyrics.includes('['), s);
});

test('concept-first inserts brief entities absent from the corpus; comparisons only with mappings on', () => {
    const b = { prompt: 'Growing up in Alief, leaving Houston, and realizing how much of your identity is tied to the city.', genre: 'hip-hop' };
    assert.ok(!BUILT_IN_CORPUS.some((l) => /alief|houston/i.test(l)));
    const off = composeConcept(b, { k: 32, seed: 1, mappings: false });
    const on = composeConcept(b, { k: 32, seed: 1, mappings: true });
    assert.match(off.lyrics, /Alief|Houston/);
    assert.equal(off.meta.experiment.comparisons.length, 0);
    assert.ok(on.meta.experiment.comparisons.length > 0);
    for (const c of on.meta.experiment.comparisons) assert.match(c.mapping, /^[A-Z_]+ IS [A-Z_]+$/);
    assert.ok(on.meta.candidates_evaluated <= 32 * 16);
    assert.equal(past('grow'), 'grew'); assert.equal(past('tie'), 'tied'); assert.equal(ger('leave'), 'leaving'); assert.equal(a('anchor'), 'an anchor'); assert.equal(a('roots'), 'roots');
});

test('comparison frames carry both operands, ground and mapping', () => {
    const m = extractComparisons('My pride is heavy like an anchor').main;
    assert.deepEqual([m.kind, m.tenor, m.vehicle, m.ground, m.mapping], ['simile', 'pride', 'anchor', 'heavy', 'IDENTITY IS BURDEN']);
    assert.equal(extractComparisons('my brother is taller than my dad').main.kind, 'literal_comparison');
    assert.equal(extractComparisons('I move like Hakeem in the post').main.kind, 'cultural_reference');
    assert.equal(extractComparisons('I like the way you talk').main, null);
    assert.equal(extractComparisons('the river of time').main.mapping, 'TIME IS WATER');
});

test('content policy filters the pool at generation time; corpora stay as they are', () => {
    const lines = ['the coon dog ran across the yard tonight', 'cold pavement under streetlights counting footsteps'];
    const p = buildCompositionPool(lines);
    const f = filterPool(p, 'slurs');
    assert.equal(filterPool(p, 'off'), p);
    assert.ok(f.lines.every((l) => !violatesPolicy(l.text, 'slurs')));
    assert.ok(f.content_removed.lines >= 1);
    assert.equal(p.lines.length, 2, 'the source pool is not mutated');
    assert.throws(() => filterPool(p, 'strict'), /Unknown content policy/);
});

test('keyword coverage v2 drops brief boilerplate; v1 is unchanged', () => {
    const kw = new Set(['song', 'about', 'rain']);
    assert.equal(keywordCoverage('a song about nothing', kw), 2 / 3);
    assert.equal(keywordCoverageV2('a song about nothing', kw), 0);
    assert.equal(keywordCoverageV2('rain again', kw), 1);
});

test('benchmark manifest pins implementation hashes, full prompts and the content policy', { skip: !fs.existsSync(path.join(root, 'data/mcflow/Humdrum')) && 'MCFlow not staged' }, () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-manifest-'));
    const run = (policy, dir) => execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(root, 'bench/run.js'), '--corpus', 'builtin', '--limit', '1', '--extra-prompts', '', '--systems', 'subline', '--transfer-count', '1', '--content-policy', policy, '--out', dir], { stdio: 'pipe' });
    run('off', path.join(out, 'a'));
    run('slurs', path.join(out, 'b'));
    const ma = JSON.parse(fs.readFileSync(path.join(out, 'a/manifest.json'), 'utf8'));
    const mb = JSON.parse(fs.readFileSync(path.join(out, 'b/manifest.json'), 'utf8'));
    for (const f of ['lyrics/compose.js', 'lyrics/analyze.js', 'lyrics/phoneme_model.json', 'server/writer.js', 'package-lock.json']) assert.ok(ma.implementation[f], f);
    assert.ok(ma.prompts_full_sha256 && ma.node_version && ma.metric_versions.keyword_coverage_v2);
    assert.notEqual(ma.config_hash, mb.config_hash, 'content policy changes the config hash');
    assert.throws(() => run('slurs', path.join(out, 'a')), /Refusing to resume/);
});
