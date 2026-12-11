#!/usr/bin/env node
// Harvest stereotypical vehicle properties from public-domain prose: the "as ADJ as a NOUN" frame
// (Veale & Hao 2007, which harvested it from web snippets; here from a fixed, cached, US-public-domain
// book list, so the resource is reproducible and has no web dependency at run time).
//
//   node corpus/harvest-similes.js        -> data/referential/similes-pg.json (gitignored)
//
// Output: for each vehicle head noun, the adjectives it is a standard for, with counts, and the
// inverse. Books come from the PGLAF mirror, one request per 2 s, cached under data/corpora/raw/pg-books.
// No hand-written entries. Noise is kept and counted; consumers rank by count.
import fs from 'node:fs';
import path from 'node:path';
import { RAW, REPO, politeGet, sha256 } from './lib.js';
import { HAND_LEXICON, lemmatize } from '../lyrics/referential.js';

const MIRROR = 'https://gutenberg.pglaf.org';
// Large, widely held English prose and verse, all published before 1931 (US public domain).
export const BOOKS = [1342, 2701, 98, 1400, 76, 74, 345, 84, 1661, 2600, 135, 1260, 768, 120, 1184, 2554, 28054, 174, 36, 35,
    219, 158, 161, 730, 766, 580, 1023, 2852, 46, 215, 910, 1727, 6130, 2591, 11, 55, 105, 141, 1399, 244, 43, 1232, 2814, 3825, 5230,
    2542, 4300, 16, 1497, 2148, 25344, 2097, 3600, 205, 3296, 236, 829, 160, 2500, 4217, 23, 30254, 8800, 996, 1998, 147, 2680, 5740,
    600, 1251, 32, 103, 140, 1257, 45, 113, 271, 289, 41, 2160, 209, 2009, 375, 514, 1201, 2147, 1250, 6593, 19942, 2610, 1837, 86, 1952];
const bookUrl = (id) => { const s = String(id); const dir = s.length === 1 ? `0/${s}` : `${s.slice(0, -1).split('').join('/')}/${s}`; return (suf) => `${MIRROR}/${dir}/${s}${suf}`; };

async function fetchBook(id) {
    for (const suf of ['-0.txt', '.txt', '-8.txt']) {
        const r = await politeGet(bookUrl(id)(suf), path.join(RAW, 'pg-books', `${id}${suf}`));
        if (r.buf) return { id, text: r.buf.toString(suf === '-8.txt' ? 'latin1' : 'utf8'), sha256: sha256(r.buf), url: bookUrl(id)(suf) };
    }
    return null;
}
function body(text) {
    const lines = text.split(/\r?\n/);
    const s = lines.findIndex((l) => /^\*\*\* ?START OF/.test(l));
    const e = lines.findIndex((l) => /^\*\*\* ?END OF/.test(l));
    return lines.slice(s + 1, e > s ? e : undefined).join(' ');
}

// Three frames: "as ADJ as a N", "ADJ as a N" (white as snow), and "VERB like a N" (roared like a lion).
const AS_AS = /\bas ([a-z]+) as (?:a|an|the|any|some) ((?:[a-z]+ ){0,1}[a-z]+)\b/gi;
const ADJ_AS = /\b([a-z]+) as (?:a|an) ((?:[a-z]+ ){0,1}[a-z]+)\b/gi;
const VERB_LIKE = /\b([a-z]+(?:ed|s))\s+like (?:a|an) ((?:[a-z]+ ){0,1}[a-z]+)\b/gi;
const STOP_HEAD = new Set('one thing man woman people way time it that this he she they you i we any ever possible usual before well need life world rule matter result whole consequence child'.split(' '));
const NOT_PROP = new Set('much many long soon far well good little few often still such same so as more less very just only even rather quite twice half'.split(' '));

/** Adjectives: the hand lexicon plus every adjective in the Tsvetkov et al. adjective-noun lists. */
export function adjectiveSet(root = REPO) {
    const set = new Set();
    for (const f of ['an_mets.txt', 'an_nonmets.txt']) {
        const file = path.join(root, 'data/referential/tsvetkov2014', f);
        if (fs.existsSync(file)) for (const l of fs.readFileSync(file, 'utf8').split('\n')) { const a = l.trim().split(/\s+/)[0]; if (a) set.add(a.toLowerCase()); }
    }
    return set;
}

export function harvest(texts, { adjectives = adjectiveSet() } = {}) {
    const isAdj = (a) => !NOT_PROP.has(a) && (adjectives.has(a) || HAND_LEXICON.canBeAdj(a));
    const byVehicle = {};
    const counts = { as_as: 0, adj_as: 0, verb_like: 0 };
    const add = (head0, prop, kind) => {
        let head = head0;
        if (HAND_LEXICON.canBeAdj(head) && !HAND_LEXICON.canBeNoun(head)) return;
        head = lemmatize(head, 'NOUN') || head;
        if (STOP_HEAD.has(head) || head.length < 3) return;
        ((byVehicle[head] ??= {})[prop] = (byVehicle[head][prop] || 0) + 1);
        counts[kind]++;
    };
    // Bootstrap: the X of "as X as" is an adjective by construction (minus adverbs and a stop list).
    const frameAdj = new Set();
    for (const t of texts) for (const m of t.matchAll(AS_AS)) { const a = m[1].toLowerCase(); if (!NOT_PROP.has(a) && !/ly$/.test(a) && a.length >= 3) frameAdj.add(a); }
    const isProp = (a) => isAdj(a) || frameAdj.has(a);
    for (const t of texts) {
        const seen = new Set();
        for (const m of t.matchAll(AS_AS)) { const a = m[1].toLowerCase(); seen.add(m.index + 3); if (isProp(a)) add(m[2].toLowerCase().split(' ').at(-1), a, 'as_as'); }
        for (const m of t.matchAll(ADJ_AS)) {
            if (seen.has(m.index)) continue;
            const a = m[1].toLowerCase();
            if (isProp(a) && !/^(as|so|such|known|regarded|same)$/.test(a)) add(m[2].toLowerCase().split(' ').at(-1), a, 'adj_as');
        }
        for (const m of t.matchAll(VERB_LIKE)) {
            const v = lemmatize(m[1].toLowerCase(), 'VERB');
            if (v && HAND_LEXICON.canBeVerb(v) && !['look', 'seem', 'feel', 'sound', 'smell', 'taste', 'is', 'was', 'act'].includes(v)) add(m[2].toLowerCase().split(' ').at(-1), `~${v}`, 'verb_like');
        }
    }
    const byProperty = {};
    for (const [v, props] of Object.entries(byVehicle)) for (const [a, c] of Object.entries(props)) (byProperty[a] ??= {})[v] = c;
    return { instances: counts.as_as + counts.adj_as + counts.verb_like, by_frame: counts, vehicles: Object.keys(byVehicle).length, properties: Object.keys(byProperty).length, byVehicle, byProperty };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const got = [];
    for (const id of BOOKS) { const b = await fetchBook(id); if (b) got.push(b); else console.error(`book ${id}: not found, skipped`); }
    if (got.length < 30) throw new Error(`only ${got.length} books fetched`);
    const h = harvest(got.map((b) => body(b.text)));
    const out = { _about: 'as ADJ as a NOUN similes harvested from US public-domain Project Gutenberg books (corpus/harvest-similes.js)', books: got.map((b) => ({ id: b.id, url: b.url, sha256: b.sha256 })), ...h };
    const file = path.join(REPO, 'data/referential/similes-pg.json');
    fs.writeFileSync(file, JSON.stringify(out));
    console.log(JSON.stringify({ file, books: got.length, instances: h.instances, by_frame: h.by_frame, vehicles: h.vehicles, properties: h.properties, sha256: sha256(JSON.stringify(out)) }));
}
