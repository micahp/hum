#!/usr/bin/env node
// Ingest the lyric underlay of The Public Domain Song Anthology (Berger & Israels, Aperio /
// UVA Library, 2020) from its UVA Dataverse deposit, doi:10.18130/V3/C4RD06 (license CC0 1.0).
//
//   node corpus/ingest-uva-pdsa.js [--out data/corpora/uva-pdsa.jsonl]
//
// Source files are MusicXML lead sheets. Lyrics are stored one syllable per note
// (<lyric number=...><syllabic>begin|middle|end|single</syllabic><text>..</text>), so the
// source has ORDERED text but NO lyric line breaks. We rejoin syllables into words and keep
// one verse (lyric number) per paragraph; we do NOT invent line breaks. Rows carry
// line_breaks: "none-in-source" and the nested builder excludes them unless asked.
//
// Download: Dataverse native API, one request per second, generic User-Agent, cached under
// data/corpora/raw/uva-pdsa/.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { CORPORA, RAW, politeGet, sha256, writeJsonl } from './lib.js';

const DATAVERSE = 'https://dataverse.lib.virginia.edu';
const DOI = 'doi:10.18130/V3/C4RD06';

const decode = (s) => s
    .replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');

/** Extract { title, creators, verses: [{ number, text }] } from a MusicXML string. */
export function musicXmlLyrics(xml) {
    const title = decode((xml.match(/<work-title>([^<]*)<\/work-title>/) || xml.match(/<movement-title>([^<]*)<\/movement-title>/) || [, ''])[1]).trim();
    const creators = [...xml.matchAll(/<creator type="([^"]+)">([^<]*)<\/creator>/g)].map((m) => ({ role: m[1], name: decode(m[2]).trim() }));
    const verses = new Map();
    // Notes in document order; within a part, measures and notes are in time order.
    for (const note of xml.matchAll(/<note\b[\s\S]*?<\/note>/g)) {
        for (const ly of note[0].matchAll(/<lyric\b([^>]*)>([\s\S]*?)<\/lyric>/g)) {
            const num = (ly[1].match(/number="([^"]+)"/) || [, '1'])[1];
            const syl = (ly[2].match(/<syllabic>([^<]+)<\/syllabic>/) || [, 'single'])[1];
            const texts = [...ly[2].matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => decode(m[1]));
            if (!texts.length) continue;
            const t = texts.join(' ');
            if (!verses.has(num)) verses.set(num, []);
            verses.get(num).push({ syl, t });
        }
    }
    const out = [];
    for (const [number, syls] of verses) {
        let s = '';
        for (const { syl, t } of syls) {
            s += t;
            if (syl === 'single' || syl === 'end') s += ' ';
        }
        const text = s.replace(/\s+/g, ' ').trim();
        if (text) out.push({ number, text });
    }
    return { title, creators, verses: out };
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'untitled';

async function main() {
    const { values: args } = parseArgs({ options: { out: { type: 'string', default: path.join(CORPORA, 'uva-pdsa.jsonl') } } });
    const rawDir = path.join(RAW, 'uva-pdsa');
    const meta = await politeGet(`${DATAVERSE}/api/datasets/:persistentId/?persistentId=${DOI}`, path.join(rawDir, 'dataset.json'), { delayMs: 1000 });
    const ds = JSON.parse(meta.buf.toString('utf8'));
    const v = ds.data.latestVersion;
    const license = v.license?.name || v.termsOfUse || 'UNKNOWN';
    if (!/CC0/.test(license)) throw new Error(`UVA PDSA license is "${license}", expected CC0; re-audit before ingesting`);
    const xmlFiles = v.files.filter((f) => f.dataFile.filename.toLowerCase().endsWith('.xml'));
    if (!xmlFiles.length) throw new Error('UVA PDSA: 0 MusicXML files listed');
    const rows = [];
    let noLyrics = 0;
    for (const f of xmlFiles) {
        const name = f.dataFile.filename;
        const r = await politeGet(`${DATAVERSE}/api/access/datafile/${f.dataFile.id}`, path.join(rawDir, 'xml', name), { delayMs: 1000 });
        const xml = r.buf.toString('utf8');
        const { title, creators, verses } = musicXmlLyrics(xml);
        if (!verses.length) { noLyrics++; continue; }
        const label = title || name.replace(/\.xml$/i, '');
        rows.push({
            song_id: `uva-pdsa-${slug(label)}`,
            lyrics: verses.map((x) => x.text).join('\n\n'),
            source: 'uva-pdsa',
            usage_rights: 'CC0-1.0 (UVA Dataverse deposit); songs selected by the editors as US public domain (published before 1925)',
            artist: creators.map((c) => `${c.name} (${c.role})`).join('; ') || undefined,
            title: label,
            language: 'en',
            genre: 'popular',
            subgenre: 'american-popular-standard-pre-1925',
            region: 'US',
            url: `https://doi.org/10.18130/V3/C4RD06`,
            datafile_id: f.dataFile.id,
            verses: verses.length,
            line_breaks: 'none-in-source',
            raw_sha256: sha256(r.buf),
        });
    }
    // Several songs share a title; make ids unique deterministically.
    const seen = new Map();
    for (const row of rows) {
        const n = (seen.get(row.song_id) || 0) + 1;
        seen.set(row.song_id, n);
        if (n > 1) row.song_id += `-${n}`;
    }
    const w = writeJsonl(args.out, rows);
    const words = rows.reduce((n, r) => n + r.lyrics.split(/\s+/).length, 0);
    const report = { written: w, license, dataset_version: `${v.versionNumber}.${v.versionMinorNumber}`, release_time: v.releaseTime,
        files_listed: v.files.length, xml_files: xmlFiles.length, songs_with_lyrics: rows.length, xml_without_lyrics: noLyrics, words };
    fs.writeFileSync(args.out.replace(/\.jsonl$/, '.report.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
}
