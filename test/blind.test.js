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
    const reps = key.pairs.filter((p) => p.repeat_of);
    assert.equal(reps.length, 3);
    for (const r of reps) {
        const o = key.pairs.find((p) => p.pair === r.repeat_of);
        assert.ok(key.pairs.indexOf(o) + 5 < key.pairs.indexOf(r), 'a repeat comes at least 5 items after its original');
        assert.equal(r.A, o.B, 'repeat sides are flipped');
        assert.equal(r.B, o.A, 'repeat sides are flipped');
        assert.equal(r.id, o.id);
    }
    assert.deepEqual(key.dimensions, DIMS);
    assert.match(key.round_id, /^r-/);
    assert.ok(html.includes(JSON.stringify(key.round_id)), 'the page carries the round id into ballots');
});

test('tally scores each dimension on ORIGINAL pairs only, ties = 1/2, repeats only measure consistency', () => {
    const key = {
        round_id: 'r-test',
        dimensions: DIMS,
        unblind: { SA1: 'subline', SB2: 'deepbeat' },
        pairs: [
            { pair: 'p1', id: 'x', A: 'SA1', B: 'SB2', repeat_of: null },
            { pair: 'p2', id: 'y', A: 'SB2', B: 'SA1', repeat_of: null },
            { pair: 'p3', id: 'x', A: 'SB2', B: 'SA1', repeat_of: 'p1' },
        ],
    };
    const all = (c) => Object.fromEntries(DIMS.map((d) => [d, c]));
    const ballot = (rater, id, votes) => ({ round_id: 'r-test', ballot_id: id, rater, votes });
    const b1 = ballot('r1', 'b1', [
        { pair: 'p1', choices: { ...all('A'), wordplay: 'B' } }, // subline wins all but wordplay
        { pair: 'p2', choices: { ...all('B'), meaning: 'tie' } }, // subline again (it is B here)
        { pair: 'p3', choices: { ...all('A'), wordplay: 'A' } }, // repeat: deepbeat wins everything (inconsistent but for wordplay)
    ]);
    const blind = tally(key, [b1]);
    assert.equal(blind.unblinded, false);
    assert.ok(blind.dimensions.overall.overall.every((o) => o.system.startsWith('S')), 'codes until --unblind');

    const r = tally(key, [b1], { unblind: true });
    assert.equal(r.votes, 2, 'two primary judgments');
    assert.equal(r.repeat_votes, 1);
    const overall = Object.fromEntries(r.dimensions.overall.overall.map((o) => [o.system, o]));
    assert.equal(overall.subline.p, 1, 'the repeat (a deepbeat win) is not counted');
    assert.equal(overall.subline.n, 2);
    const wordplay = Object.fromEntries(r.dimensions.wordplay.overall.map((o) => [o.system, o.p]));
    assert.equal(wordplay.deepbeat, 0.5);
    const meaning = Object.fromEntries(r.dimensions.meaning.overall.map((o) => [o.system, o.p]));
    assert.equal(meaning.subline, (1 + 0.5) / 2);
    assert.deepEqual(r.consistency, [{ rater: 'r1', compared: 6, agree: 1, rate: 1 / 6 }]);

    const consistent = ballot('r2', 'b2', [b1.votes[0], { pair: 'p3', choices: { ...all('B'), wordplay: 'A' } }]);
    assert.deepEqual(tally(key, [consistent]).consistency[0], { rater: 'r2', compared: 6, agree: 6, rate: 1 });
});

test('tally refuses ballots from another round, duplicate ballots, repeated raters and double answers', () => {
    const key = { round_id: 'r-1', dimensions: DIMS, pairs: [{ pair: 'p1', id: 'x', A: 'SA1', B: 'SB2' }] };
    const v = [{ pair: 'p1', choices: { overall: 'A' } }];
    assert.throws(() => tally(key, [{ round_id: 'r-0', ballot_id: 'a', rater: 'x', votes: v }]), /round_id/);
    assert.throws(() => tally(key, [{ round_id: 'r-1', ballot_id: 'a', rater: 'x', votes: v }, { round_id: 'r-1', ballot_id: 'a', rater: 'y', votes: v }]), /duplicate ballot_id/);
    assert.throws(() => tally(key, [{ round_id: 'r-1', ballot_id: 'a', rater: 'Ann ', votes: v }, { round_id: 'r-1', ballot_id: 'b', rater: 'ann', votes: v }]), /already submitted/);
    assert.throws(() => tally(key, [{ round_id: 'r-1', ballot_id: 'a', rater: '', votes: v }]), /missing rater/);
    assert.throws(() => tally(key, [{ round_id: 'r-1', ballot_id: 'a', rater: 'x', votes: [...v, ...v] }]), /answered twice/);
    assert.equal(tally(key, [{ round_id: 'r-1', ballot_id: 'a', rater: 'x', votes: v }]).votes, 1);
});

test('tally rejects a malformed choice and reads legacy single-choice votes as overall only', () => {
    const key = { dimensions: DIMS, pairs: [{ pair: 'p1', id: 'x', A: 'SA1', B: 'SB2' }] };
    assert.throws(() => tally(key, [{ votes: [{ pair: 'p1', choices: { overall: 'left' } }] }]), /bad choice/);
    const r = tally(key, [{ votes: [{ pair: 'p1', choice: 'B' }] }]);
    assert.equal(r.dimensions.overall.overall.find((o) => o.system === 'SB2').p, 1);
    assert.equal(r.dimensions.meaning.overall.length, 0);
});
