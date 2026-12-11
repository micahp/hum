import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tally } from '../bench/tally.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIMS = ['meaning', 'coherence', 'originality', 'wordplay', 'cadence', 'overall'];

// A tiny run dir: 4 prompts x 2 systems, seed 0 only, plus a reference cohort file.
function fixture() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-blind-'));
    const ids = ['meaning-01', 'meaning-02', 'meaning-03', 'meaning-04'];
    const manifest = { corpus: 'builtin', config_hash: 'abc' };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    const rows = ids.flatMap((id) => ['subline', 'deepbeat'].map((system) => ({ config_hash: 'abc', id, system, seed_idx: 0, lyrics: `[Verse]\nwords ${system.length} for ${id}`, genre: 'hip-hop' })));
    rows.push({ config_hash: 'stale', id: 'meaning-01', system: 'subline', seed_idx: 0, lyrics: 'from another config' });
    fs.writeFileSync(path.join(dir, 'results.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n'));
    const ref = path.join(dir, 'llm-cohort.jsonl');
    fs.writeFileSync(ref, ids.map((id) => JSON.stringify({ id, lyrics: `[Verse]\nother words for ${id}` })).join('\n'));
    return { dir, ref };
}

test('blind page hides system names and titles; key uses opaque codes', () => {
    const { dir, ref } = fixture();
    execFileSync(process.execPath, [path.join(root, 'bench/blind.js'), dir, '--reference', ref, '--n', '12', '--repeat', '0.25'], { stdio: 'pipe' });
    const html = fs.readFileSync(path.join(dir, 'blind.html'), 'utf8');
    const key = JSON.parse(fs.readFileSync(path.join(dir, 'blind-key.json'), 'utf8'));
    const names = ['subline', 'deepbeat', 'ref:llm-cohort'];
    const dataJson = html.slice(html.indexOf('const DATA = '), html.indexOf('const DIMS'));
    for (const n of names) assert.ok(!dataJson.includes(n), `${n} leaked into the page data`);
    assert.ok(!dataJson.includes('from another config'), 'rows from a stale config_hash must be excluded');
    assert.deepEqual(Object.values(key.unblind).sort(), names.sort());
    for (const p of key.pairs) {
        assert.ok(key.unblind[p.A] && key.unblind[p.B], 'pairs name systems only by code');
        assert.notEqual(p.A, p.B);
    }
    assert.equal(key.pairs.length, 12 + 3);
    assert.equal(key.pairs.filter((p) => p.repeat_of_flipped).length, 3);
    assert.deepEqual(key.dimensions, DIMS);
});

test('tally scores each dimension separately, counts ties as half, and measures flipped-repeat consistency', () => {
    const key = {
        dimensions: DIMS,
        unblind: { SA1: 'subline', SB2: 'deepbeat' },
        pairs: [
            { pair: 'p1', id: 'x', A: 'SA1', B: 'SB2' },
            { pair: 'p2', id: 'y', A: 'SB2', B: 'SA1' },
            { pair: 'p3', id: 'x', A: 'SB2', B: 'SA1', repeat_of_flipped: true },
        ],
    };
    const all = (c) => Object.fromEntries(DIMS.map((d) => [d, c]));
    const ballot = {
        rater: 'r1',
        votes: [
            { pair: 'p1', choices: { ...all('A'), wordplay: 'B' } }, // subline wins all but wordplay
            { pair: 'p2', choices: { ...all('B'), meaning: 'tie' } }, // subline again (it is B here)
            { pair: 'p3', choices: { ...all('B'), wordplay: 'A' } }, // same as p1, sides flipped: consistent
        ],
    };
    const blind = tally(key, [ballot]);
    assert.equal(blind.unblinded, false);
    assert.ok(blind.dimensions.overall.overall.every((o) => o.system.startsWith('S')), 'codes until --unblind');

    const r = tally(key, [ballot], { unblind: true });
    const overall = Object.fromEntries(r.dimensions.overall.overall.map((o) => [o.system, o.p]));
    assert.equal(overall.subline, 1);
    assert.equal(overall.deepbeat, 0);
    const wordplay = Object.fromEntries(r.dimensions.wordplay.overall.map((o) => [o.system, o.p]));
    assert.equal(wordplay.deepbeat, 2 / 3);
    const meaning = Object.fromEntries(r.dimensions.meaning.overall.map((o) => [o.system, o.p]));
    assert.equal(meaning.subline, (1 + 0.5 + 1) / 3);
    assert.deepEqual(r.consistency, [{ rater: 'r1', compared: 6, agree: 6, rate: 1 }]);

    // An inconsistent repeat is caught.
    const flaky = { rater: 'r2', votes: [ballot.votes[0], { pair: 'p3', choices: all('A') }] };
    const c = tally(key, [flaky]).consistency[0];
    assert.equal(c.compared, 6);
    assert.equal(c.agree, 1); // only wordplay (deepbeat both times) agrees
});

test('tally rejects a malformed choice and reads legacy single-choice votes as overall only', () => {
    const key = { dimensions: DIMS, pairs: [{ pair: 'p1', id: 'x', A: 'SA1', B: 'SB2' }] };
    assert.throws(() => tally(key, [{ votes: [{ pair: 'p1', choices: { overall: 'left' } }] }]), /bad choice/);
    const r = tally(key, [{ votes: [{ pair: 'p1', choice: 'B' }] }]);
    assert.equal(r.dimensions.overall.overall.find((o) => o.system === 'SB2').p, 1);
    assert.equal(r.dimensions.meaning.overall.length, 0);
});
