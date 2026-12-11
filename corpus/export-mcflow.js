#!/usr/bin/env node
// Export the locally staged MCFlow lyrics (text only) to corpus.js jsonl rows, so the rap arm
// of the composition experiment can be mixed with other sources at a fixed size.
//
//   node corpus/export-mcflow.js [--split train|all] [--out data/corpora/mcflow-train.jsonl]
//
// Lyrics only: one line per MCFlow lyric line, a blank line between verses. No MCFlow
// annotation (stress, rhyme, IPA, breaks) is exported or reconstructed.
//
// Rights: MCFlow transcribes commercially released, copyrighted rap lyrics. It is used here
// exactly as the existing mcflow-train / mcflow-all corpora are: local research use only. The
// exported file stays under data/ (gitignored) and must not be redistributed.
import path from 'node:path';
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { loadMCFlowCorpus } from '../lyrics/mcflow.js';
import { splitArtists } from '../lyrics/fit_phonemes.js';
import { CORPORA, REPO, writeJsonl } from './lib.js';

const { values: args } = parseArgs({
    options: {
        split: { type: 'string', default: 'train' },
        mcflow: { type: 'string', default: path.join(REPO, 'data', 'mcflow', 'Humdrum') },
        out: { type: 'string' },
    },
});
if (!['train', 'all'].includes(args.split)) throw new Error(`--split must be train or all (got ${args.split})`);
if (!fs.existsSync(args.mcflow)) throw new Error(`MCFlow Humdrum directory not found: ${args.mcflow}`);

const { songs, manifest } = loadMCFlowCorpus(args.mcflow);
// Same artist-disjoint split as lyrics/corpus.js and bench/run.js.
const { trainSongs } = splitArtists(songs, { folds: 5, testFold: 0 });
const use = args.split === 'train' ? trainSongs : songs;

const rows = use.map((s) => {
    const parts = [];
    let prevVerse = null;
    for (const l of s.lines) {
        if (prevVerse !== null && l.verse !== prevVerse) parts.push('');
        parts.push(l.text);
        prevVerse = l.verse;
    }
    const year = Number(String(s.releaseDate || '').match(/\d{4}/)?.[0]) || undefined;
    return {
        song_id: `mcflow-${s.id}`,
        lyrics: parts.join('\n'),
        source: 'mcflow',
        usage_rights: 'research-only: copyrighted commercial rap lyrics transcribed by MCFlow (Condit-Schultz 2016); local use, do not redistribute',
        artist: s.artist,
        title: s.title,
        language: 'en',
        genre: 'rap',
        subgenre: 'billboard-rap-1979-2014',
        year,
        year_kind: year ? 'release' : undefined,
        region: 'US',
        url: 'https://github.com/Computational-Cognitive-Musicology-Lab/CoCoPops',
        split: args.split === 'train' ? 'mcflow-train (artist-disjoint from the 9 held-out artists)' : 'mcflow-all',
        line_breaks: 'source',
        mcflow_sha256: manifest.sha256,
    };
});

const out = args.out || path.join(CORPORA, `mcflow-${args.split}.jsonl`);
console.log(JSON.stringify(writeJsonl(out, rows)));
