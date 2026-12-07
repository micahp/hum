import { test } from 'node:test';
import assert from 'node:assert/strict';

test('computational writer plans songs locally without any external LLM or Claude API key', async () => {
    process.env.LYRICS_WRITER = 'on';
    process.env.LYRICS_SYSTEM = 'subline';
    process.env.LYRICS_CANDIDATES = '16';
    const { planSong, writerEnabled } = await import('../server/writer.js?comp');
    assert.equal(writerEnabled(), true);

    const plan = await planSong({ idea: 'midnight train through the rain', style: 'boom bap hip hop', duration: 90 });
    assert.equal(plan.source, 'subline');
    assert.ok(plan.title.length > 0);
    assert.match(plan.lyrics, /\[Verse 1\]/);
    assert.match(plan.lyrics, /\[Chorus\]/);
    assert.equal(plan.lyrics_info.system, 'subline');
    assert.equal(plan.lyrics_info.rhyme_model, 'learned');
    assert.ok(plan.lyrics_info.score > 40);
    assert.ok(plan.lyrics_info.candidates_evaluated > 0);

    // User-supplied lyrics preserve exact text and record provenance source='user'
    const own = await planSong({ lyrics: '[Verse]\nMy own words here\nClear and sincere', style: 'folk' });
    assert.equal(own.source, 'user');
    assert.equal(own.lyrics, '[Verse]\nMy own words here\nClear and sincere');
    assert.equal(own.lyrics_info.system, 'user');

    // Instrumental requests return empty lyrics with provenance source='instrumental'
    const inst = await planSong({ idea: 'ambient ocean waves', instrumental: true });
    assert.equal(inst.source, 'instrumental');
    assert.equal(inst.lyrics, '');
});
