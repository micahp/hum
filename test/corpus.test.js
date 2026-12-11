import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSourceIndex, sourceOverlap, keywordCoverage } from '../lyrics/overlap.js';
import { loadCorpus, lyricLines } from '../lyrics/corpus.js';

const SOURCE = [
    'Built a vision in the dark made the spark my decision',
    'Cold pavement under streetlights counting footsteps in the rain',
];

test('overlap: verbatim line, spliced phrases and fresh text are told apart', () => {
    const idx = buildSourceIndex(SOURCE);
    const verbatim = sourceOverlap(SOURCE[0], idx);
    assert.equal(verbatim.verbatim_line_rate, 1);
    assert.equal(verbatim.near_copy_line_rate, 1);
    assert.equal(verbatim.ngram_copy_rate, 1);

    // phrase from line 1 + phrase from line 2: no verbatim line, but mostly copied windows
    const spliced = sourceOverlap('Built a vision in the dark, counting footsteps in the rain', idx);
    assert.equal(spliced.verbatim_line_rate, 0);
    assert.ok(spliced.ngram_copy_rate > 0.5 && spliced.ngram_copy_rate < 1, `spliced rate ${spliced.ngram_copy_rate}`);
    assert.ok(spliced.longest_copied_run >= 5);

    const fresh = sourceOverlap('Alief taught me to read the sky before the bus came', idx);
    assert.equal(fresh.verbatim_line_rate, 0);
    assert.equal(fresh.ngram_copy_rate, 0);
    assert.equal(fresh.longest_copied_run, 0);
});

test('overlap: case, punctuation and section markers do not hide copying', () => {
    const idx = buildSourceIndex(SOURCE);
    const r = sourceOverlap(`[Verse 1]\n${SOURCE[1].toUpperCase()}!!!`, idx);
    assert.equal(r.lines, 1);
    assert.equal(r.verbatim_line_rate, 1);
});

test('keywordCoverage counts exact content words only', () => {
    const kw = new Set(['rain', 'city', 'bus']);
    assert.equal(keywordCoverage('The rain and the bus', kw), 2 / 3);
    assert.equal(keywordCoverage('rainy cities', kw), 0);
    assert.equal(keywordCoverage('anything', new Set()), null);
});

test('corpus: jsonl needs rights metadata, drops duplicate songs and section markers', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-corpus-'));
    try {
        const ok = { song_id: 'a', source: 'unit', usage_rights: 'test-only', lyrics: '[Verse]\nthe long road home is paved with rain\n\n[Chorus]\nsay my name like it is a song' };
        const dup = { ...ok, song_id: 'b', lyrics: ok.lyrics.toUpperCase() };
        const good = path.join(dir, 'good.jsonl');
        fs.writeFileSync(good, [ok, dup].map((r) => JSON.stringify(r)).join('\n'));
        const c = loadCorpus(`jsonl:${good}`);
        assert.equal(c.songs, 1);
        assert.equal(c.duplicate_songs_dropped, 1);
        assert.deepEqual(c.rawLines, ['the long road home is paved with rain', 'say my name like it is a song']);
        assert.equal(c.heldout_valid, false);

        const bad = path.join(dir, 'bad.jsonl');
        fs.writeFileSync(bad, JSON.stringify({ song_id: 'c', source: 'unit', lyrics: 'a b c d e f' }));
        assert.throws(() => loadCorpus(`jsonl:${bad}`), /missing required field "usage_rights"/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    assert.deepEqual(lyricLines('[Hook]\n\nline one here\n(Chorus)\nline two here'), ['line one here', 'line two here']);
});

test('corpus: unknown ids and a missing MCFlow dir fail loudly', () => {
    assert.throws(() => loadCorpus('nope'), /Unknown corpus/);
    assert.throws(() => loadCorpus('mcflow-all', { mcflowDir: '/nonexistent/mcflow' }), /needs the MCFlow Humdrum directory/);
});

const here = path.dirname(fileURLToPath(import.meta.url));
const mcflowDir = path.resolve(here, '../data/mcflow/Humdrum');
test('corpus: mcflow-all is a strict superset of the artist-disjoint mcflow-train', { skip: !fs.existsSync(mcflowDir) && 'MCFlow not staged' }, () => {
    const train = loadCorpus('mcflow-train', { mcflowDir });
    const all = loadCorpus('mcflow-all', { mcflowDir });
    assert.equal(all.songs, 124);
    assert.equal(train.songs, 95);
    assert.equal(train.heldout_valid, true);
    assert.equal(all.heldout_valid, false);
    assert.ok(all.lines > train.lines);
    const trainSet = new Set(train.rawLines);
    assert.ok(all.rawLines.filter((l) => !trainSet.has(l)).length > 0);
});

test('corpus: only bare section labels are dropped, and unbroken prose rows fail loudly', () => {
    assert.deepEqual(lyricLines('Chorus\n(Verse 2):\nHook x2\nintroduce myself as loc\nverse after verse we ride\nOutro'), ['introduce myself as loc', 'verse after verse we ride']);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-unbroken-'));
    const file = path.join(dir, 'c.jsonl');
    fs.writeFileSync(file, JSON.stringify({ song_id: 'u1', source: 't', usage_rights: 't', lyrics: Array(60).fill('word').join(' ') }));
    assert.throws(() => loadCorpus(`jsonl:${file}`), /no line breaks/);
});
