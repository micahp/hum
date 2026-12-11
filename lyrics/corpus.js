// Generation corpora for the composer (separate from the phonology corpus).
//
//   builtin        the 48 hand-written lines shipped in compose.js (E0)
//   mcflow-train   MCFlow songs of the 36 artist-disjoint TRAIN artists (95 songs, E1).
//                  Held-out MCFlow performance claims are valid only with this corpus.
//   mcflow-all     all 124 MCFlow songs (E2). A GENERATION configuration: no MCFlow song
//                  is held out, so it must never be reported as artist-disjoint validation.
//   jsonl:<path>   ordered lyric text: one JSON object per line with
//                  { song_id, lyrics, source, usage_rights, [artist, title, language, genre, ...] }.
//
// Every loader returns the same descriptor so a benchmark manifest can pin exactly what
// the generator was allowed to see.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { BUILT_IN_CORPUS } from './compose.js';
import { loadMCFlowCorpus } from './mcflow.js';
import { splitArtists } from './fit_phonemes.js';

const MIN_WORDS = 4;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const wordCount = (t) => t.split(/\s+/).filter(Boolean).length;

export const CORPUS_IDS = ['builtin', 'mcflow-train', 'mcflow-all'];

// Publication class: lyrics/rights.js decides from REVIEWED rights metadata (corpus/rights-review.json),
// never from a free-text usage_rights prefix. Research-only output must never be published or sent
// to an external audio provider (server/songs.js, server/providers/index.js enforce this).
import { corpusRights, loadRightsRegistry } from './rights.js';

function descriptor(id, label, songs, lines, extra = {}) {
    return {
        id,
        label,
        songs,
        rawLines: lines,
        lines: lines.length,
        sha256: sha256(lines.join('\n')),
        ...extra,
    };
}

// A bare section label only: "Chorus", "(Verse 2):", "Hook x2". It used to match any line that
// STARTED with a label word, so "introduce myself as loc" (MCFlow) and 5 Gutenberg lines were dropped.
const SECTION_MARKER = /^\(?\s*(chorus|verse|bridge|hook|intro|outro|refrain|pre-chorus)(\s*\d+)?(\s*[x×]\s*\d+)?\s*\)?:?$/i;
// A song with more words than this and no line break is prose-formatted text, not lyric lines.
const UNBROKEN_MAX_WORDS = 40;

/** Split raw lyric text into sung lines: drops `[Section]` markers and blank lines. */
export function lyricLines(lyrics) {
    return String(lyrics)
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !/^\[[^\]]*\]$/.test(l) && !SECTION_MARKER.test(l));
}

export function loadCorpus(spec, { mcflowDir, rightsRegistry, territory = null } = {}) {
    if (spec === 'builtin') {
        return descriptor('builtin', 'built-in 48 lines', 0, [...BUILT_IN_CORPUS], {
            heldout_valid: false,
            publication: 'allowed',
            rights: { publication: 'allowed', licenses: ['hum-original'], output_license: null, attribution: [], reasons: {} },
            note: 'hand-written by the engine authors; not real song lyrics',
        });
    }

    if (spec === 'mcflow-train' || spec === 'mcflow-all') {
        if (!mcflowDir || !fs.existsSync(mcflowDir)) {
            throw new Error(`corpus "${spec}" needs the MCFlow Humdrum directory (looked for ${mcflowDir || '<unset>'}). Stage it at data/mcflow/Humdrum or pass --mcflow.`);
        }
        const { songs, manifest } = loadMCFlowCorpus(mcflowDir);
        const { trainSongs } = splitArtists(songs, { folds: 5, testFold: 0 });
        const use = spec === 'mcflow-train' ? trainSongs : songs;
        const lines = use.flatMap((s) => s.lines.map((l) => l.text)).filter((t) => wordCount(t) >= MIN_WORDS);
        if (!lines.length) throw new Error(`corpus "${spec}" resolved 0 usable lines`);
        return descriptor(spec, spec === 'mcflow-train' ? 'MCFlow 95 train-artist songs' : 'MCFlow all 124 songs', use.length, lines, {
            mcflow_sha256: manifest.sha256,
            heldout_valid: spec === 'mcflow-train',
            publication: 'research-only',
            rights: { publication: 'research-only', licenses: [], output_license: null, attribution: [], reasons: { 'MCFlow: local research use only, no publication rights': 1 } },
            note: spec === 'mcflow-all' ? 'generation configuration: no held-out MCFlow songs' : 'artist-disjoint from the 9 held-out test artists',
        });
    }

    if (spec.startsWith('jsonl:')) {
        const file = spec.slice('jsonl:'.length);
        if (!fs.existsSync(file)) throw new Error(`corpus file not found: ${file}`);
        const seen = new Set();
        const lines = [];
        const rights = new Set();
        const sources = new Set();
        const rightsRows = [];
        let songs = 0;
        let dupes = 0;
        for (const [n, raw] of fs.readFileSync(file, 'utf8').split('\n').entries()) {
            if (!raw.trim()) continue;
            let row;
            try { row = JSON.parse(raw); } catch (e) { throw new Error(`${file}:${n + 1} is not valid JSON (${e.message})`); }
            for (const f of ['song_id', 'lyrics', 'source', 'usage_rights']) {
                if (!row[f]) throw new Error(`${file}:${n + 1} missing required field "${f}"`);
            }
            if (!/\n/.test(String(row.lyrics).trim()) && wordCount(String(row.lyrics)) > UNBROKEN_MAX_WORDS) {
                throw new Error(`${file}:${n + 1} song ${row.song_id} has no line breaks; lyric lines cannot be recovered (preserve the source's line boundaries)`);
            }
            const norm = String(row.lyrics).toLowerCase().replace(/[^a-z0-9' \n]/g, '').replace(/\s+/g, ' ').trim();
            const h = sha256(norm);
            if (seen.has(h)) { dupes++; continue; }
            seen.add(h);
            songs++;
            rights.add(row.usage_rights);
            sources.add(row.source);
            rightsRows.push({ source: row.source, license: row.license, artist: row.artist, author: row.author, title: row.title, url: row.url, grant_sha256: row.grant_sha256 });
            for (const l of lyricLines(row.lyrics)) if (wordCount(l) >= MIN_WORDS) lines.push(l);
        }
        if (!lines.length) throw new Error(`corpus ${file} resolved 0 usable lines`);
        return descriptor(spec, `jsonl ${file}`, songs, lines, {
            heldout_valid: false,
            ...(() => {
                const r = corpusRights(rightsRows, { registry: rightsRegistry ? loadRightsRegistry(rightsRegistry) : loadRightsRegistry(), territory });
                return { publication: r.publication, rights: r };
            })(),
            duplicate_songs_dropped: dupes,
            usage_rights: [...rights].sort(),
            sources: [...sources].sort(),
        });
    }

    throw new Error(`Unknown corpus "${spec}" (expected ${CORPUS_IDS.join(', ')}, or jsonl:<path>)`);
}
