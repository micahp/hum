// Genre profiles: target bands for measurable form, plus craft notes for prompts.
//
// These are hand-set starting points, not measurements. Once you have a licensed
// corpus, run `node lyrics/cli.js profile annotations.jsonl` to get p25–p75 bands
// per genre and paste them here. Bands are ranges on purpose: more rhyme is not
// better past the top of the band, it is a different genre (or a worse song).
//
//   syllables   syllables per line
//   density     Raplyzer-style rhyme density (avg. longest vowel match per word)
//   internal    internal rhymes per line
//   multi       multisyllabic rhymes per line
//   endRhyme    minimum share of lines whose last word rhymes with another line in the section
//   scheme      default end-rhyme scheme the planner asks for in verses
export const PROFILES = {
    'hip-hop': {
        label: 'Hip-hop', match: /hip.?hop|rap|trap|drill|boom.?bap|grime|bars/,
        syllables: [10, 17], density: [0.9, 1.5], internal: [0.4, 1.6], multi: [0.25, 1.2], endRhyme: 0.85, scheme: 'AABB',
        verseLines: [12, 16], chorusLines: [4, 8], chorus: true,
        craft: 'Dense internal and multisyllabic rhyme, punchlines, wordplay, concrete specifics, a confident voice. Bars should ride a steady pocket of about 4 stressed beats.',
    },
    'r&b': {
        label: 'R&B', match: /r&b|rnb|r and b|neo.?soul|slow jam/,
        syllables: [7, 13], density: [0.75, 1.25], internal: [0.1, 0.7], multi: [0.05, 0.5], endRhyme: 0.65, scheme: 'ABAB',
        verseLines: [8, 12], chorusLines: [4, 8], chorus: true,
        craft: 'Intimate, sensual, conversational. Leave room for melisma: open vowels on held notes, fewer words per line than rap.',
    },
    pop: {
        label: 'Pop', match: /pop|dance.?pop|synth.?pop|k.?pop|bubblegum/,
        syllables: [6, 11], density: [0.7, 1.15], internal: [0, 0.5], multi: [0, 0.35], endRhyme: 0.75, scheme: 'ABAB',
        verseLines: [8, 8], chorusLines: [4, 8], chorus: true,
        craft: 'A big, simple, repeatable hook that contains the title. Short lines, strong vowel sounds, one clear emotion, a pre-chorus that lifts.',
    },
    country: {
        label: 'Country', match: /country|americana|bluegrass|honky|nashville/,
        syllables: [7, 12], density: [0.7, 1.1], internal: [0, 0.4], multi: [0, 0.3], endRhyme: 0.75, scheme: 'ABCB',
        verseLines: [8, 8], chorusLines: [4, 6], chorus: true,
        craft: 'Storytelling with concrete, homespun detail (names, places, objects), a twist or turn of phrase in the chorus, plain-spoken honesty.',
    },
    rock: {
        label: 'Rock', match: /rock|grunge|metal|alt.?rock|garage|emo/,
        syllables: [6, 11], density: [0.65, 1.1], internal: [0, 0.4], multi: [0, 0.3], endRhyme: 0.6, scheme: 'ABAB',
        verseLines: [8, 8], chorusLines: [4, 6], chorus: true,
        craft: 'Raw, direct, physical language; attitude over polish; a shoutable chorus.',
    },
    soul: {
        label: 'Soul', match: /soul|motown|funk/,
        syllables: [6, 12], density: [0.7, 1.15], internal: [0, 0.5], multi: [0, 0.35], endRhyme: 0.65, scheme: 'ABAB',
        verseLines: [8, 8], chorusLines: [4, 6], chorus: true,
        craft: 'Testifying, call-and-response, warmth and grit; repetition used for emphasis.',
    },
    gospel: {
        label: 'Gospel', match: /gospel|worship|hymn|praise|spiritual/,
        syllables: [6, 11], density: [0.65, 1.1], internal: [0, 0.4], multi: [0, 0.25], endRhyme: 0.7, scheme: 'ABCB',
        verseLines: [8, 8], chorusLines: [4, 6], chorus: true,
        craft: 'Testimony and praise, scriptural imagery in fresh words, a rising, congregational chorus built for repetition.',
    },
    folk: {
        label: 'Folk', match: /folk|acoustic|singer.?songwriter|ballad/,
        syllables: [7, 11], density: [0.65, 1.05], internal: [0, 0.4], multi: [0, 0.25], endRhyme: 0.75, scheme: 'ABCB',
        verseLines: [8, 8], chorusLines: [4, 4], chorus: false,
        craft: 'Narrative, imagistic, often a refrain instead of a big chorus; plain language with one striking image per verse.',
    },
    electronic: {
        label: 'Electronic', match: /house|techno|edm|electronic|trance|disco|drum and bass|dnb|synthwave/,
        syllables: [4, 9], density: [0.6, 1.1], internal: [0, 0.3], multi: [0, 0.2], endRhyme: 0.5, scheme: 'AAAA',
        verseLines: [4, 8], chorusLines: [2, 6], chorus: true,
        craft: 'Few words, chantable phrases, heavy repetition, rhythm over narrative.',
    },
    punk: {
        label: 'Punk', match: /punk|hardcore|pop.?punk|ska/,
        syllables: [5, 10], density: [0.6, 1.05], internal: [0, 0.35], multi: [0, 0.25], endRhyme: 0.6, scheme: 'AABB',
        verseLines: [4, 8], chorusLines: [4, 4], chorus: true,
        craft: 'Short, fast, blunt lines; humor or anger; a gang-vocal chorus.',
    },
    default: {
        label: 'General', match: /$^/,
        syllables: [6, 12], density: [0.7, 1.2], internal: [0, 0.5], multi: [0, 0.35], endRhyme: 0.7, scheme: 'ABAB',
        verseLines: [8, 8], chorusLines: [4, 6], chorus: true,
        craft: 'Clear emotion, concrete imagery, a memorable repeated hook.',
    },
};

export function detectGenre(text = '') {
    const t = text.toLowerCase();
    // Earliest mention wins ("pop punk" -> punk via its own regex ordering below).
    if (PROFILES.punk.match.test(t) && /pop.?punk/.test(t)) return 'punk';
    let best = null;
    for (const [key, p] of Object.entries(PROFILES)) {
        const m = t.match(p.match);
        if (m && (best === null || m.index < best.index)) best = { key, index: m.index };
    }
    return best ? best.key : 'default';
}

export const profileFor = (genre) => PROFILES[genre] || PROFILES[detectGenre(genre)] || PROFILES.default;

// ---------- Scoring ----------

/** 1 inside [lo, hi]; decays outside. Overshooting decays more gently than falling short. */
export function band(x, [lo, hi], { under = 1, over = 0.6 } = {}) {
    const width = Math.max(hi - lo, 0.1);
    if (x < lo) return Math.exp(-((lo - x) / width) * 1.6 * under);
    if (x > hi) return Math.exp(-((x - hi) / width) * 1.6 * over);
    return 1;
}

export const WEIGHTS = { endRhyme: 0.18, density: 0.08, internal: 0.06, multi: 0.06, meter: 0.17, originality: 0.2, structure: 0.25 };

/**
 * Scores an analysis 0–100 against a genre profile. When the request specified
 * patterns (scheme, syllables), pattern accuracy takes 30% of the score.
 */
export function scoreAnalysis(a, profile) {
    const s = a.summary;
    const sub = {
        endRhyme: Math.min(1, s.end_rhyme_rate / profile.endRhyme),
        density: band(s.rhyme_density, profile.density),
        internal: band(s.internal_rhymes_per_line, profile.internal, { over: 0.3 }),
        multi: band(s.multisyllabic_per_line, profile.multi, { over: 0.3 }),
        meter: 0.6 * s.lines_in_syllable_band + 0.4 * s.syllable_balance,
        originality: Math.max(0, 1 - s.cliche_count * 0.12 - s.filler_repeat_rate * 0.8),
        structure: structureScore(a, profile),
    };
    let total = Object.entries(WEIGHTS).reduce((acc, [k, w]) => acc + w * sub[k], 0);
    if (s.pattern_accuracy !== null) {
        sub.pattern = s.pattern_accuracy;
        total = 0.7 * total + 0.3 * s.pattern_accuracy;
    }
    for (const k of Object.keys(sub)) sub[k] = Math.round(sub[k] * 1000) / 1000;
    return { total: Math.round(total * 1000) / 10, subscores: sub };
}

function structureScore(a, profile) {
    const c = a.composition;
    let s = 1;
    if (profile.chorus && !c.has_chorus && !c.hooks.length) s -= 0.35;
    if (c.has_chorus && !c.hooks.length) s -= 0.15;                  // a chorus nobody repeats isn't a hook
    if (c.duplicate_verses) s -= 0.3;
    if (a.summary.lines < 8) s -= 0.2;
    if (a.summary.lines > 90) s -= 0.2;
    if (c.title && c.has_chorus && !c.title_in_chorus) s -= 0.1;
    return Math.max(0, s);
}
