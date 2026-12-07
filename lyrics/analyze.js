// The lyrical analysis engine: turns lyrics into a structured, machine-readable
// multi-scale representation across six layers, with zero LLM dependency:
//
//   1 phonetics     pronunciation (CMUdict + slang + morphology + G2P), phonemes, syllables, stress
//   2 rhyme         Hirjee & Brown empirical log-odds rhyme scoring, end-rhyme scheme,
//                   rhyme families, internal & mosaic multisyllabic rhymes, Malmi Raplyzer density
//   3 prosody       sub-line prosodic phrases (caesurae), stressed beats, metrical parallelism
//   4 devices       symbolic devices: simile, alliteration, assonance, anaphora, repetition, epistrophe
//   5 graph         explicit 6-scale node & typed-edge graph (`result.graph`, see `graph.js`)
//   6 composition   sections, hooks, chorus repetition, title placement, duplicate verses
import { wordInfo, stressPattern } from './phonetics.js';
import { wordRhyme, unitScore, rhymeTail, THRESHOLDS } from './rhyme.js';
import { findCliches } from './cliches.js';
import { profileFor, detectGenre, scoreAnalysis } from './profiles.js';
import { buildLyricalGraph } from './graph.js';

export const ANALYZER_VERSION = '0.2.0';

const SECTION_RE = /^\s*[\[(]\s*([^\])]{1,40}?)\s*[\])]\s*:?\s*$|^\s*(intro|verse|pre-?chorus|chorus|post-?chorus|hook|refrain|bridge|outro|interlude|breakdown|drop)(\s*\d+)?\s*:?\s*$/i;
const TOKEN_RE = /[A-Za-z0-9]+(?:['’][A-Za-z]+)*['’]?/g;
const ADLIB_RE = /\(([^)]*)\)/g;

export function sectionKind(name) {
    const n = name.toLowerCase();
    if (/pre-?chorus|pre/.test(n)) return 'pre-chorus';
    if (/post-?chorus/.test(n)) return 'post-chorus';
    if (/chorus|hook|refrain/.test(n)) return 'chorus';
    for (const k of ['verse', 'bridge', 'intro', 'outro', 'interlude', 'breakdown', 'drop']) if (n.includes(k)) return k;
    return 'other';
}

/** Split lyrics into sections of non-empty lines. Unlabeled leading lines become "Verse". */
export function parseSections(text) {
    const sections = [];
    let current = null;
    for (const raw of String(text).replace(/\r/g, '').split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        const m = line.match(SECTION_RE);
        if (m) {
            const name = (m[1] || `${m[2]}${m[3] || ''}`).trim();
            current = { name: name.replace(/^\w/, (c) => c.toUpperCase()), kind: sectionKind(name), lines: [] };
            sections.push(current);
            continue;
        }
        if (!current) {
            current = { name: 'Verse', kind: 'verse', lines: [] };
            sections.push(current);
        }
        current.lines.push(line);
    }
    return sections.filter((s) => s.lines.length);
}

// ---------- Numbers ("24/7", "1999") become words so they can be counted and rhymed ----------

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = ' ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function numberWords(n) {
    if (n < 20) return ONES[n];
    if (n < 100) return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
    if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numberWords(n % 100)}` : ''}`;
    if (n >= 1100 && n < 2000 && n % 100 !== 0) return `${numberWords(Math.floor(n / 100))} ${n % 100 < 10 ? `oh ${ONES[n % 100]}` : numberWords(n % 100)}`;
    if (n < 10000) return `${numberWords(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${numberWords(n % 1000)}` : ''}`;
    return null;
}

export function tokenize(line) {
    const adlibSpans = [];
    for (const m of line.matchAll(ADLIB_RE)) adlibSpans.push([m.index, m.index + m[0].length]);
    const tokens = [];
    for (const m of line.matchAll(TOKEN_RE)) {
        const start = m.index;
        const end = start + m[0].length;
        const adlib = adlibSpans.some(([a, b]) => start >= a && end <= b);
        const text = m[0];
        if (/^\d+$/.test(text)) {
            const words = numberWords(Number(text));
            const infos = words ? words.split(' ').map(wordInfo).filter(Boolean) : [];
            const merged = infos.length ? {
                word: words, phones: infos.flatMap((i) => i.phones), variants: [infos.flatMap((i) => i.phones)], source: 'number',
                syllables: infos.flatMap((i) => i.syllables), isFunction: false, rank: 1,
            } : null;
            if (merged) {
                const last = infos.at(-1);
                merged.lastStressed = merged.syllables.length - last.syllables.length + last.lastStressed;
            }
            tokens.push({ text, start, end, adlib, info: merged });
            continue;
        }
        tokens.push({ text, start, end, adlib, info: wordInfo(text) });
    }
    return tokens;
}

const normLine = (s) => s.toLowerCase().replace(ADLIB_RE, '').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const label = (i) => (i < 26 ? String.fromCharCode(65 + i) : `A${i - 25}`);
const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

// Exact Malmi et al. (2016) / Raplyzer vowel folding for English (`raplysaattori/phonetics.py:39-44`):
// merges close back-round vowels and lax/tense pairs so vowel chains reflect Raplyzer's lookback=15 definition,
// while critically zeroing out single-vowel chance matches (`l === 1 -> 0`, `raplysaattori/lyrics.py:203-205`).
const RAPLYZER_VOWEL_GROUP = {
    AO: 'O', OW: 'O', AA: 'A', AE: 'AE', AH: 'AH', ER: 'ER',
    IY: 'I', IH: 'I', EY: 'E', EH: 'E', UW: 'U', UH: 'U',
    AY: 'AY', AW: 'AW', OY: 'OY',
};

/**
 * Exact reproduction of Malmi et al. (2016) DeepBeat / Raplyzer `avg_rhyme_length`:
 *   1. Deduplicates identical lines (`raplysaattori/lyrics.py:65-75`) so repeated choruses do not inflate density.
 *   2. Scans lookback=15 preceding words.
 *   3. Stops extending a vowel chain if the two words at the current vowel step are identical (`lyrics.py:183-198`).
 *   4. Zeroes out length-1 matches (`if (l === 1) l = 0`, `lyrics.py:203-205`).
 */
export function computeRaplyzerDensity(lines, { lookback = 15 } = {}) {
    const seenLines = new Set();
    const uniqueLines = [];
    for (const l of lines) {
        const key = normLine(l.text);
        if (!key || seenLines.has(key)) continue;
        seenLines.add(key);
        uniqueLines.push(l);
    }
    const words = uniqueLines.flatMap((l) => l.tokens.filter((t) => t.info && !t.adlib).map((t) => t.info));
    if (words.length < 2) return 0;

    const vowels = [];
    const vowelWordIdx = [];
    const ends = [];
    words.forEach((w, wi) => {
        for (const s of w.syllables) {
            vowels.push(RAPLYZER_VOWEL_GROUP[s.vowel] || s.vowel);
            vowelWordIdx.push(wi);
        }
        ends.push(vowels.length - 1);
    });

    const rls = [];
    for (let wi = 1; wi < words.length; wi++) {
        let best = 0;
        const e = ends[wi];
        for (let wj = Math.max(0, wi - lookback); wj < wi; wj++) {
            if (words[wj].word === words[wi].word) continue;
            const f = ends[wj];
            let l = 0;
            while (f - l >= 0 && f < e - l && vowels[e - l] === vowels[f - l]) {
                // Ensure identical intermediate words do not extend the chain
                if (words[vowelWordIdx[e - l]].word === words[vowelWordIdx[f - l]].word) break;
                l++;
            }
            if (l === 1) l = 0;
            if (l > best) best = l;
        }
        rls.push(best);
    }
    return round(mean(rls), 3);
}

/**
 * Analyze lyrics across all six computational linguistics layers.
 * @param {string} text   lyrics, optionally with [Section] markers
 * @param {object} [opts]
 * @param {string} [opts.genre]          profile key or free text
 * @param {string} [opts.title]
 * @param {string[]} [opts.structure]    requested section sequence (e.g. ['Verse 1', 'Chorus', 'Bridge'])
 * @param {object} [opts.targets]        requested form: { scheme, syllables, exactSyllables }
 * @param {'learned'|'heuristic'} [opts.rhymeModel]
 */
export function analyze(text, opts = {}) {
    const rhymeModel = opts.rhymeModel || 'learned';
    const genre = opts.genre && !/\s/.test(opts.genre) && profileFor(opts.genre).label !== 'General' ? opts.genre : detectGenre(opts.genre || '');
    const profile = profileFor(genre);
    const sections = parseSections(text);

    // ---- Layers 1 & 3: tokens, syllables, stress ----
    const lines = [];
    for (const [si, sec] of sections.entries()) {
        for (const raw of sec.lines) {
            const tokens = tokenize(raw);
            const sung = tokens.filter((t) => !t.adlib && t.info);
            const stress = sung.map((t) => stressPattern(t.info)).join(' ');
            const end = [...tokens].reverse().find((t) => !t.adlib && t.info);
            lines.push({
                index: lines.length, section: si, text: raw, tokens,
                syllables: sung.reduce((n, t) => n + t.info.syllables.length, 0),
                stress,
                beats: (stress.match(/\//g) || []).length,
                end,
                devices: new Set(),
                cliches: findCliches(raw),
                families: new Set(),
            });
        }
    }

    // ---- Layer 2a: end-rhyme scheme per section (full-section lookback, up to 8 lines) ----
    const rhymeCache = new Map();
    const rhymeOf = (a, b) => {
        const k = a.word < b.word ? `${a.word}|${b.word}` : `${b.word}|${a.word}`;
        if (!rhymeCache.has(k)) rhymeCache.set(k, wordRhyme(a, b, { model: rhymeModel }));
        return rhymeCache.get(k);
    };
    for (const [si, sec] of sections.entries()) {
        const ls = lines.filter((l) => l.section === si);
        const letters = [];
        ls.forEach((l, i) => {
            l.rhymed = false;
            l.end_rhyme_partner = null;
            let bestJ = -1;
            let best = { score: 0 };
            for (let j = i - 1; j >= 0 && j >= i - 8; j--) {
                const o = ls[j];
                if (!l.end || !o.end) continue;
                const r = l.end.info.word === o.end.info.word ? { score: 1, kind: 'repetition' } : rhymeOf(l.end.info, o.end.info);
                if (r.score >= THRESHOLDS.rhyme && r.score > best.score) { best = r; bestJ = j; }
            }
            if (bestJ >= 0) {
                letters[i] = letters[bestJ];
                l.end_rhyme_kind = best.kind;
                l.end_rhyme_partner = ls[bestJ].index;
                l.rhymed = true;
                if (!ls[bestJ].rhymed) { ls[bestJ].rhymed = true; ls[bestJ].end_rhyme_kind = best.kind; }
                if (best.kind === 'repetition') l.devices.add('epistrophe');
            } else {
                letters[i] = Symbol('new');
            }
        });
        const map = new Map();
        ls.forEach((l, i) => {
            if (!map.has(letters[i])) map.set(letters[i], label(map.size));
            l.end_rhyme = map.get(letters[i]);
        });
        sec.scheme = ls.map((l) => l.end_rhyme).join('');
    }

    // ---- Layer 2b: rhyme families across the song (window = 8 lines for long-range chains) ----
    const candidates = [];
    for (const l of lines) {
        l.tokens.forEach((t, ti) => {
            if (!t.info || t.adlib) return;
            const isEnd = t === l.end;
            if (t.info.isFunction && !isEnd) return;
            if (t.info.syllables.length === 0) return;
            candidates.push({ line: l.index, ti, t, isEnd });
        });
    }
    const families = [];
    for (const c of candidates) {
        let best = null;
        for (const f of families) {
            if (c.line - f.lastLine > 8) continue;
            let score = 0;
            for (const m of f.members.slice(-6)) {
                if (m.t.info.word === c.t.info.word) { score = Math.max(score, f.distinct.size > 1 ? 0.99 : 0); continue; }
                score = Math.max(score, rhymeOf(m.t.info, c.t.info).score);
            }
            const need = c.isEnd ? THRESHOLDS.rhyme : THRESHOLDS.near;
            if (score >= need && (!best || score > best.score)) best = { f, score };
        }
        if (best) {
            best.f.members.push(c);
            best.f.distinct.add(c.t.info.word);
            best.f.lastLine = c.line;
        } else {
            families.push({ members: [c], distinct: new Set([c.t.info.word]), lastLine: c.line });
        }
    }
    const kept = families.filter((f) => f.distinct.size >= 2);
    const rhyme_families = {};
    kept.forEach((f, i) => {
        const key = label(i);
        const first = f.members[0].t.info;
        rhyme_families[key] = {
            words: [...f.distinct],
            sound: rhymeTail(first).map((u) => [u.vowel, ...u.tail].join(' ')).join(' · '),
            occurrences: f.members.map((m) => ({ line: m.line, token: m.ti, word: m.t.text, id: `w:${m.line}:${m.ti}` })),
        };
        for (const m of f.members) {
            m.t.family = key;
            lines[m.line].families.add(key);
        }
    });

    // ---- Layer 5: Build the 6-Scale Multi-Scale Lyrical Graph ----
    const graph = buildLyricalGraph(sections, lines, { model: rhymeModel });

    // ---- Layer 2c: internal rhymes ----
    let internalPairs = 0;
    for (const f of kept) {
        const occ = f.members;
        for (let i = 1; i < occ.length; i++) {
            const a = occ[i - 1];
            const b = occ[i];
            if (a.t.info.word === b.t.info.word) continue;
            if (b.line - a.line > 1) continue;
            if (a.isEnd && b.isEnd) continue;
            internalPairs++;
            lines[b.line].devices.add('internal_rhyme');
            if (a.line === b.line) lines[a.line].devices.add('internal_rhyme');
        }
    }

    // ---- Layer 2d: multisyllabic & mosaic cross-word rhymes (sourced directly from graph compound edges) ----
    const compoundEdges = graph.edges.filter((e) => e.type === 'compound_rhyme');
    const multisyllabic = compoundEdges.map((e) => {
        const lineA = Number(e.fromLine.slice(2));
        const lineB = Number(e.toLine.slice(2));
        lines[lineB].devices.add('multisyllabic_rhyme');
        return {
            length: e.length,
            score: e.score,
            cross_word: e.crossWord,
            a: { line: lineA, text: e.fromText, syllables: e.fromSpan },
            b: { line: lineB, text: e.toText, syllables: e.toSpan },
        };
    });

    // ---- Layer 2e: Exact Malmi et al. (2016) Raplyzer rhyme density + graded graph rhyme density ----
    const rhyme_density = computeRaplyzerDensity(lines);
    const totalContentSyls = Math.max(1, graph.nodes.syllables.filter((s) => s.isContent).length);
    const rhymedSylIds = new Set();
    for (const e of graph.edges) {
        if (e.type === 'phonetic_rhyme') { rhymedSylIds.add(e.from); rhymedSylIds.add(e.to); }
        else if (e.type === 'compound_rhyme') { e.fromSpan.forEach((id) => rhymedSylIds.add(id)); e.toSpan.forEach((id) => rhymedSylIds.add(id)); }
    }
    const graded_rhyme_density = round(rhymedSylIds.size / totalContentSyls, 3);

    // ---- Layer 4: symbolic devices ----
    lines.forEach((l, i) => {
        const t = l.text.toLowerCase();
        if (/\blike (a|an|the|my|your|his|her|our|their|some)\b|\bas \w+ as\b/.test(t)) l.devices.add('simile');
        const content = l.tokens.filter((x) => x.info && !x.info.isFunction && !x.adlib);
        const onsets = content.map((x) => x.info.syllables[0]?.onset[0]).filter(Boolean);
        const counts = {};
        for (const o of onsets) counts[o] = (counts[o] || 0) + 1;
        if (Object.values(counts).some((n) => n >= 3) || content.some((x, k) => k > 0 && x.info.syllables[0]?.onset[0] && x.info.syllables[0].onset[0] === content[k - 1].info.syllables[0]?.onset[0])) {
            l.devices.add('alliteration');
        }
        const seen = new Set();
        for (const x of content) {
            if (seen.has(x.info.word)) { l.devices.add('repetition'); break; }
            seen.add(x.info.word);
        }
        const prev = lines[i - 1];
        const first = (ln) => ln.tokens.find((x) => x.info)?.info.word;
        if (prev && prev.section === l.section && first(prev) && first(prev) === first(l) && !['i', 'and', 'the', 'a'].includes(first(l))) {
            l.devices.add('anaphora');
            prev.devices.add('anaphora');
        }
    });
    for (const e of graph.edges) {
        if (e.type === 'assonance') {
            const sb = graph.nodes.syllables[Number(e.to.slice(2))];
            lines[sb.lineIndex].devices.add('assonance');
        }
    }

    // ---- Layer 6: composition ----
    const counts = new Map();
    for (const l of lines) {
        const k = normLine(l.text);
        if (k.split(' ').length >= 3) counts.set(k, (counts.get(k) || 0) + 1);
    }
    const hooks = [...counts.entries()].filter(([, n]) => n >= 2).map(([textKey, n]) => ({ text: lines.find((l) => normLine(l.text) === textKey).text, count: n }))
        .sort((a, b) => b.count - a.count);
    const chorusSections = sections.filter((s) => s.kind === 'chorus');
    const verseTexts = sections.filter((s) => s.kind === 'verse').map((s) => s.lines.map(normLine).join('\n'));
    const titleNorm = opts.title ? normLine(opts.title) : '';
    const chorusLineSet = new Set(chorusSections.flatMap((s) => s.lines.map(normLine)));
    const nonChorus = lines.filter((l) => !['chorus', 'post-chorus', 'pre-chorus', 'outro', 'intro'].includes(sections[l.section].kind));
    const filler = nonChorus.filter((l) => (counts.get(normLine(l.text)) || 0) >= 2 && !chorusLineSet.has(normLine(l.text)));
    const composition = {
        title: opts.title || null,
        sections: sections.map((s, i) => {
            const ls = lines.filter((l) => l.section === i);
            return { name: s.name, kind: s.kind, lines: ls.length, rhyme_scheme: s.scheme, syllables_mean: round(mean(ls.map((l) => l.syllables)), 1) };
        }),
        has_chorus: chorusSections.length > 0,
        chorus_count: chorusSections.length,
        hooks,
        title_in_chorus: titleNorm ? chorusSections.some((s) => s.lines.some((l) => normLine(l).includes(titleNorm))) : null,
        duplicate_verses: new Set(verseTexts).size < verseTexts.length,
    };

    // ---- Prosody summary ----
    const sylls = lines.map((l) => l.syllables);
    const inBand = lines.filter((l) => l.syllables >= profile.syllables[0] && l.syllables <= profile.syllables[1]).length;
    const pairs = lines.filter((l) => l.end_rhyme_partner !== null).map((l) => [l.syllables, lines[l.end_rhyme_partner].syllables]);
    const balance = pairs.length ? mean(pairs.map(([a, b]) => 1 - Math.abs(a - b) / Math.max(a, b, 1))) : 0.5;

    // ---- Requested patterns (corrected for identical-word rhymes, long-range schemes, missing sections & exact syllables) ----
    const pattern = patternAccuracy(sections, lines, opts.targets, rhymeOf, opts.structure);

    // Map graph word & phrase details onto per-line output so full phonological state is preserved
    const graphWordsByLine = new Map();
    for (const gw of graph.nodes.words) {
        if (!graphWordsByLine.has(gw.lineIndex)) graphWordsByLine.set(gw.lineIndex, []);
        graphWordsByLine.get(gw.lineIndex).push(gw);
    }
    const graphPhrasesByLine = new Map();
    for (const gp of graph.nodes.phrases) {
        if (!graphPhrasesByLine.has(gp.lineIndex)) graphPhrasesByLine.set(gp.lineIndex, []);
        graphPhrasesByLine.get(gp.lineIndex).push(gp);
    }

    const sectionsOut = sections.map((s, si) => ({
        name: s.name,
        kind: s.kind,
        rhyme_scheme: s.scheme,
        lines: lines.filter((l) => l.section === si).map((l) => {
            const gWords = graphWordsByLine.get(l.index) || [];
            const gPhrases = graphPhrasesByLine.get(l.index) || [];
            return {
                id: `l:${l.index}`,
                index: l.index,
                text: l.text,
                syllables: l.syllables,
                stress: l.stress,
                beats: l.beats,
                end_word: l.end?.text || null,
                end_rhyme: l.end_rhyme,
                rhymed: l.rhymed,
                rhyme_families: [...l.families],
                devices: [...l.devices],
                cliches: l.cliches,
                phrases: gPhrases.map((p) => ({
                    id: p.id,
                    text: p.text,
                    syllables: p.syllables,
                    beats: p.beats,
                    stress_contour: p.stressContour,
                    anchor_syllable: p.anchorSyllableId,
                    end_syllable: p.endSyllableId,
                })),
                tokens: l.tokens.map((t, ti) => {
                    const gw = gWords[ti];
                    return {
                        id: gw?.id || `w:${l.index}:${ti}`,
                        text: t.text,
                        norm: t.info?.word || t.text.toLowerCase(),
                        start: t.start,
                        end: t.end,
                        syllables: t.info ? t.info.syllables.length : 0,
                        phones: t.info ? t.info.phones : [],
                        syllable_ids: gw?.syllableIds || [],
                        stress: t.info ? stressPattern(t.info) : '',
                        ...(t.info?.isFunction && { is_function: true }),
                        ...(t.family && { family: t.family }),
                        ...(t.adlib && { adlib: true }),
                        ...(t.info && t.info.source !== 'cmu' && { source: t.info.source }),
                    };
                }),
            };
        }),
    }));

    const allTokens = lines.flatMap((l) => l.tokens.filter((t) => t.info && !t.adlib));
    const guessed = [...new Set(allTokens.filter((t) => t.info.source === 'g2p').map((t) => t.info.word))];
    const rhymedLines = lines.filter((l) => sections[l.section].lines.length > 1);
    const endRhymeRate = rhymedLines.length
        ? mean(rhymedLines.map((l) => (l.rhymed ? (l.end_rhyme_kind === 'repetition' ? 0.5 : 1) : 0)))
        : 0;

    const result = {
        version: ANALYZER_VERSION,
        rhyme_model: rhymeModel,
        genre,
        summary: {
            lines: lines.length,
            phrases: graph.metrics.phrase_count,
            phrases_per_line: graph.metrics.phrases_per_line,
            words: allTokens.length,
            syllables: sylls.reduce((a, b) => a + b, 0),
            phonemes: graph.metrics.phoneme_count,
            sections: sections.length,
            syllables_per_line: round(mean(sylls), 1),
            syllables_sd: round(Math.sqrt(mean(sylls.map((x) => (x - mean(sylls)) ** 2))), 2),
            lines_in_syllable_band: round(lines.length ? inBand / lines.length : 0),
            syllable_balance: round(balance),
            beats_per_line: round(mean(lines.map((l) => l.beats)), 1),
            end_rhyme_rate: round(endRhymeRate),
            perfect_end_rhymes: lines.filter((l) => l.end_rhyme_kind === 'perfect').length,
            slant_end_rhymes: lines.filter((l) => ['near', 'slant'].includes(l.end_rhyme_kind)).length,
            rhyme_density,
            graded_rhyme_density,
            rhyme_families: kept.length,
            internal_rhymes: internalPairs,
            internal_rhymes_per_line: round(lines.length ? internalPairs / lines.length : 0),
            caesura_rhymes: graph.metrics.caesura_rhyme_edges,
            multisyllabic_rhymes: multisyllabic.length,
            mosaic_crossword_rhymes: graph.metrics.mosaic_crossword_rhymes,
            multisyllabic_per_line: round(lines.length ? multisyllabic.length / lines.length : 0),
            longest_multisyllabic: multisyllabic[0]?.length || 0,
            metrical_parallel_phrases: graph.metrics.metrical_parallel_edges,
            cliche_count: lines.reduce((n, l) => n + l.cliches.length, 0),
            filler_repeat_rate: round(nonChorus.length ? filler.length / nonChorus.length : 0),
            devices: countDevices(lines),
            guessed_pronunciations: guessed,
            pattern_accuracy: pattern ? pattern.total : null,
        },
        sections: sectionsOut,
        rhyme_families,
        multisyllabic: multisyllabic.slice(0, 40),
        composition,
        pattern,
        graph,
    };
    result.score = scoreAnalysis(result, profile);
    return result;
}

function countDevices(lines) {
    const out = {};
    for (const l of lines) for (const d of l.devices) out[d] = (out[d] || 0) + 1;
    return out;
}

/** Expand a target scheme like "AABB" or "ABACABA" over n lines (repeating blocks of scheme.length). X = unconstrained. */
export function expandScheme(scheme, n) {
    const s = scheme.toUpperCase().replace(/[^A-Z]/g, '');
    if (!s.length) return new Array(n).fill(null);
    return Array.from({ length: n }, (_, i) => {
        const block = Math.floor(i / s.length);
        const ch = s[i % s.length];
        return ch === 'X' ? null : `${block}:${ch}`;
    });
}

export function targetFor(targets, kind, key) {
    const v = targets?.[key];
    if (v == null) return null;
    if (typeof v === 'object' && !Array.isArray(v)) return v[kind] ?? v.default ?? null;
    return v;
}

/**
 * Evaluate adherence to requested form constraints:
 *  - Identical repeated end-words (`home`/`home`) do NOT count as satisfying a rhyme scheme.
 *  - Long-range rhyme relationships within a scheme block (e.g. `ABACABA`, `ABBA`, `ABCABC`)
 *    are evaluated across all pairs in the block rather than truncated at 4 lines.
 *  - Requested sections omitted from the output (from `requestedStructure` or per-kind `targets`)
 *    are recorded in `missing_sections` and penalized directly with 0 accuracy.
 *  - Numeric syllable targets distinguish exact accuracy (`=== N`) from tight `±1` tolerance
 *    (and honor `targets.exactSyllables = true` when exact counts are mandated).
 */
export function patternAccuracy(sections, lines, targets, rhymeOf, requestedStructure = null) {
    const hasTargets = Boolean(targets && (targets.scheme || targets.syllables != null));
    const hasStruct = Array.isArray(requestedStructure) && requestedStructure.length > 0;
    if (!hasTargets && !hasStruct) return null;

    const perSection = [];
    const schemeScores = [];
    let syllableHits = 0;
    let syllableExactHits = 0;
    let syllableTotal = 0;
    const exactMode = Boolean(targets?.exactSyllables);

    sections.forEach((s, si) => {
        const ls = lines.filter((l) => l.section === si);
        const out = { name: s.name, kind: s.kind };
        const scheme = targetFor(targets, s.kind, 'scheme');
        if (scheme) {
            if (ls.length <= 1) {
                const needMulti = scheme.replace(/X/gi, '').length > 1;
                const acc = needMulti ? 0 : 1;
                out.scheme = { target: scheme, actual: s.scheme, accuracy: acc };
                schemeScores.push(acc);
            } else {
                const cleanLen = Math.max(1, scheme.toUpperCase().replace(/[^A-Z]/g, '').length);
                const want = expandScheme(scheme, ls.length);
                let tp = 0;
                let fn = 0;
                let fp = 0;
                for (let i = 0; i < ls.length; i++) {
                    for (let j = i + 1; j < ls.length; j++) {
                        if (want[i] === null || want[j] === null) continue;
                        // Compare pairs within the same scheme repetition block (full block width, supporting long-range schemes)
                        if (Math.floor(i / cleanLen) !== Math.floor(j / cleanLen)) continue;
                        const a = ls[i].end?.info;
                        const b = ls[j].end?.info;
                        // Identical words are lexical repetition, NOT phonetic rhyme
                        const rhymes = Boolean(a && b && a.word !== b.word && rhymeOf(a, b).score >= THRESHOLDS.rhyme);
                        const same = want[i] === want[j];
                        if (same && rhymes) tp++;
                        else if (same) fn++;
                        else if (rhymes) fp++;
                    }
                }
                const acc = tp + fn + fp ? tp / (tp + fn + 0.5 * fp) : 1;
                out.scheme = { target: scheme, actual: s.scheme, accuracy: round(acc) };
                schemeScores.push(acc);
            }
        }
        const syl = targetFor(targets, s.kind, 'syllables');
        if (syl != null && ls.length > 0) {
            const isRange = Array.isArray(syl);
            const [lo, hi] = isRange ? syl : (exactMode ? [syl, syl] : [syl - 1, syl + 1]);
            const hits = ls.filter((l) => l.syllables >= lo && l.syllables <= hi).length;
            const exactHits = isRange
                ? hits
                : ls.filter((l) => l.syllables === syl).length;
            syllableHits += hits;
            syllableExactHits += exactHits;
            syllableTotal += ls.length;
            out.syllables = {
                target: syl,
                tolerance: isRange ? 'range' : (exactMode ? 0 : 1),
                accuracy: round(hits / ls.length),
                exact_accuracy: round(exactHits / ls.length),
            };
        }
        perSection.push(out);
    });

    // Penalize omitted requested sections directly instead of silently dropping them from the denominator
    const presentKinds = sections.map((s) => s.kind);
    const presentKindCounts = {};
    for (const k of presentKinds) presentKindCounts[k] = (presentKindCounts[k] || 0) + 1;

    const missingSections = [];
    if (hasStruct) {
        const expectedKindCounts = {};
        for (const name of requestedStructure) {
            const k = sectionKind(name);
            expectedKindCounts[k] = (expectedKindCounts[k] || 0) + 1;
        }
        for (const [k, wantCount] of Object.entries(expectedKindCounts)) {
            const haveCount = presentKindCounts[k] || 0;
            for (let m = haveCount; m < wantCount; m++) missingSections.push(k);
        }
    }
    if (targets) {
        for (const field of ['scheme', 'syllables']) {
            const spec = targets[field];
            if (spec && typeof spec === 'object' && !Array.isArray(spec)) {
                for (const k of Object.keys(spec)) {
                    if (k !== 'default' && !presentKindCounts[k] && !missingSections.includes(k)) {
                        missingSections.push(k);
                    }
                }
            }
        }
    }

    for (const missingKind of missingSections) {
        if (targets?.scheme && targetFor(targets, missingKind, 'scheme')) schemeScores.push(0);
        if (targets?.syllables != null && targetFor(targets, missingKind, 'syllables') != null) {
            // Penalize 4 missing lines per omitted targeted section
            syllableTotal += 4;
        }
    }

    const parts = [];
    if (schemeScores.length) parts.push(mean(schemeScores));
    if (syllableTotal) parts.push(syllableHits / syllableTotal);
    if (hasStruct) {
        const structAcc = Math.max(0, 1 - missingSections.length / requestedStructure.length);
        parts.push(structAcc);
    }

    return {
        total: round(parts.length ? mean(parts) : 1),
        scheme: schemeScores.length ? round(mean(schemeScores)) : null,
        syllables: syllableTotal ? round(syllableHits / syllableTotal) : null,
        syllables_exact: syllableTotal ? round(syllableExactHits / syllableTotal) : null,
        missing_sections: missingSections,
        sections: perSection,
    };
}

/**
 * Replace lyric lines by analyzer index ({ 3: 'new text' }), leaving section
 * markers, blank lines and every other line untouched.
 */
export function replaceLyricLines(text, replacements) {
    let index = 0;
    return String(text).replace(/\r/g, '').split('\n').map((raw) => {
        const line = raw.trim();
        if (!line || SECTION_RE.test(line)) return raw;
        const i = index++;
        return Object.hasOwn(replacements, i) ? replacements[i] : raw;
    }).join('\n');
}
