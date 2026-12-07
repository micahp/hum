// Genre structural profiles: target bands for measurable phonological & prosodic form.
//
// `hip-hop` bands are empirically calibrated against the 124 Billboard rap songs in
// MCFlow (Condit-Schultz 2016; 7,946 prosodic lines, 66,407 syllables):
//   - Malmi et al. (2016) Raplyzer density (`l >= 2` vowel chains): p25 = 0.46, p75 = 0.59, p90 = 0.65
//   - Internal rhymes / line: p25 = 0.38, p75 = 0.71, p90 = 0.88
//   - Multisyllabic rhymes / line: p25 = 0.36, p75 = 0.73, p90 = 0.92
//   - End-rhyme rate floor: p25 = 0.60 (written verse target 0.75)
// Non-rap genre profiles remain explicit heuristic form priors until multi-genre
// licensed corpora are profiled via `node lyrics/cli.js profile annotations.jsonl`.
//
// Importantly, the resulting 0-100 metric measures **structural conformance** to
// genre form bands — NOT creative or artistic lyrical quality.
export const PROFILES = {
    'hip-hop': {
        label: 'Hip-hop', match: /hip.?hop|rap|trap|drill|boom.?bap|grime|bars/,
        calibratedFrom: 'MCFlow (124 songs, 1979-2014)',
        syllables: [8, 16], density: [0.44, 0.75], internal: [0.35, 1.3], multi: [0.3, 1.1], endRhyme: 0.75, scheme: 'AABB',
        verseLines: [12, 16], chorusLines: [4, 8], chorus: true,
    },
    'r&b': {
        label: 'R&B', match: /r&b|rnb|r and b|neo.?soul|slow jam/,
        syllables: [7, 13], density: [0.22, 0.52], internal: [0.1, 0.65], multi: [0.05, 0.45], endRhyme: 0.65, scheme: 'ABAB',
        verseLines: [8, 12], chorusLines: [4, 8], chorus: true,
    },
    pop: {
        label: 'Pop', match: /pop|dance.?pop|synth.?pop|k.?pop|bubblegum/,
        syllables: [6, 11], density: [0.18, 0.48], internal: [0, 0.5], multi: [0, 0.35], endRhyme: 0.75, scheme: 'ABAB',
        verseLines: [8, 8], chorusLines: [4, 8], chorus: true,
    },
    country: {
        label: 'Country', match: /country|americana|bluegrass|honky|nashville/,
        syllables: [7, 12], density: [0.18, 0.45], internal: [0, 0.4], multi: [0, 0.3], endRhyme: 0.75, scheme: 'ABCB',
        verseLines: [8, 8], chorusLines: [4, 6], chorus: true,
    },
    rock: {
        label: 'Rock', match: /rock|grunge|metal|alt.?rock|garage|emo/,
        syllables: [6, 11], density: [0.15, 0.45], internal: [0, 0.4], multi: [0, 0.3], endRhyme: 0.6, scheme: 'ABAB',
        verseLines: [8, 8], chorusLines: [4, 6], chorus: true,
    },
    soul: {
        label: 'Soul', match: /soul|motown|funk/,
        syllables: [6, 12], density: [0.18, 0.48], internal: [0, 0.5], multi: [0, 0.35], endRhyme: 0.65, scheme: 'ABAB',
        verseLines: [8, 8], chorusLines: [4, 6], chorus: true,
    },
    gospel: {
        label: 'Gospel', match: /gospel|worship|hymn|praise|spiritual/,
        syllables: [6, 11], density: [0.15, 0.45], internal: [0, 0.4], multi: [0, 0.25], endRhyme: 0.7, scheme: 'ABCB',
        verseLines: [8, 8], chorusLines: [4, 6], chorus: true,
    },
    folk: {
        label: 'Folk', match: /folk|acoustic|singer.?songwriter|ballad/,
        syllables: [7, 11], density: [0.15, 0.42], internal: [0, 0.4], multi: [0, 0.25], endRhyme: 0.75, scheme: 'ABCB',
        verseLines: [8, 8], chorusLines: [4, 4], chorus: false,
    },
    electronic: {
        label: 'Electronic', match: /house|techno|edm|electronic|trance|disco|drum and bass|dnb|synthwave/,
        syllables: [4, 9], density: [0.12, 0.45], internal: [0, 0.3], multi: [0, 0.2], endRhyme: 0.5, scheme: 'AAAA',
        verseLines: [4, 8], chorusLines: [2, 6], chorus: true,
    },
    punk: {
        label: 'Punk', match: /punk|hardcore|pop.?punk|ska/,
        syllables: [5, 10], density: [0.12, 0.42], internal: [0, 0.35], multi: [0, 0.25], endRhyme: 0.6, scheme: 'AABB',
        verseLines: [4, 8], chorusLines: [4, 4], chorus: true,
    },
    default: {
        label: 'General', match: /$^/,
        syllables: [6, 12], density: [0.18, 0.5], internal: [0, 0.5], multi: [0, 0.35], endRhyme: 0.7, scheme: 'ABAB',
        verseLines: [8, 8], chorusLines: [4, 6], chorus: true,
    },
};

export function detectGenre(text = '') {
    const t = text.toLowerCase();
    if (PROFILES.punk.match.test(t) && /pop.?punk/.test(t)) return 'punk';
    let best = null;
    for (const [key, p] of Object.entries(PROFILES)) {
        const m = t.match(p.match);
        if (m && (best === null || m.index < best.index)) best = { key, index: m.index };
    }
    return best ? best.key : 'default';
}

export const profileFor = (genre) => PROFILES[genre] || PROFILES[detectGenre(genre)] || PROFILES.default;

// ---------- Structural Conformance Scoring ----------

/** 1 inside [lo, hi]; decays outside. Overshooting decays more gently than falling short. */
export function band(x, [lo, hi], { under = 1, over = 0.6 } = {}) {
    const width = Math.max(hi - lo, 0.1);
    if (x < lo) return Math.exp(-((lo - x) / width) * 1.6 * under);
    if (x > hi) return Math.exp(-((x - hi) / width) * 1.6 * over);
    return 1;
}

export const WEIGHTS = {
    endRhyme: 0.18,
    density: 0.08,
    internal: 0.06,
    multi: 0.06,
    meter: 0.17,
    lexicalFreshness: 0.2,
    structure: 0.25,
};

/**
 * Computes 0-100 structural conformance against a genre profile.
 * Explicitly labeled `kind: 'structural_conformance'` so form adherence and
 * anti-cliché hygiene are never conflated with subjective artistic quality.
 */
export function scoreAnalysis(a, profile) {
    const s = a.summary;
    const sub = {
        endRhyme: Math.min(1, s.end_rhyme_rate / profile.endRhyme),
        density: band(s.rhyme_density, profile.density),
        internal: band(s.internal_rhymes_per_line, profile.internal, { over: 0.3 }),
        multi: band(s.multisyllabic_per_line, profile.multi, { over: 0.3 }),
        meter: 0.6 * s.lines_in_syllable_band + 0.4 * s.syllable_balance,
        lexicalFreshness: Math.max(0, 1 - s.cliche_count * 0.12 - s.filler_repeat_rate * 0.8),
        structure: structureScore(a, profile),
    };
    let total = Object.entries(WEIGHTS).reduce((acc, [k, w]) => acc + w * sub[k], 0);
    if (s.pattern_accuracy !== null) {
        sub.pattern = s.pattern_accuracy;
        total = 0.7 * total + 0.3 * s.pattern_accuracy;
    }
    for (const k of Object.keys(sub)) sub[k] = Math.round(sub[k] * 1000) / 1000;
    return {
        kind: 'structural_conformance',
        total: Math.round(total * 1000) / 10,
        subscores: sub,
    };
}

function structureScore(a, profile) {
    const c = a.composition;
    let s = 1;
    if (profile.chorus && !c.has_chorus && !c.hooks.length) s -= 0.35;
    if (c.has_chorus && !c.hooks.length) s -= 0.15;
    if (c.duplicate_verses) s -= 0.3;
    if (a.summary.lines < 8) s -= 0.2;
    if (a.summary.lines > 90) s -= 0.2;
    if (c.title && c.has_chorus && !c.title_in_chorus) s -= 0.1;
    return Math.max(0, s);
}
