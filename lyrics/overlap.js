// Source-overlap (copying) metrics. A retrieval composer assembles real lyrics, so
// "how much of this output is verbatim source text?" is a first-class result, not a footnote.
//
// Index: every n-gram (default n = 4 words, per line) of the corpus the generator could see,
// plus every whole normalized line. Generated lines are normalized the same way.
// Hashes are 53-bit (two FNV-1a variants), so the index stays small for large corpora;
// collision probability at 10^7 n-grams is ~10^-2 per query set, negligible for rates.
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
    const lineSet = new Set();
    for (const line of rawLines) {
        const w = words(line);
        if (!w.length) continue;
        lineSet.add(hash53(w.join(' ')));
        for (let i = 0; i + n <= w.length; i++) ngrams.add(hash53(w.slice(i, i + n).join(' ')));
    }
    return { n, ngrams, lineSet, size: ngrams.size };
}

/**
 * @returns {{ lines, verbatim_line_rate, ngram_copy_rate, near_copy_line_rate, longest_copied_run }}
 * - verbatim_line_rate : share of sung lines that equal a source line exactly
 * - ngram_copy_rate    : share of n-word windows (inside lines) that occur in the source
 * - near_copy_line_rate: share of lines whose words are >= 80% covered by copied windows
 * - longest_copied_run : longest run of consecutive words covered by copied windows (words)
 */
export function sourceOverlap(lyrics, index) {
    const sung = String(lyrics).split(/\r?\n/).filter((l) => l.trim() && !/^\[[^\]]*\]$/.test(l.trim()));
    const { n } = index;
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
        if (index.lineSet.has(hash53(w.join(' ')))) verbatim++;
        const covered = new Array(w.length).fill(false);
        for (let i = 0; i + n <= w.length; i++) {
            windows++;
            if (index.ngrams.has(hash53(w.slice(i, i + n).join(' ')))) {
                copied++;
                for (let j = i; j < i + n; j++) covered[j] = true;
            }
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
