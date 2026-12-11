// Nested, composition-controlled corpus subsets (pure functions; CLI in build-nested.js).
//
// Size unit = usable lines: lines that lyrics/corpus.js would keep (lyricLines + >= 4 words).
// Song lengths differ by source (a hymn ~16 lines, a rap song ~55), so a song count would let
// composition drift in line terms. Rows are whole songs; a size target is met by the shortest
// ranked prefix of each stratum whose line total reaches that stratum's quota.
//
// Nesting: each stratum is ranked once by sha256(seed + song_id); every subset takes a PREFIX
// of that ranking, and quotas grow with size, so S1 is a subset of S2 is a subset of S3 by
// construction. buildNested still checks it and throws if it fails.
//
// Duplicates: rows whose normalized lyrics hash collides with a higher-ranked row are dropped
// first, with the same normalization lyrics/corpus.js uses, so the loader never silently
// drops a row and the manifest counts equal what the loader reports.
import crypto from 'node:crypto';
import { lyricLines } from '../lyrics/corpus.js';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const words = (t) => t.split(/\s+/).filter(Boolean).length;

export const usableLines = (lyrics) => lyricLines(lyrics).filter((l) => words(l) >= 4).length;
export const lyricsKey = (lyrics) => sha(String(lyrics).toLowerCase().replace(/[^a-z0-9' \n]/g, '').replace(/\s+/g, ' ').trim());

export const stratumOf = (row, fields) => fields.map((f) => String(row[f] ?? 'unknown')).join('|');

/** Parse "auto" or "a=0.5,b=0.25,c|d=0.25" into a Map of normalized weights (or null for auto). */
export function parseMix(spec) {
    if (!spec || spec === 'auto') return null;
    const m = new Map();
    for (const part of spec.split(',')) {
        const [k, v] = part.split('=');
        const w = Number(v);
        if (!k || !(w > 0)) throw new Error(`bad --mix entry "${part}" (want key=positive-weight)`);
        m.set(k.trim(), w);
    }
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    for (const [k, w] of m) m.set(k, w / total);
    return m;
}

/**
 * Build nested subsets.
 * @param rows      jsonl rows (corpus.js format)
 * @param opts.sizes      ascending usable-line targets, e.g. [1250, 2500, 5000]
 * @param opts.strata     row fields that define a stratum, e.g. ['genre']
 * @param opts.mix        Map stratum -> weight, or null to use the pool's own proportions
 * @param opts.seed       ranking seed (string or number)
 * @param opts.requireLineBreaks  drop rows whose line_breaks is set and is not "source"
 * @returns { subsets: [{ label, size, rows, units, byStratum }], pool, dropped, mix }
 */
export function buildNested(rows, { sizes, strata = ['genre'], mix = null, seed = 2027, requireLineBreaks = true }) {
    if (!sizes?.length) throw new Error('buildNested: no sizes');
    for (let i = 1; i < sizes.length; i++) if (!(sizes[i] > sizes[i - 1])) throw new Error(`sizes must be strictly ascending (got ${sizes.join(',')})`);

    const dropped = { no_line_breaks: 0, duplicate_lyrics: 0, zero_usable_lines: 0, not_in_mix: 0 };
    const ranked = rows
        .map((r) => ({ r, rank: sha(`${seed}:${r.song_id}`) }))
        .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0));
    const ids = new Set();
    const seenLyrics = new Set();
    const byStratum = new Map();
    for (const { r } of ranked) {
        if (ids.has(r.song_id)) throw new Error(`duplicate song_id in input: ${r.song_id}`);
        ids.add(r.song_id);
        if (requireLineBreaks && r.line_breaks && r.line_breaks !== 'source') { dropped.no_line_breaks++; continue; }
        const key = lyricsKey(r.lyrics);
        if (seenLyrics.has(key)) { dropped.duplicate_lyrics++; continue; }
        seenLyrics.add(key);
        const units = usableLines(r.lyrics);
        if (!units) { dropped.zero_usable_lines++; continue; }
        const s = stratumOf(r, strata);
        if (mix && !mix.has(s)) { dropped.not_in_mix++; continue; }
        if (!byStratum.has(s)) byStratum.set(s, []);
        byStratum.get(s).push({ row: r, units });
    }
    if (!byStratum.size) throw new Error('buildNested: pool is empty after filtering');

    const poolUnits = new Map([...byStratum].map(([s, list]) => [s, list.reduce((n, x) => n + x.units, 0)]));
    const totalPool = [...poolUnits.values()].reduce((a, b) => a + b, 0);
    const weights = mix || new Map([...poolUnits].map(([s, u]) => [s, u / totalPool]));
    for (const s of weights.keys()) if (!byStratum.has(s)) throw new Error(`--mix names stratum "${s}" but the pool has none (pool strata: ${[...byStratum.keys()].join(', ')})`);

    // Feasibility: the largest size must fit in every stratum.
    const maxSize = sizes[sizes.length - 1];
    const short = [...weights].filter(([s, w]) => w * maxSize > poolUnits.get(s));
    if (short.length) {
        const cap = Math.floor(Math.min(...[...weights].map(([s, w]) => poolUnits.get(s) / w)));
        throw new Error(`size ${maxSize} is infeasible for this mix: ${short.map(([s, w]) => `${s} needs ${Math.ceil(w * maxSize)} lines, pool has ${poolUnits.get(s)}`).join('; ')}. Largest feasible size: ${cap}`);
    }

    const subsets = sizes.map((size, i) => {
        const chosen = [];
        const per = {};
        for (const [s, w] of weights) {
            const quota = w * size;
            let u = 0;
            let k = 0;
            const list = byStratum.get(s);
            while (u < quota && k < list.length) { u += list[k].units; k++; }
            per[s] = { songs: k, units: u, target_share: w };
            chosen.push(...list.slice(0, k));
        }
        const units = chosen.reduce((n, x) => n + x.units, 0);
        for (const s of Object.keys(per)) per[s].realized_share = per[s].units / units;
        return { label: `S${i + 1}`, size, rows: chosen.map((x) => x.row), units, byStratum: per };
    });

    assertNested(subsets);
    return {
        subsets,
        mix: Object.fromEntries(weights),
        pool: { strata: Object.fromEntries([...byStratum].map(([s, l]) => [s, { songs: l.length, units: poolUnits.get(s) }])), units: totalPool },
        dropped,
    };
}

/** Throws unless every subset's song_ids are contained in the next one. */
export function assertNested(subsets) {
    for (let i = 1; i < subsets.length; i++) {
        const big = new Set(subsets[i].rows.map((r) => r.song_id));
        const missing = subsets[i - 1].rows.filter((r) => !big.has(r.song_id));
        if (missing.length) throw new Error(`nesting violated: ${missing.length} rows of ${subsets[i - 1].label} are not in ${subsets[i].label} (e.g. ${missing[0].song_id})`);
    }
    return true;
}
