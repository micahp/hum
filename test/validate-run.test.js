import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateRun } from '../bench/experiments/validate-run.js';

function fixture(mutate = (rows) => rows, manifestOver = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-run-'));
    const manifest = { config_hash: 'abc', systems: ['subline', 'concept'], seeds: 2, n_prompts: 2, references: [], ...manifestOver };
    let rows = [];
    for (const id of ['p1', 'p2']) for (const system of manifest.systems) for (let s = 0; s < 2; s++) rows.push({ id, system, seed_idx: s, config_hash: 'abc', lyrics: 'x' });
    rows = mutate(rows);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    fs.writeFileSync(path.join(dir, 'results.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    return dir;
}

test('validateRun accepts a complete grid and refuses each kind of defect', () => {
    assert.equal(validateRun(fixture()).rows.length, 8);
    assert.throws(() => validateRun(fixture((r) => r.slice(1))), /expected rows missing/);
    assert.throws(() => validateRun(fixture((r) => [...r, r[0]])), /duplicate/);
    assert.throws(() => validateRun(fixture((r) => r.map((x, i) => (i === 0 ? { ...x, config_hash: 'old' } : x)))), /config hash/);
    assert.throws(() => validateRun(fixture((r) => [...r, { id: 'p1', system: 'other', seed_idx: 0, config_hash: 'abc' }])), /not in the manifest/);
    const failed = fixture((r) => r.map((x, i) => (i === 0 ? { ...x, error: 'boom' } : x)));
    assert.throws(() => validateRun(failed), /failed rows/);
    const v = validateRun(failed, { allowFailures: true });
    assert.equal(v.failures.length, 1);
    assert.equal(v.rows.length, 7);
    assert.throws(() => validateRun(fixture(), { expected: { corpus: 'builtin' } }), /expected corpus/);
    assert.throws(() => validateRun(fixture((r) => r, { references: [{ file: 'bench/reference/llm-cohort.jsonl', sha256: 'deadbeef' }] })), /no longer hashes/);
});
