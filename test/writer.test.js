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

test('the app composes from the configured generation corpus and records it; a bad corpus fails loudly', async () => {
    const { config } = await import('../server/config.js');
    const { planSong, generationCorpus } = await import('../server/writer.js?corpus');
    const saved = config.lyricsCorpus;
    try {
        config.lyricsCorpus = 'builtin';
        const plan = await planSong({ idea: 'midnight train through the rain', style: 'boom bap hip hop', duration: 60 });
        assert.equal(plan.lyrics_info.corpus, 'builtin');
        assert.equal(plan.lyrics_info.corpus_sha256, generationCorpus().corpus.sha256);
        assert.equal(plan.lyrics_info.corpus_lines, generationCorpus().corpus.lines);

        // A jsonl corpus: every sung line must come from it (subline splices phrases of its lines).
        const fs = await import('node:fs');
        const os = await import('node:os');
        const path = await import('node:path');
        const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hum-corpus-')), 'c.jsonl');
        const songs = Array.from({ length: 12 }, (_, i) => ({
            song_id: `s${i}`, source: 'test', usage_rights: 'test-only',
            lyrics: [`zebra lantern ${i} glowing over quiet harbor water`, `copper river ${i} running under broken willow branches`, `velvet thunder ${i} rolling past the silver mountain`].join('\n'),
        }));
        fs.writeFileSync(file, songs.map((s) => JSON.stringify(s)).join('\n'));
        config.lyricsCorpus = `jsonl:${file}`;
        const p2 = await planSong({ idea: 'harbor at night', style: 'folk', duration: 60 });
        assert.equal(p2.lyrics_info.corpus, `jsonl:${file}`);
        const vocab = new Set(songs.flatMap((s) => s.lyrics.toLowerCase().split(/\W+/)));
        const sung = p2.lyrics.split('\n').filter((l) => l && !l.startsWith('['));
        for (const w of sung.join(' ').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) assert.ok(vocab.has(w), `"${w}" is not from the configured corpus`);

        config.lyricsCorpus = 'jsonl:/nonexistent/corpus.jsonl';
        await assert.rejects(planSong({ idea: 'x', style: 'folk' }), /not found/);
    } finally {
        config.lyricsCorpus = saved;
    }
});
