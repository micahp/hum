// Generation-time content controls. Corpora stay UNFILTERED on disk (research needs the raw text);
// a policy is applied to the composition pool when lyrics are generated, and the policy name is
// recorded with every output (app writer_meta, benchmark manifest).
//
// Policies:
//   off    no filtering (the frozen E0-E2 baseline and the default for research benchmarks)
//   slurs  drop every pool line and phrase that contains a term from SLUR_TERMS
//
// SLUR_TERMS is the small lexicon measured in docs/CORPUS-ACQUISITION.md 5.2 (n-word variants,
// "darky", "coon", "pickaninny"). It is a narrow floor, not a complete content policy.
export const SLUR_TERMS = /\b(nigg(?:a|as|az|er|ers|ah|uh|ahs)|darkies|darky|darkey|darkeys|coons?|pickaninn(?:y|ies))\b/i;

export const CONTENT_POLICIES = { off: null, slurs: SLUR_TERMS };

export function contentPolicy(name = 'off') {
    if (!(name in CONTENT_POLICIES)) throw new Error(`Unknown content policy "${name}" (expected ${Object.keys(CONTENT_POLICIES).join(', ')})`);
    return CONTENT_POLICIES[name];
}

/** A pool view without lines and phrases that match the policy. Returns the same pool for "off". */
export function filterPool(pool, name = 'off') {
    const re = contentPolicy(name);
    if (!re) return pool;
    const keep = (x) => !re.test(x.text);
    const bucket = (list) => {
        const m = new Map();
        for (const x of list) {
            const v = x.endInfo.syllables[x.endInfo.lastStressed]?.vowel || 'AH';
            if (!m.has(v)) m.set(v, []);
            m.get(v).push(x);
        }
        return m;
    };
    const lines = pool.lines.filter(keep);
    const phrases = pool.phrases.filter(keep);
    return { ...pool, lines, phrases, byVowel: bucket(phrases), linesByVowel: bucket(lines), content_policy: name, content_removed: { lines: pool.lines.length - lines.length, phrases: pool.phrases.length - phrases.length } };
}

/** True when the text contains a term the policy blocks (used as an output check). */
export function violatesPolicy(text, name = 'off') {
    const re = contentPolicy(name);
    return Boolean(re && re.test(String(text)));
}
