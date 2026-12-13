import { test } from 'node:test';
import assert from 'node:assert/strict';
import { continuationTarget } from '../public/spitfire-continuation.js';

test('written first row is included without mutating the draft', () => {
    const lines = ['I walked home tonight', '', '', ''];
    assert.deepEqual(continuationTarget(lines, 0), { slot: 1, insert: false, draft: lines, source: lines[0], anchor: 'tonight' });
    assert.equal(lines.length, 4);
});
test('middle written row creates a virtual destination, preserves following text', () => {
    const lines = ['first', 'second line', 'keep this'];
    const result = continuationTarget(lines, 1);
    assert.deepEqual(result.draft, ['first', 'second line', '', 'keep this']);
    assert.equal(result.slot, 2); assert.equal(result.insert, true); assert.equal(result.anchor, 'line');
    assert.deepEqual(lines, ['first', 'second line', 'keep this']);
});
test('final row appends a virtual empty target, empty row uses nearest preceding line', () => {
    assert.deepEqual(continuationTarget(['last line'], 0).draft, ['last line', '']);
    assert.equal(continuationTarget(['first night', '', ''], 2).anchor, 'night');
    assert.equal(continuationTarget([''], 0).anchor, '');
});
test('rejects invalid selection and virtual rows beyond API limit', () => {
    assert.throws(() => continuationTarget([''], 1));
    assert.throws(() => continuationTarget(Array(64).fill('line'), 63));
    assert.throws(() => continuationTarget(Array(65).fill(''), 0));
});
