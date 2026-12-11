#!/usr/bin/env node
// JamendoLyrics (github.com/f90/jamendolyrics): 79 Jamendo songs, lyrics licensed per song under
// Creative Commons ("LicenseType" column; the repo's MIT licence excludes the lyrics folder).
// Kept: English songs whose licence permits adaptation (no ND). The CSV names the licence family but
// not its version, so the rights string carries no version number and lyrics/corpus.js classes every
// row research-only. Promote a row only after reading the licence on its Jamendo track page.
import path from 'node:path';
import { RAW, CORPORA, politeGet, readJsonl, sha256, writeJsonl } from './lib.js';

const BASE = 'https://raw.githubusercontent.com/f90/jamendolyrics/master';
const dir = path.join(RAW, 'jamendolyrics');

function parseCsv(text) {
    const [head, ...rows] = text.trim().split('\n').map((l) => l.split(','));
    return rows.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] || '').trim()])));
}

const csv = (await politeGet(`${BASE}/JamendoLyrics.csv`, path.join(dir, 'JamendoLyrics.csv'))).buf.toString('utf8');
const meta = parseCsv(csv);
if (meta.length !== 79) throw new Error(`expected 79 rows in JamendoLyrics.csv, got ${meta.length}`);
const keep = meta.filter((m) => m.Language === 'English' && !/ND/.test(m.LicenseType));
const rows = [];
for (const m of keep) {
    const name = m.Filepath.replace(/\.mp3$/, '.txt');
    const got = await politeGet(`${BASE}/lyrics/${encodeURIComponent(name)}`, path.join(dir, 'lyrics', name));
    if (!got.buf) throw new Error(`missing lyrics for ${name}`);
    const text = got.buf.toString('utf8').replace(/\r\n?/g, '\n').trim();
    const lines = text.split('\n').filter((l) => l.trim());
    if (lines.length < 4) throw new Error(`${name}: ${lines.length} lines, line breaks lost?`);
    const lic = m.LicenseType.replace(/^CC\s+/, '').toLowerCase();
    rows.push({
        song_id: `jamendo-${m.URL.match(/track\/(\d+)/)[1]}`, lyrics: text, source: 'jamendolyrics:f90@master',
        usage_rights: `cc-${lic} (version not stated in JamendoLyrics.csv; see track page) via Jamendo`,
        artist: m.Artist, title: m.Title, genre: m.Genre.toLowerCase(), language: 'en', url: m.URL,
        line_breaks: 'source', raw_sha256: sha256(got.buf),
    });
}
const out = writeJsonl(path.join(CORPORA, 'jamendolyrics-en.jsonl'), rows);
console.log(JSON.stringify({ ...out, kept: rows.length, of: meta.length, csv_sha256: sha256(csv), lines: rows.reduce((n, r) => n + r.lyrics.split('\n').filter((l) => l.trim()).length, 0) }));
