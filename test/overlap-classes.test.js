import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSourceIndex, sourceOverlap } from '../lyrics/overlap.js';

// "in the middle of the night" recurs across >= 3 source lines: a common phrase.
const SOURCE = [
    'I was standing in the middle of the night with nothing',
    'we danced in the middle of the night again',
    'she left me in the middle of the night alone',
    'turned the pressure into treasure every scar a new revision',
    'cold pavement under streetlights counting footsteps in the rain',
];
const idx = buildSourceIndex(SOURCE);

test('overlap: a stock phrase is copying by the old metric but common, not substantial', () => {
    const o = sourceOverlap('[V]\nout here in the middle of the night we ride', idx);
    assert.ok(o.ngram_copy_rate > 0.4, 'the raw 4-gram rate still counts it');
    assert.equal(o.distinctive_ngram_copy_rate, 0);
    assert.equal(o.common_ngram_copy_rate, o.ngram_copy_rate);
    assert.equal(o.substantial_spans, 0);
});

test('overlap: high-frequency-word 4-grams are common even when seen once', () => {
    const one = buildSourceIndex(['and I do not know what to do now']);
    const o = sourceOverlap('[V]\nbaby I do not know what to say', one);
    assert.ok(o.ngram_copy_rate > 0);
    assert.equal(o.distinctive_ngram_copy_rate, 0);
    assert.equal(o.substantial_spans, 0);
});

test('overlap: a copied distinctive line is substantial reproduction', () => {
    const o = sourceOverlap('[V]\nturned the pressure into treasure every scar a new revision', idx);
    assert.equal(o.substantial_spans, 1);
    assert.equal(o.substantial_copy_word_rate, 1);
    assert.equal(o.distinctive_ngram_copy_rate, 1);
});

test('overlap: a short distinctive splice is distinctive copying but below the substantial span length', () => {
    const o = sourceOverlap('[V]\nturned the pressure into gold for my mother', idx);
    assert.ok(o.distinctive_ngram_copy_rate > 0);
    assert.equal(o.substantial_spans, 0);
    // The threshold is a parameter, not a fact: at 4 words the same 4-word splice counts.
    assert.equal(sourceOverlap('[V]\nturned the pressure into gold for my mother', idx, { spanWords: 4 }).substantial_spans, 1);
});

test('overlap: repeated identical source lines do not inflate document frequency', () => {
    const rep = buildSourceIndex(Array(5).fill('counting footsteps in the rain tonight'));
    const o = sourceOverlap('[V]\ncounting footsteps in the rain', rep);
    assert.equal(o.common_ngram_copy_rate, 0, 'one line repeated five times is df 1, not df 5');
    assert.ok(o.distinctive_ngram_copy_rate > 0);
});

test('overlap: two distinctive phrases spliced side by side are two short spans, not one long one', () => {
    const src = buildSourceIndex(['zebra lanterns glowing over harbor', 'copper rivers running under willows']);
    const o = sourceOverlap('[V]\nzebra lanterns glowing over copper rivers running under', src);
    assert.equal(o.longest_copied_run, 8, 'the legacy run metric merges the splice');
    assert.equal(o.substantial_spans, 0, 'no 8-word stretch of this line exists in the source');
    assert.equal(sourceOverlap('[V]\nzebra lanterns glowing over copper rivers running under', src, { spanWords: 4 }).substantial_spans, 2);
});

test('overlap: a short distinctive source line copied whole is substantial; a short stock line is not', () => {
    const src = buildSourceIndex(['velvet thunder rolls past midnight', 'I do not know what to do']);
    assert.equal(sourceOverlap('[V]\nvelvet thunder rolls past midnight', src).substantial_spans, 1);
    assert.equal(sourceOverlap('[V]\nI do not know what to do', src).substantial_spans, 0);
});
