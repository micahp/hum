import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildNested, assertNested, parseMix, usableLines } from '../corpus/nested.js';
import { musicXmlLyrics } from '../corpus/ingest-uva-pdsa.js';
import { splitBook } from '../corpus/ingest-gutenberg.js';
import { loadCorpus } from '../lyrics/corpus.js';

// Synthetic pool: three genres with different song lengths, every song's lyrics unique.
const WORDS = ['river', 'stone', 'midnight', 'engine', 'harvest', 'window', 'thunder', 'silver', 'lantern', 'meadow', 'harbor', 'ember'];
function song(genre, i, nLines) {
    const lines = [];
    for (let k = 0; k < nLines; k++) lines.push(`${genre} ${i} line ${k} ${WORDS[(i + k) % WORDS.length]} ${WORDS[(i * 7 + k) % WORDS.length]}`);
    return { song_id: `${genre}-${i}`, lyrics: lines.join('\n'), source: `unit:${genre}`, usage_rights: 'test-only', genre, line_breaks: 'source' };
}
const POOL = [
    ...Array.from({ length: 120 }, (_, i) => song('rap', i, 40 + (i % 13))),
    ...Array.from({ length: 300 }, (_, i) => song('folk', i, 8 + (i % 9))),
    ...Array.from({ length: 300 }, (_, i) => song('hymn', i, 12 + (i % 5))),
];
const MIX = parseMix('rap=0.5,folk=0.3,hymn=0.2');
const SIZES = [400, 800, 1600];

test('nested: every subset is contained in the next and sizes are met', () => {
    const { subsets } = buildNested(POOL, { sizes: SIZES, mix: MIX, seed: 7 });
    assert.equal(subsets.length, 3);
    for (let i = 0; i < subsets.length; i++) {
        assert.ok(subsets[i].units >= SIZES[i], `${subsets[i].label} has ${subsets[i].units} < ${SIZES[i]}`);
        if (i) {
            const big = new Set(subsets[i].rows.map((r) => r.song_id));
            for (const r of subsets[i - 1].rows) assert.ok(big.has(r.song_id), `${r.song_id} of S${i} missing from S${i + 1}`);
            assert.ok(subsets[i].rows.length > subsets[i - 1].rows.length);
        }
    }
});

test('nested: composition (line share per stratum) is constant across sizes', () => {
    const { subsets } = buildNested(POOL, { sizes: SIZES, mix: MIX, seed: 7 });
    for (const s of subsets) {
        for (const [g, w] of MIX) {
            const share = s.byStratum[g].realized_share;
            // whole-song granularity: overshoot is at most one song per stratum
            assert.ok(Math.abs(share - w) < 0.06, `${s.label} ${g} share ${share.toFixed(3)} vs target ${w}`);
            const units = s.rows.filter((r) => r.genre === g).reduce((n, r) => n + usableLines(r.lyrics), 0);
            assert.equal(units, s.byStratum[g].units);
        }
    }
});

test('nested: deterministic for a seed, independent of input order; a new seed changes the draw', () => {
    const ids = (res) => res.subsets.map((s) => s.rows.map((r) => r.song_id).sort().join(','));
    const a = buildNested(POOL, { sizes: SIZES, mix: MIX, seed: 7 });
    const b = buildNested([...POOL].reverse(), { sizes: SIZES, mix: MIX, seed: 7 });
    const c = buildNested(POOL, { sizes: SIZES, mix: MIX, seed: 8 });
    assert.deepEqual(ids(a), ids(b));
    assert.notDeepEqual(ids(a), ids(c));
});

test('nested: infeasible size, unknown stratum and duplicate ids fail loudly', () => {
    assert.throws(() => buildNested(POOL, { sizes: [100000], mix: MIX }), /infeasible.*Largest feasible size/);
    assert.throws(() => buildNested(POOL, { sizes: [100], mix: parseMix('rap=1,jazz=1') }), /names stratum "jazz"/);
    assert.throws(() => buildNested([...POOL, POOL[0]], { sizes: [100], mix: MIX }), /duplicate song_id/);
    assert.throws(() => buildNested(POOL, { sizes: [800, 400], mix: MIX }), /ascending/);
});

test('nested: duplicate lyrics and rows without source line breaks are dropped before sampling', () => {
    const dup = { ...POOL[0], song_id: 'rap-dup', lyrics: POOL[0].lyrics.toUpperCase() };
    const flat = { ...POOL[1], song_id: 'rap-flat', lyrics: 'one long unbroken verse with many words in it', line_breaks: 'none-in-source' };
    const res = buildNested([...POOL, dup, flat], { sizes: [4000], mix: MIX, seed: 7 });
    assert.equal(res.dropped.duplicate_lyrics, 1);
    assert.equal(res.dropped.no_line_breaks, 1);
    const ids = new Set(res.subsets[0].rows.map((r) => r.song_id));
    assert.ok(!(ids.has('rap-dup') && ids.has(POOL[0].song_id)));
    assert.ok(!ids.has('rap-flat'));
});

test('assertNested rejects a non-nested ladder (the check can fail)', () => {
    const s1 = { label: 'S1', rows: [{ song_id: 'a' }, { song_id: 'b' }] };
    const s2 = { label: 'S2', rows: [{ song_id: 'a' }, { song_id: 'c' }] };
    assert.throws(() => assertNested([s1, s2]), /nesting violated/);
});

test('nested: a written subset loads through corpus.js with the same song and line counts', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-nested-'));
    try {
        const { subsets } = buildNested(POOL, { sizes: [400], mix: MIX, seed: 7 });
        const file = path.join(dir, 's1.jsonl');
        fs.writeFileSync(file, subsets[0].rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
        const c = loadCorpus(`jsonl:${file}`);
        assert.equal(c.songs, subsets[0].rows.length);
        assert.equal(c.lines, subsets[0].units);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('ingest: MusicXML syllables rejoin into words per verse without invented line breaks', () => {
    const note = (num, syl, t) => `<note><pitch/><lyric number="${num}"><syllabic>${syl}</syllabic><text>${t}</text></lyric></note>`;
    const xml = `<score-partwise><work><work-title>AFTER THE BALL</work-title></work><identification><creator type="composer">C. K. Harris</creator></identification>`
        + note(1, 'begin', 'Af') + note(1, 'end', 'ter') + note(1, 'single', 'the') + note(1, 'single', 'ball')
        + note(2, 'single', 'Man') + note(2, 'begin', 'y') + note(2, 'end', 'a') + '<note><rest/></note></score-partwise>';
    const r = musicXmlLyrics(xml);
    assert.equal(r.title, 'AFTER THE BALL');
    assert.deepEqual(r.creators, [{ role: 'composer', name: 'C. K. Harris' }]);
    assert.deepEqual(r.verses.map((v) => v.text), ['After the ball', 'Man ya']);
});

test('ingest: Gutenberg splitter keeps verse lines and stanza breaks, drops prose and footnote markers', () => {
    const text = [
        '*** START OF THE PROJECT GUTENBERG EBOOK TEST ***', '', 'PART I', '', '',
        'FIRST SONG', '',
        '    The river runs[1] down to the sea,', '    And carries all my grief with me.', '',
        '    The morning comes, the night is gone,', '',
        '[1] A footnote in prose.', '', '',
        'SECOND SONG', '', '    Only one line here today friend', '    and a second line of verse here', '',
        'A STUDY', 'prose', '*** END OF THE PROJECT GUTENBERG EBOOK TEST ***',
    ].join('\n');
    const book = { id: 1, start: /^PART I$/, end: /^A STUDY$/, verseIndent: 2,
        isTitle: (l, t, c) => /^[A-Z ]+$/.test(t) && c.blanksBefore >= 1 && !/^PART /.test(t) };
    const songs = splitBook(text, book);
    assert.deepEqual(songs.map((s) => s.title), ['FIRST SONG', 'SECOND SONG']);
    assert.equal(songs[0].lyrics, 'The river runs down to the sea,\nAnd carries all my grief with me.\n\nThe morning comes, the night is gone,');
    assert.deepEqual(songs[0].edits, ['footnote-markers-removed']);
});
