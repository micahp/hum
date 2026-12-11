#!/usr/bin/env node
// Ingest public-domain song collections from Project Gutenberg into corpus.js jsonl rows.
//
//   node corpus/ingest-gutenberg.js [--out data/corpora/gutenberg-songs.jsonl] [--only 27195,21300]
//
// Rights basis (see docs/CORPUS-ACQUISITION.md): every book below was first published in the
// United States in 1922 or earlier (year read from the book's own title/copyright page), so the
// underlying texts are public domain in the US. Project Gutenberg's license governs its trademark
// and the eBook wrapper; we drop the PG header and footer and keep only the song text.
//
// Download: the PGLAF mirror (gutenberg.pglaf.org), one request per 2 s, generic User-Agent,
// cached under data/corpora/raw/gutenberg/. The www.gutenberg.org site forbids robots.
//
// Splitting a book into songs uses a per-book title rule (documented in BOOKS). Song text keeps
// the source line breaks and stanza breaks. Two edits only, both recorded per row in `edits`:
//   - inline footnote markers like "[1]" are removed;
//   - editorial stanza numbers at line start ("2 See where...") are removed in the hymnal.
// Prose (introductions, notes, footnotes) is dropped by the per-book verse-indent rule.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { CORPORA, RAW, politeGet, sha256, writeJsonl } from './lib.js';
import { usableLines } from './nested.js';

const MIRROR = 'https://gutenberg.pglaf.org';

const allCapsTitle = (t) => /[A-Z]/.test(t) && !/[a-z]/.test(t.replace(/\[\d+\]/g, '')) && t.length <= 70;
const indentOf = (l) => l.match(/^ */)[0].length;
const NOT_A_SONG = /^(COLLECTOR'S NOTE|NOTES?|INTRODUCTION|PREFACE|CONTENTS|INDEX)\b/;
// A line that holds only a page number (printed page furniture), and a page number printed
// at the far right of a verse line.
const PAGE_ONLY = /^\s{20,}\d{1,3}\s*$/;
const PAGE_TAIL = /\s{6,}\d{1,3}\s*$/;

// Each book: where songs start/end, how a song title looks, how indented verse is.
//   start/end: regex for the first line of the song section / first line after it.
//   isTitle(rawLine, trimmed, ctx): ctx = { blanksBefore }.
//   verseIndent: lines indented less than this are prose and dropped (0 keeps everything).
//   section(trimmed): returns a section name when the line is a section header (kept as metadata).
export const BOOKS = [
    {
        id: 27195, year: 1922, title: 'Negro Folk Rhymes, Wise and Otherwise', editor: 'Thomas W. Talley (collector)',
        genre: 'folk', subgenre: 'african-american-folk-rhyme', region: 'US South', artist: 'traditional',
        start: /^PART I$/, end: /^A STUDY IN NEGRO FOLK RHYMES$/,
        section: (t) => (/SECTION$/.test(t) ? t : null),
        isTitle: (l, t, c) => indentOf(l) === 0 && allCapsTitle(t) && c.blanksBefore >= 1 && !/^PART /.test(t),
        verseIndent: 2,
    },
    {
        id: 35592, year: 1912, title: 'Some Current Folk-Songs of the Negro', editor: 'W. H. Thomas (collector)',
        genre: 'folk', subgenre: 'african-american-folk-song', region: 'US South (Texas)', artist: 'traditional',
        start: /^SOME CURRENT FOLK-SONGS OF THE NEGRO/, end: /^\*\*\* ?END OF/,
        isTitle: (l, t, c) => indentOf(l) === 0 && allCapsTitle(t) && c.blanksBefore >= 1
            && !/^(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)\.?$/.test(t),
        verseIndent: 2,
    },
    {
        id: 21300, year: 1916, title: 'Cowboy Songs and Other Frontier Ballads (1916 edition)', editor: 'John A. Lomax (compiler)',
        genre: 'folk', subgenre: 'cowboy-frontier-ballad', region: 'US West', artist: 'traditional',
        start: /^COWBOY SONGS$/, startOccurrence: 2, end: /^\*\*\* ?END OF/,
        isTitle: (l, t, c) => indentOf(l) === 0 && allCapsTitle(t) && c.blanksBefore >= 2 && !NOT_A_SONG.test(t),
        verseIndent: 2,
    },
    {
        id: 21723, year: 1919, title: 'Songs of the Cattle Trail and Cow Camp', editor: 'John A. Lomax (compiler)',
        genre: 'folk', subgenre: 'cowboy-verse', region: 'US West', artist: 'various (many attributed poets)',
        start: /^CONTENTS$/, end: /^THE END$/,
        section: (t) => (/^PART [IVX]+\b/.test(t) ? t : null),
        isTitle: (l, t, c) => indentOf(l) === 0 && allCapsTitle(t) && c.blanksBefore >= 2 && t !== 'CONTENTS',
        verseIndent: 4,
        attribution: /^\s{12,}_[^_]+\._?\s*$/,
    },
    ...[
        [48494, 1866, 'Beadle\'s Dime Song Book No. 1'],
        [49628, 1861, 'Beadle\'s Dime Union Song Book No. 2'],
        [49629, 1860, 'Beadle\'s Dime Song Book No. 3'],
        [50041, 1860, 'Beadle\'s Dime Song Book No. 4'],
    ].map(([id, year, title]) => ({
        id, year, title, editor: 'Irwin P. Beadle & Co. (publisher)',
        genre: 'popular', subgenre: 'parlor-minstrel-comic-song-1850s-60s', region: 'US', artist: 'various (mostly uncredited)',
        // The song section opens at the first running head "BEADLE'S" that sits under a page number.
        start: (lines, i) => /^BEADLE[’']S(\s+\d+)?$/.test(lines[i].trim()) && (/\d$/.test(lines[i]) || lines.slice(Math.max(0, i - 3), i).some((l) => PAGE_ONLY.test(l))),
        end: /^(BEADLE[’']S )?DIME PUBLICATIONS|^BEADLE[’']S DIME SONG BOOKS|^CONTENTS\b|^\*\*\* ?END OF/i,
        // Titles are indented 2+ (usually centered) and preceded by 3+ blank lines; refrains and
        // CHORUS markers follow a single blank line.
        isTitle: (l, t, c) => indentOf(l) >= 2 && c.blanksBefore >= 3 && /[a-z]/.test(t)
            && !/^(chorus|beadle|dime|no\.)/i.test(t) && !/(&c\.|etc\.)$/.test(t),
        cleanTitle: (t) => t.replace(/\s{3,}\d+$/, '').trim(),
        drop: [/copied by permission/i, /owners? of the copyright/i, /^\s*(Boston|Philadelphia|New York|Baltimore)\b.*copyright/i,
            /^\s*BEADLE[’']S\s*\d*$/, /^\s*(DIME )?(UNION )?SONG BOOK\.?\s*\d*$/i, /^\s*No\. \d+\.?\s*\d*$/,
            /^\s*AIR\s*[-:\u2014]/i, /^\s*Inscribed to\b/i],
        attribution: /^\s{2,}BY [A-Z][A-Z .,'’&-]+\.?\s*$/,
        verseIndent: 2,
    })),
    {
        id: 16455, year: 1890, title: 'The Otterbein Hymnal', editor: 'Edmund S. Lorenz (editor); copyright 1886, W. J. Shuey',
        genre: 'hymn', subgenre: 'protestant-hymn', region: 'US (hymn texts mostly British/US 1700s-1800s)', artist: 'various hymn writers',
        start: /^1\s+\S.*\.\s*$/, end: /^INDEX OF FIRST LINES/,
        isTitle: (l, t, c) => /^\d{1,4}\s{2,}\S/.test(l) && c.blanksBefore >= 1,
        cleanTitle: (t) => t.replace(/^\d+\s+/, '').replace(/\s{2,}/g, ' '),
        verseIndent: 0,
        drop: [/^\s{3,}\S/, /^_[^_]+_\s+\(\d+\)\s*$/, /^\[.*\]$/],
        stanzaNumbers: true,
    },
];

function bookUrl(id) {
    const s = String(id);
    const dir = s.length === 1 ? `0/${s}` : `${s.slice(0, -1).split('').join('/')}/${s}`;
    return (suffix) => `${MIRROR}/${dir}/${s}${suffix}`;
}

async function fetchBook(id) {
    const url = bookUrl(id);
    for (const suffix of ['-0.txt', '.txt', '-8.txt']) {
        const cache = path.join(RAW, 'gutenberg', `${id}${suffix}`);
        const r = await politeGet(url(suffix), cache);
        if (r.buf) {
            const enc = suffix === '-8.txt' ? 'latin1' : 'utf8';
            return { text: r.buf.toString(enc), url: url(suffix), sha256: sha256(r.buf), cached: r.cached };
        }
    }
    throw new Error(`Gutenberg #${id}: no text file found on ${MIRROR}`);
}

/** Split one book's text into songs. Exported for tests and audits. */
export function splitBook(text, book) {
    const all = text.replace(/\r\n?/g, '\n').split('\n');
    const s0 = all.findIndex((l) => /^\*\*\* ?START OF/.test(l));
    const e0 = all.findIndex((l) => /^\*\*\* ?END OF/.test(l));
    if (s0 < 0 || e0 < 0) throw new Error(`#${book.id}: Gutenberg START/END markers not found`);
    const lines = all.slice(s0 + 1, e0);

    let start = -1;
    let seen = 0;
    for (let i = 0; i < lines.length; i++) {
        const hit = typeof book.start === 'function' ? book.start(lines, i) : book.start.test(lines[i].trim());
        if (hit && ++seen === (book.startOccurrence || 1)) { start = i; break; }
    }
    if (start < 0) throw new Error(`#${book.id}: start marker ${book.start} not found`);
    let end = lines.findIndex((l, i) => i > start && book.end.test(l.trim()));
    if (end < 0) end = lines.length;

    const songs = [];
    let cur = null;
    let section = null;
    let blanks = 99;
    const flush = () => {
        if (!cur) return;
        const song = finishSong(cur, book);
        if (song) songs.push(song);
        cur = null;
    };
    for (let i = start; i < end; i++) {
        const raw = lines[i];
        const t = raw.trim();
        if (PAGE_ONLY.test(raw)) continue;
        if (!t) { blanks++; if (cur) cur.lines.push(''); continue; }
        // Dropped furniture (permission notes, tune lines) is invisible to the blank-line count.
        if (book.drop?.some((re) => re.test(raw))) continue;
        const ctx = { blanksBefore: blanks };
        blanks = 0;
        const sec = book.section?.(t);
        if (sec) { flush(); section = sec; continue; }
        // A title cannot directly follow another title: the first verse line after a heading and
        // its permission note is verse even when 3+ blank lines precede it.
        const awaitingVerse = cur && !cur.lines.some(Boolean);
        if (!awaitingVerse && book.isTitle(raw, t, ctx)) {
            flush();
            const title = (book.cleanTitle ? book.cleanTitle(t) : t).replace(/\[\d+\]/g, '').replace(/[.\s]+$/, '');
            cur = { title, section, lines: [], attribution: null };
            continue;
        }
        if (!cur) continue;
        if (book.attribution?.test(raw)) { cur.attribution = t.replace(/^BY /, '').replace(/_/g, '').replace(/\.$/, '').trim(); continue; }
        if (indentOf(raw) < book.verseIndent) { cur.lines.push(''); continue; }
        cur.lines.push(raw);
    }
    flush();
    return songs;
}

function finishSong(cur, book) {
    const edits = new Set();
    let ls = cur.lines.map((l) => {
        let out = l;
        if (PAGE_TAIL.test(out)) { out = out.replace(PAGE_TAIL, ''); edits.add('page-numbers-removed'); }
        if (/\[\d+\]/.test(out)) { out = out.replace(/\s?\[\d+\]/g, ''); edits.add('footnote-markers-removed'); }
        if (book.stanzaNumbers && /^\d{1,2} \S/.test(out)) { out = out.replace(/^\d{1,2} /, ''); edits.add('stanza-numbers-removed'); }
        return out.replace(/\s+$/, '');
    });
    // collapse runs of blank lines to one stanza break, trim ends
    ls = ls.filter((l, i) => l || (i > 0 && ls[i - 1]));
    while (ls.length && !ls[0]) ls.shift();
    while (ls.length && !ls[ls.length - 1]) ls.pop();
    const verse = ls.filter(Boolean);
    if (verse.length < 2) return null;
    const minIndent = Math.min(...verse.map(indentOf));
    ls = ls.map((l) => (l ? l.slice(minIndent) : l));
    return { title: cur.title, section: cur.section, attribution: cur.attribution, lyrics: ls.join('\n'), edits: [...edits] };
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'untitled';

async function main() {
    const { values: args } = parseArgs({
        options: {
            out: { type: 'string', default: path.join(CORPORA, 'gutenberg-songs.jsonl') },
            only: { type: 'string' },
        },
    });
    const only = args.only ? new Set(args.only.split(',').map(Number)) : null;
    const rows = [];
    const report = [];
    for (const book of BOOKS) {
        if (only && !only.has(book.id)) continue;
        const { text, url, sha256: rawSha, cached } = await fetchBook(book.id);
        const songs = splitBook(text, book);
        if (!songs.length) throw new Error(`#${book.id}: 0 songs split; the title rule is wrong for this book`);
        songs.forEach((s, i) => {
            rows.push({
                song_id: `pg${book.id}-${String(i + 1).padStart(3, '0')}-${slug(s.title)}`,
                lyrics: s.lyrics,
                source: `gutenberg:${book.id}`,
                usage_rights: `public-domain-us (book first published ${book.year}, before 1931); Project Gutenberg header/footer and trademark removed`,
                artist: s.attribution || book.artist,
                title: s.title,
                language: 'en',
                genre: book.genre,
                subgenre: book.subgenre,
                year: book.year,
                year_kind: 'collection-published',
                region: book.region,
                url: `https://www.gutenberg.org/ebooks/${book.id}`,
                book_title: book.title,
                editor: book.editor,
                section: s.section || undefined,
                line_breaks: 'source',
                edits: s.edits.length ? s.edits : undefined,
                raw_sha256: rawSha,
            });
        });
        const usable = songs.reduce((n, s) => n + usableLines(s.lyrics), 0);
        report.push({ id: book.id, year: book.year, songs: songs.length, usable_lines: usable, url, raw_sha256: rawSha, cached });
        console.error(`#${book.id} ${book.title}: ${songs.length} songs, ${usable} usable lines (${cached ? 'cached' : 'downloaded'})`);
    }
    const w = writeJsonl(args.out, rows);
    fs.writeFileSync(args.out.replace(/\.jsonl$/, '.report.json'), JSON.stringify({ written: w, books: report }, null, 2) + '\n');
    console.log(JSON.stringify(w));
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
}
