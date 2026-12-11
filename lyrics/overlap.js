// Source-overlap (copying) metrics. A retrieval composer assembles real lyrics, so
// "how much of this output is verbatim source text?" is a first-class result, not a footnote.
//
// Index: every n-gram (default n = 4 words, per line) of the corpus the generator could see,
// plus every whole normalized line. Generated lines are normalized the same way.
// Hashes are 53-bit (two FNV-1a variants), so the index stays small for large corpora;
// collision probability at 10^7 n-grams is ~10^-2 per query set, negligible for rates.
//
// A copied 4-gram is not always copying. "in the middle of" is in every English corpus.
// So each copied window is also classed as COMMON or DISTINCTIVE:
//   common      : the n-gram recurs in >= commonDf distinct source lines, OR every word is
//                 among the commonRank most frequent words of spoken English (SUBTLEX-US).
//   distinctive : any other copied window.
// SUBSTANTIAL reproduction is a maximal chain of copied windows at consecutive positions
// covering >= spanWords words with at least one distinctive window. A run of stock phrases is
// not substantial, and two phrases spliced side by side are two spans, not one. A whole
// source line copied verbatim (>= verbatimLineWords words, with a distinctive window) is
// substantial at any length.
// (longest_copied_run predates this and still merges adjacent copied phrases; it is kept
// unchanged so E0-E2 numbers stay comparable. Use substantial_* for reproduction claims.)
// These thresholds are defaults, checked against controls in docs/RESEARCH-SPEC.md 7.3,
// not facts about copyright: a reviewer still reads the spans before any claim.
import { frequencyRank } from './phonetics.js';

export const OVERLAP_DEFAULTS = { commonDf: 3, commonRank: 1000, spanWords: 8, verbatimLineWords: 5 };
const norm = (line) => String(line).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const words = (line) => { const n = norm(line); return n ? n.split(' ') : []; };

function hash53(s) {
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193 ^ s.length;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
        h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
        h2 ^= h2 >>> 13;
    }
    return (h1 >>> 0) * 0x200000 + (h2 & 0x1fffff);
}

export function buildSourceIndex(rawLines, { n = 4 } = {}) {
    const ngrams = new Set();
    const df = new Map(); // n-gram hash -> number of distinct source lines that contain it
    const lineSet = new Set();
    for (const line of rawLines) {
        const w = words(line);
        if (!w.length) continue;
        const lh = hash53(w.join(' '));
        if (lineSet.has(lh)) continue; // a repeated chorus line is one line, not df evidence
        lineSet.add(lh);
        const inLine = new Set();
        for (let i = 0; i + n <= w.length; i++) inLine.add(hash53(w.slice(i, i + n).join(' ')));
        for (const h of inLine) { ngrams.add(h); df.set(h, (df.get(h) || 0) + 1); }
    }
    return { n, ngrams, df, lineSet, size: ngrams.size };
}

/**
 * @returns {{ lines, verbatim_line_rate, ngram_copy_rate, near_copy_line_rate, longest_copied_run,
 *   common_ngram_copy_rate, distinctive_ngram_copy_rate, substantial_spans, substantial_copy_word_rate }}
 * - verbatim_line_rate : share of sung lines that equal a source line exactly
 * - ngram_copy_rate    : share of n-word windows (inside lines) that occur in the source
 * - near_copy_line_rate: share of lines whose words are >= 80% covered by copied windows
 * - longest_copied_run : longest run of consecutive words covered by copied windows (words)
 * - common_ngram_copy_rate / distinctive_ngram_copy_rate: ngram_copy_rate split by the class above
 * - substantial_spans, substantial_copy_word_rate: runs that count as substantial reproduction
 */
export function sourceOverlap(lyrics, index, opts = {}) {
    const { commonDf, commonRank, spanWords, verbatimLineWords } = { ...OVERLAP_DEFAULTS, ...opts };
    const sung = String(lyrics).split(/\r?\n/).filter((l) => l.trim() && !/^\[[^\]]*\]$/.test(l.trim()));
    const { n } = index;
    let totalWords = 0;
    let common = 0;
    let distinctive = 0;
    let substantialSpans = 0;
    let substantialWords = 0;
    let lines = 0;
    let verbatim = 0;
    let near = 0;
    let windows = 0;
    let copied = 0;
    let longest = 0;
    for (const line of sung) {
        const w = words(line);
        if (!w.length) continue;
        lines++;
        const isVerbatim = index.lineSet.has(hash53(w.join(' ')));
        if (isVerbatim) verbatim++;
        totalWords += w.length;
        const covered = new Array(w.length).fill(false);
        // hit[i]: window starting at i is copied; distinctWin[i]: and it is not a common phrase.
        const hit = [];
        const distinctWin = [];
        for (let i = 0; i + n <= w.length; i++) {
            windows++;
            const h = hash53(w.slice(i, i + n).join(' '));
            hit[i] = index.ngrams.has(h);
            if (!hit[i]) continue;
            copied++;
            const isCommon = (index.df?.get(h) || 0) >= commonDf || w.slice(i, i + n).every((x) => frequencyRank(x) <= commonRank);
            distinctWin[i] = !isCommon;
            if (isCommon) common++;
            else distinctive++;
            for (let j = i; j < i + n; j++) covered[j] = true;
        }
        // A copied span is a chain of copied windows at CONSECUTIVE start positions, so every
        // word boundary inside it is attested in the source. Two copied phrases spliced side by
        // side are two spans (the window across the join is not in the source), not one.
        for (let i = 0; i < hit.length;) {
            if (!hit[i]) { i++; continue; }
            let j = i;
            let hasDistinct = false;
            while (j < hit.length && hit[j]) { if (distinctWin[j]) hasDistinct = true; j++; }
            const spanLen = j - i + n - 1;
            // A whole source line copied verbatim is reproduction even when shorter than spanWords.
            const wholeLine = isVerbatim && i === 0 && j === hit.length && w.length >= verbatimLineWords;
            if ((spanLen >= spanWords || wholeLine) && hasDistinct) { substantialSpans++; substantialWords += spanLen; }
            i = j;
        }
        // Lines shorter than n words can only be judged as whole lines.
        const cov = w.length >= n ? covered.filter(Boolean).length / w.length : (index.lineSet.has(hash53(w.join(' '))) ? 1 : 0);
        if (cov >= 0.8) near++;
        let run = 0;
        for (const c of covered) { run = c ? run + 1 : 0; if (run > longest) longest = run; }
    }
    return {
        lines,
        verbatim_line_rate: lines ? verbatim / lines : null,
        ngram_copy_rate: windows ? copied / windows : null,
        near_copy_line_rate: lines ? near / lines : null,
        longest_copied_run: longest,
        common_ngram_copy_rate: windows ? common / windows : null,
        distinctive_ngram_copy_rate: windows ? distinctive / windows : null,
        substantial_spans: substantialSpans,
        substantial_copy_word_rate: totalWords ? substantialWords / totalWords : null,
    };
}

/** Share of the prompt's content words that appear in the lyrics. Lexical only: not semantic relevance. */
export function keywordCoverage(lyrics, keywords) {
    if (!keywords.size) return null;
    const have = new Set(words(lyrics));
    let hit = 0;
    for (const k of keywords) if (have.has(k)) hit++;
    return hit / keywords.size;
}

// keyword_coverage (v1) is kept unchanged so E0-E2 stay comparable. It counts brief boilerplate
// ("A song about ..." puts "song" and "about" in 100 of 120 prompts), so a lyric that says "song"
// scores. v2 is the same lexical match with that boilerplate removed.
export const KEYWORD_METRIC_VERSIONS = {
    keyword_coverage: 'v1: share of extractKeywords(prompt) present in the lyric (legacy)',
    keyword_coverage_v2: 'v2: v1 minus brief boilerplate words KEYWORD_BOILERPLATE',
};
export const KEYWORD_BOILERPLATE = new Set(['song', 'songs', 'about', 'track', 'tune', 'lyric', 'lyrics', 'verse', 'chorus', 'anthem', 'ballad']);
export function keywordCoverageV2(lyrics, keywords) {
    return keywordCoverage(lyrics, new Set([...keywords].filter((k) => !KEYWORD_BOILERPLATE.has(k))));
}
