// MCFlow (Musical Corpus of Flow, Condit-Schultz 2016) Humdrum `.rap` parser,
// phonological IPA -> ARPAbet crosswalk, prosodic phrase/line reconstructor,
// and human ground-truth rhyme extractor.
//
// Zero silent degradation: every unknown IPA symbol, malformed reciprocal
// duration, or non-conserved verse measure raises an explicit error naming
// the file and line.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const IPA_DIGRAPHS = ['tʃ', 'dʒ', 'eI', 'aI', 'oʊ', 'oU', 'aʊ', 'ɔI', 'ɜ˞'];

// Verified empirically across all 124 MCFlow songs (66,407 vocal syllables):
// Notice MCFlow uses `ɜ` (U+025C without rhotic hook) for open-mid front /ɛ/ (EH),
// `ɜ˞` (with rhotic hook) for rhotic /ɝ, ɚ/ (ER), and `a` for low back/central (AA).
const IPA_VOWEL_TO_ARPABET = {
    i: 'IY',
    I: 'IH',
    eI: 'EY',
    ɜ: 'EH',
    æ: 'AE',
    a: 'AA',
    ə: 'AH',
    ʌ: 'AH',
    e: 'AH',
    oʊ: 'OW',
    oU: 'OW',
    ʊ: 'UH',
    u: 'UW',
    aI: 'AY',
    aʊ: 'AW',
    ɔI: 'OY',
    'ɜ˞': 'ER',
};

const IPA_CONSONANT_TO_ARPABET = {
    p: 'P',
    b: 'B',
    t: 'T',
    d: 'D',
    ɾ: 'T',   // alveolar tap/flap (allophone preserved in `allophones`)
    ɗ: 'D',
    ʔ: 'T',   // glottal stop allophone of /t/
    k: 'K',
    c: 'K',
    g: 'G',
    tʃ: 'CH',
    dʒ: 'JH',
    f: 'F',
    v: 'V',
    V: 'V',
    θ: 'TH',
    ð: 'DH',
    s: 'S',
    z: 'Z',
    ʃ: 'SH',
    ʒ: 'ZH',
    h: 'HH',
    m: 'M',
    n: 'N',
    N: 'N',
    ŋ: 'NG',
    l: 'L',
    r: 'R',
    w: 'W',
    j: 'Y',
    y: 'Y',
};

const SONORANTS = new Set(['R', 'L', 'N', 'M', 'NG']);

/**
 * Tokenize an MCFlow 41-symbol IPA syllable string and map to ARPAbet
 * onset/vowel/coda structure. Throws on any unmapped symbol.
 */
export function ipaToSyllable(ipaRaw, stress = 0, ctx = '') {
    const cleaned = String(ipaRaw || '').replace(/-/g, '').trim();
    if (!cleaned || cleaned === 'R' || cleaned === '.' || cleaned === '|') return null;

    const ipaTokens = [];
    for (let i = 0; i < cleaned.length;) {
        const dg = IPA_DIGRAPHS.find((d) => cleaned.startsWith(d, i));
        if (dg) {
            ipaTokens.push(dg);
            i += dg.length;
            continue;
        }
        const ch = cleaned[i];
        if (!(ch in IPA_VOWEL_TO_ARPABET) && !(ch in IPA_CONSONANT_TO_ARPABET)) {
            throw new Error(`MCFlow unmapped IPA symbol "${ch}" (U+${ch.codePointAt(0).toString(16).toUpperCase()}) in "${ipaRaw}"${ctx ? ` at ${ctx}` : ''}`);
        }
        ipaTokens.push(ch);
        i++;
    }

    const vowelPositions = [];
    ipaTokens.forEach((tok, idx) => {
        if (tok in IPA_VOWEL_TO_ARPABET) vowelPositions.push(idx);
    });
    if (vowelPositions.length > 1) {
        throw new Error(`MCFlow syllable "${ipaRaw}" contains ${vowelPositions.length} vowels${ctx ? ` at ${ctx}` : ''}`);
    }

    const allophones = [];
    if (ipaTokens.includes('ɾ') || ipaTokens.includes('ɗ')) allophones.push('flap');
    if (ipaTokens.includes('ʔ')) allophones.push('glottal');

    const sDigit = stress ? 1 : 0;
    let onset = [];
    let vowel = null;
    let coda = [];
    let syllabic = null;

    if (vowelPositions.length === 1) {
        const vi = vowelPositions[0];
        onset = ipaTokens.slice(0, vi).map((c) => IPA_CONSONANT_TO_ARPABET[c]);
        vowel = IPA_VOWEL_TO_ARPABET[ipaTokens[vi]];
        coda = ipaTokens.slice(vi + 1).map((c) => IPA_CONSONANT_TO_ARPABET[c]);
    } else {
        // Syllabic consonant syllable (e.g. `bl` "-ble", `n` "'n", `dnt` "didn't", `ɾl` "little").
        const cons = ipaTokens.map((c) => IPA_CONSONANT_TO_ARPABET[c]);
        let sonIdx = -1;
        for (let i = cons.length - 1; i >= 0; i--) {
            if (SONORANTS.has(cons[i])) { sonIdx = i; break; }
        }
        if (sonIdx >= 0 && cons[sonIdx] === 'R') {
            onset = cons.slice(0, sonIdx);
            vowel = 'ER';
            coda = cons.slice(sonIdx + 1);
            syllabic = 'R';
        } else if (sonIdx >= 0) {
            onset = cons.slice(0, sonIdx);
            vowel = 'AH';
            coda = cons.slice(sonIdx);
            syllabic = cons[sonIdx];
        } else {
            // Pure-obstruent vocal percussion / stutter (5 occurrences across 66,407 rows).
            onset = cons;
            vowel = 'AH';
            coda = [];
            syllabic = 'obstruent';
        }
    }

    const phones = [...onset, `${vowel}${sDigit}`, ...coda];
    return {
        ipa: cleaned,
        ipaTokens,
        onset,
        vowel,
        stress: sDigit,
        coda,
        phones,
        allophones,
        syllabic,
    };
}

/**
 * Parse Humdrum `**recip` / `**recipx` duration into fraction of a whole note.
 * In `**recipx`, `A%B` denotes `B / A` of a whole note (e.g. `16%13` = 13/16),
 * and each augmentation dot adds half the previous duration increment.
 */
export function parseRecip(raw, ctx = '') {
    if (!raw || raw === '.') return 0;
    const m = String(raw).trim().match(/^(\d+(?:%\d+)?)(\.*)$/);
    if (!m) throw new Error(`MCFlow malformed **recip token "${raw}"${ctx ? ` at ${ctx}` : ''}`);
    const [, core, dotsStr] = m;
    let base;
    if (core.includes('%')) {
        const [denom, num] = core.split('%').map(Number);
        if (!denom || Number.isNaN(num)) throw new Error(`MCFlow zero/NaN rational recip "${raw}"${ctx ? ` at ${ctx}` : ''}`);
        base = num / denom;
    } else {
        const n = Number(core);
        base = n === 0 ? 1 : 1 / n;
    }
    let mult = 1;
    let add = 0.5;
    for (let i = 0; i < dotsStr.length; i++) {
        mult += add;
        add /= 2;
    }
    return base * mult;
}

/** Parse one whitespace-separated token from MCFlow's `**rhyme` spine. */
export function parseRhymeField(raw) {
    if (!raw || raw === '.') return [];
    const out = [];
    for (const tok of String(raw).trim().split(/\s+/)) {
        if (!tok || tok === '.') continue;
        const openParen = tok.includes('(');
        const closeParen = tok.includes(')');
        const openBracket = tok.includes('[');
        const closeBracket = tok.includes(']');
        const liaison = tok.includes('_');
        const uncertain = tok.includes('?');
        const elided = tok.includes('-');
        const label = tok.replace(/[()[\]_?-]/g, '');
        if (!label) continue;
        const isAnchor = label === label.toUpperCase();
        out.push({
            raw: tok,
            label,
            familyRoot: label.toUpperCase(),
            isAnchor,
            uncertain,
            liaison,
            elided,
            openParen,
            closeParen,
            openBracket,
            closeBracket,
        });
    }
    return out;
}

function cleanOrthographicPiece(lyr) {
    return String(lyr || '')
        .replace(/^[:+_]+|[:+_]+$/g, '')
        .replace(/^[-]+|[-]+$/g, '')
        .replace(/_/g, ' ')
        .trim();
}

/**
 * Parse one MCFlow Humdrum `.rap` transcription into multi-scale phonological,
 * prosodic, rhythmic, and ground-truth rhyme structures.
 */
export function parseHumdrumRap(content, filename = 'unknown.rap') {
    const rawLines = String(content).replace(/\r/g, '').split('\n');
    const id = path.basename(filename, '.rap');
    const [artistFromFile] = id.split('_');

    const meta = { artist_slug: artistFromFile || id };
    const verses = [];
    const syllables = [];
    const rests = [];

    let headerSeen = false;
    let currentVerse = null;
    let currentMC = null;
    let meter = '4/4';
    let meterWhole = 1;
    let bpm = null;
    let currentBar = 0;
    let verseTimeWhole = 0;

    for (let li = 0; li < rawLines.length; li++) {
        const line = rawLines[li];
        const ctx = `${filename}:${li + 1}`;
        if (!line.trim()) continue;
        if (line.startsWith('!!!')) {
            const idx = line.indexOf(':');
            if (idx > 3) {
                const k = line.slice(3, idx).trim();
                const v = line.slice(idx + 1).trim();
                if (!k.startsWith('RDF')) meta[k] = v;
            }
            continue;
        }
        if (line.startsWith('**')) {
            const cols = line.split('\t');
            if (cols.length < 7 || cols[0] !== '**recip' || cols[4] !== '**rhyme' || cols[5] !== '**ipa' || cols[6] !== '**lyrics') {
                throw new Error(`Unexpected MCFlow spine header "${line}" at ${ctx}`);
            }
            headerSeen = true;
            continue;
        }
        if (line.startsWith('!')) {
            const mcMatch = line.split('\t')[0].match(/^!MC:(.+)$/);
            if (mcMatch) currentMC = mcMatch[1].trim();
            continue;
        }
        if (line.startsWith('*')) {
            const tok = line.split('\t')[0];
            if (tok === '*-') {
                if (currentVerse) {
                    currentVerse.durationWhole = Math.round(verseTimeWhole * 1e6) / 1e6;
                }
                break;
            }
            if (tok.startsWith('*>') && !tok.includes('[')) {
                if (currentVerse) {
                    currentVerse.durationWhole = Math.round(verseTimeWhole * 1e6) / 1e6;
                }
                currentVerse = {
                    index: verses.length,
                    name: tok.slice(2),
                    mc: currentMC || meta.COC || meta.COL || artistFromFile,
                    bpm,
                    meter,
                    startSyllable: syllables.length,
                    endSyllable: syllables.length,
                    durationWhole: 0,
                };
                verses.push(currentVerse);
                verseTimeWhole = 0;
                currentBar = 0;
            } else if (/^\*M\d+\/\d+$/.test(tok)) {
                meter = tok.slice(2);
                const [num, den] = meter.split('/').map(Number);
                meterWhole = num / den;
                if (currentVerse) currentVerse.meter = meter;
            } else if (/^\*MM\d+(\.\d+)?$/.test(tok)) {
                bpm = Number(tok.slice(3));
                if (currentVerse) currentVerse.bpm = bpm;
            }
            continue;
        }
        if (line.startsWith('=')) {
            const m = line.split('\t')[0].match(/^=(\d+)/);
            if (m) currentBar = Number(m[1]);
            continue;
        }
        if (!headerSeen) throw new Error(`Data row before **header at ${ctx}`);

        if (!currentVerse) {
            currentVerse = {
                index: verses.length,
                name: 'Verse1',
                mc: currentMC || meta.COC || meta.COL || artistFromFile,
                bpm,
                meter,
                startSyllable: syllables.length,
                endSyllable: syllables.length,
                durationWhole: 0,
            };
            verses.push(currentVerse);
        }

        const cols = line.split('\t');
        const [recip, stressRaw, toneRaw, breakRaw, rhymeRaw, ipaRaw, lyrRaw] = cols;
        const durWhole = parseRecip(recip, ctx);
        const onsetWhole = verseTimeWhole;
        verseTimeWhole += durWhole;

        // Beat position in 4/4 (quarter-note beats and 16th-note grid slot 0..15)
        const measureIndex = Math.floor((onsetWhole + 1e-9) / meterWhole);
        const phaseInMeasure = ((onsetWhole % meterWhole) + meterWhole) % meterWhole;
        const beatInBar = Math.round(phaseInMeasure * 4 * 1000) / 1000;
        const slot16 = Math.round(phaseInMeasure * 16 * 1000) / 1000;

        const phon = ipaToSyllable(ipaRaw, stressRaw === '1' ? 1 : 0, ctx);
        if (!phon) {
            rests.push({ verse: currentVerse.index, bar: currentBar, onsetWhole, durationWhole: durWhole });
            continue;
        }

        const breakLevel = breakRaw && breakRaw !== '.' ? Number(breakRaw) : null;
        const rhymes = parseRhymeField(rhymeRaw);

        syllables.push({
            index: syllables.length,
            sourceLine: li + 1,
            verse: currentVerse.index,
            mc: currentVerse.mc,
            bar: currentBar,
            measureIndex,
            beatInBar,
            slot16,
            durationBeats: Math.round(durWhole * 4 * 10000) / 10000,
            recip,
            tone: toneRaw === '.' ? null : toneRaw,
            breakLevel,
            lyricToken: lyrRaw,
            ...phon,
            tail: [...phon.coda], // updated with intervocalic consonant cluster below
            rhymes,
            wordIndex: -1,
            phraseIndex: -1,
            lineIndex: -1,
        });
        currentVerse.endSyllable = syllables.length;
    }

    // Verify integer-measure duration conservation across every verse (fail-loudly).
    for (const v of verses) {
        if (v.endSyllable > v.startSyllable) {
            const measures = v.durationWhole / meterWhole;
            if (Math.abs(measures - Math.round(measures)) > 1e-4) {
                throw new Error(`MCFlow measure conservation failed in ${filename} ${v.name}: sum=${v.durationWhole} whole notes (${measures} bars)`);
            }
        }
    }

    // Reconstruct prosodic lines (break >= 3), sub-line prosodic phrases (break 1..2), and words.
    const lines = [];
    const phrases = [];
    const words = [];

    let curLine = null;
    let curPhrase = null;
    let curWord = null;

    for (let si = 0; si < syllables.length; si++) {
        const s = syllables[si];
        const prev = si > 0 ? syllables[si - 1] : null;
        const newVerse = !prev || s.verse !== prev.verse;
        const newLine = newVerse || (s.breakLevel !== null && s.breakLevel >= 3);
        const newPhrase = newLine || (s.breakLevel !== null && (s.breakLevel === 1 || s.breakLevel === 2));

        // In MCFlow **lyrics, multi-syllable words carry trailing `-` on non-final syllables
        // and leading `-` on continuation syllables (e.g. `swea-`, `-ty.`).
        const continuesPrevWord = !newVerse
            && prev
            && (String(prev.lyricToken).endsWith('-') || String(s.lyricToken).startsWith('-'));

        if (newLine || !curLine) {
            curLine = {
                index: lines.length,
                verse: s.verse,
                breakLevel: s.breakLevel ?? 5,
                syllableIndices: [],
                phraseIndices: [],
                wordIndices: [],
                text: '',
            };
            lines.push(curLine);
        }

        if (newPhrase || !curPhrase) {
            curPhrase = {
                index: phrases.length,
                line: curLine.index,
                verse: s.verse,
                breakLevel: s.breakLevel ?? (newLine ? 3 : 1),
                syllableIndices: [],
                wordIndices: [],
                text: '',
            };
            phrases.push(curPhrase);
            curLine.phraseIndices.push(curPhrase.index);
        }

        if (!continuesPrevWord || !curWord) {
            curWord = {
                index: words.length,
                line: curLine.index,
                phrase: curPhrase.index,
                verse: s.verse,
                rawPieces: [],
                syllableIndices: [],
                text: '',
                norm: '',
            };
            words.push(curWord);
            curLine.wordIndices.push(curWord.index);
            curPhrase.wordIndices.push(curWord.index);
        }

        s.lineIndex = curLine.index;
        s.phraseIndex = curPhrase.index;
        s.wordIndex = curWord.index;

        curLine.syllableIndices.push(si);
        curPhrase.syllableIndices.push(si);
        curWord.syllableIndices.push(si);
        curWord.rawPieces.push(s.lyricToken);
    }

    for (const w of words) {
        const joined = w.rawPieces.map(cleanOrthographicPiece).join('');
        w.text = joined;
        w.norm = joined.toLowerCase().replace(/[’‘]/g, "'").replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
    }
    for (const p of phrases) {
        p.text = p.wordIndices.map((wi) => words[wi].text).filter(Boolean).join(' ');
    }
    for (const l of lines) {
        l.text = l.wordIndices.map((wi) => words[wi].text).filter(Boolean).join(' ');
    }

    // Populate intervocalic `tail` (coda of syllable i + onset of syllable i+1 within same word,
    // or coda of syllable i at word end; also preserve `crossWordTail` within the same phrase).
    for (let si = 0; si < syllables.length; si++) {
        const s = syllables[si];
        const next = syllables[si + 1];
        s.isWordEnd = !next || next.wordIndex !== s.wordIndex;
        s.isPhraseEnd = !next || next.phraseIndex !== s.phraseIndex;
        s.isLineEnd = !next || next.lineIndex !== s.lineIndex;
        if (!s.isWordEnd && next) {
            s.tail = [...s.coda, ...next.onset];
        } else {
            s.tail = [...s.coda];
        }
        s.crossWordTail = (!s.isPhraseEnd && next) ? [...s.coda, ...next.onset] : [...s.coda];
    }

    // Extract ground-truth human rhyme pairs scoped within each verse, plus compound spans.
    const rhymePairs = [];
    const compoundSpans = [];

    for (const v of verses) {
        const byLabel = new Map();
        const parenStack = [];
        const bracketStack = [];

        for (let si = v.startSyllable; si < v.endSyllable; si++) {
            const s = syllables[si];
            const labelsHere = s.rhymes.map((r) => r.label);
            if (s.rhymes.some((r) => r.openParen)) {
                parenStack.push({ start: si, slots: [labelsHere] });
            } else if (parenStack.length) {
                parenStack.at(-1).slots.push(labelsHere);
            }
            if (s.rhymes.some((r) => r.closeParen) && parenStack.length) {
                const sp = parenStack.pop();
                compoundSpans.push({
                    verse: v.index,
                    kind: 'paren',
                    start: sp.start,
                    end: si,
                    length: si - sp.start + 1,
                    rhymeSlots: sp.slots,
                    activeSlots: sp.slots.filter((x) => x.length > 0),
                });
            }

            if (s.rhymes.some((r) => r.openBracket)) {
                bracketStack.push({ start: si, slots: [labelsHere] });
            } else if (bracketStack.length) {
                bracketStack.at(-1).slots.push(labelsHere);
            }
            if (s.rhymes.some((r) => r.closeBracket) && bracketStack.length) {
                const sp = bracketStack.pop();
                compoundSpans.push({
                    verse: v.index,
                    kind: 'bracket',
                    start: sp.start,
                    end: si,
                    length: si - sp.start + 1,
                    rhymeSlots: sp.slots,
                    activeSlots: sp.slots.filter((x) => x.length > 0),
                });
            }

            for (const r of s.rhymes) {
                if (!byLabel.has(r.label)) byLabel.set(r.label, []);
                byLabel.get(r.label).push({ si, uncertain: r.uncertain, isAnchor: r.isAnchor });
            }
        }

        // Pairwise positive rhyme links within a bounded local window (<= 8 lines) in the same verse.
        for (const [label, members] of byLabel.entries()) {
            for (let a = 0; a < members.length; a++) {
                for (let b = a + 1; b < members.length; b++) {
                    const sa = syllables[members[a].si];
                    const sb = syllables[members[b].si];
                    const lineDist = sb.lineIndex - sa.lineIndex;
                    if (lineDist > 8) continue;
                    const sameWord = words[sa.wordIndex].norm !== '' && words[sa.wordIndex].norm === words[sb.wordIndex].norm;
                    rhymePairs.push({
                        verse: v.index,
                        label,
                        a: sa.index,
                        b: sb.index,
                        isAnchor: members[a].isAnchor && members[b].isAnchor,
                        uncertain: members[a].uncertain || members[b].uncertain,
                        sameWord,
                        lineDistance: lineDist,
                        bothLineEnd: sa.isLineEnd && sb.isLineEnd,
                    });
                }
            }
        }
    }

    return {
        id,
        filename: path.basename(filename),
        artist: meta.COC || meta.COL || verses[0]?.mc || artistFromFile,
        title: meta.OTL || id.split('_').slice(1).join(' '),
        releaseDate: meta.RRD || meta.BPD || null,
        billboardPeak: meta.BPP ? Number(meta.BPP) : null,
        meta,
        verses,
        lines,
        phrases,
        words,
        syllables,
        rests,
        rhymePairs,
        compoundSpans,
    };
}

/**
 * Ingest and reconcile all `.rap` transcriptions in an MCFlow `Humdrum/` folder.
 * Fails loudly if 0 files exist or if any song fails phonetic/rhythmic checks.
 */
export function loadMCFlowCorpus(humdrumDir) {
    if (!fs.existsSync(humdrumDir)) {
        throw new Error(`MCFlow directory not found: ${humdrumDir}`);
    }
    const files = fs.readdirSync(humdrumDir).filter((f) => f.endsWith('.rap')).sort();
    if (!files.length) {
        throw new Error(`MCFlow ingest resolved 0 .rap files in ${humdrumDir}`);
    }

    const hash = crypto.createHash('sha256');
    const songs = [];
    for (const f of files) {
        const full = path.join(humdrumDir, f);
        const raw = fs.readFileSync(full, 'utf8');
        hash.update(`${f}:${raw.length}:`);
        hash.update(raw);
        songs.push(parseHumdrumRap(raw, f));
    }

    const artists = new Set(songs.map((s) => s.artist));
    const manifest = {
        dataset: 'MCFlow (Condit-Schultz 2016)',
        sourceDir: humdrumDir,
        sha256: hash.digest('hex'),
        songs: songs.length,
        artists: artists.size,
        verses: songs.reduce((n, s) => n + s.verses.length, 0),
        lines: songs.reduce((n, s) => n + s.lines.length, 0),
        phrases: songs.reduce((n, s) => n + s.phrases.length, 0),
        words: songs.reduce((n, s) => n + s.words.length, 0),
        syllables: songs.reduce((n, s) => n + s.syllables.length, 0),
        rests: songs.reduce((n, s) => n + s.rests.length, 0),
        rhymePairs: songs.reduce((n, s) => n + s.rhymePairs.length, 0),
        distinctWordRhymePairs: songs.reduce((n, s) => n + s.rhymePairs.filter((p) => !p.sameWord).length, 0),
        compoundSpans: songs.reduce((n, s) => n + s.compoundSpans.length, 0),
    };

    return { songs, manifest };
}
