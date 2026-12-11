// English inflection for the realizer: WordNet 3.0 exception lists for irregular forms, then
// regular spelling rules. No hand-written irregular table. Works without WordNet (rules only),
// which is what the legacy realizer in lyrics/concept.js effectively had.
import { wordInfo } from './phonetics.js';

const VOW = /[aeiou]/;
// CVC doubling for one-syllable stems and stressed final syllables (stop -> stopped, begin -> beginning).
function doubles(v) {
    if (!/[^aeiou][aeiou][bdgklmnprt]$/.test(v) || /(w|x|y)$/.test(v)) return false;
    const info = wordInfo(v);
    if (!info) return v.length <= 4;
    return info.syllables.length === 1 || info.syllables.at(-1).stress === 1;
}

export function makeMorph(wn = null) {
    const exc = (base, pos) => (wn?.exc[pos].get(base) || []);
    // WordNet lists past and participle together, unordered. The participle is the form in -en/-n/-ne
    // or with u (begun, sung, gone, done); the past is any other form. One form = both (sold, left).
    const isPart = (f) => /(en|wn|ne|un|ung|unk|ust)$/.test(f) || /^(done|gone|been|seen|lain)$/.test(f);
    const irregularPast = (v) => {
        const forms = exc(v, 'verb').filter((f) => !/ing$/.test(f) && !(/s$/.test(f) && !/ss$/.test(f)));
        if (!forms.length) return null;
        const part = forms.find(isPart);
        const past = forms.find((f) => !isPart(f));
        return { past: past || forms[0], part: part || past || forms[0] };
    };
    const regularEd = (v) => (/e$/.test(v) ? `${v}d` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ied` : doubles(v) ? `${v}${v.at(-1)}ed` : `${v}ed`);
    return {
        past: (v) => irregularPast(v)?.past || regularEd(v),
        participle: (v) => irregularPast(v)?.part || regularEd(v),
        s3: (v) => (v === 'be' ? 'is' : v === 'have' ? 'has' : v === 'do' ? 'does' : v === 'go' ? 'goes' : /(s|sh|ch|x|z)$/.test(v) ? `${v}es` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ies` : /[^aeiou]o$/.test(v) ? `${v}es` : `${v}s`),
        gerund: (v) => (/ie$/.test(v) ? `${v.slice(0, -2)}ying` : /[^aeiou]e$/.test(v) && v !== 'be' ? `${v.slice(0, -1)}ing` : doubles(v) ? `${v}${v.at(-1)}ing` : `${v}ing`),
        /** plural noun? WordNet noun exceptions first (children, mice), then -s that is not -ss/-us/-is */
        isPlural(n) {
            const w = String(n).toLowerCase().split(' ').at(-1);
            if (/^(people|police|cattle|data)$/.test(w)) return true;
            if (wn) { for (const [base, forms] of wn.exc.noun) if (forms.includes(w) && base !== w) return true; }
            if (/(ss|us|is|ics|news|chairs)$/.test(w) && !/chairs$/.test(w)) return false;
            if (wn && /s$/.test(w) && wn.has(w.replace(/s$/, ''), 'noun') && !wn.has(w, 'noun')) return true;
            return /[^su]s$/.test(w);
        },
        /** a / an / none: none for plurals, mass nouns, proper names and already-determined phrases */
        article(np, { mass = false } = {}) {
            const s = String(np).trim();
            if (/^(the|a|an|my|your|his|her|their|our|its|this|that|these|those|every|each|some|no)\b/i.test(s) || /^[A-Z]/.test(s) || mass || this.isMass(s)) return s;
            if (this.isPlural(s)) return s;
            const first = s.split(' ')[0];
            const info = wordInfo(first);
            const vowelSound = info ? /^(AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)/.test(info.phones[0]) : VOW.test(first[0]);
            return `${vowelSound ? 'an' : 'a'} ${s}`;
        },
        /** Mass or abstract use: first WordNet sense is not a countable concrete kind (grief, archaeology, compound interest). */
        isMass(np) {
            if (!wn) return false;
            const syn = wn.synsets(np, 'noun')[0] || wn.synsets(String(np).split(' ').at(-1), 'noun')[0];
            return Boolean(syn && /noun\.(cognition|feeling|state|attribute|possession|process|phenomenon|substance|communication|act|event)$/.test(syn.lex));
        },
        /** grammatical head of a noun phrase: the noun before "of"/a preposition, else the last word */
        head(np) {
            const w = String(np).toLowerCase().split(/\s+/);
            const i = w.findIndex((x) => /^(of|in|on|at|from|with|for)$/.test(x));
            return i > 0 ? w[i - 1] : w.at(-1);
        },
        be(subject) { return /^(i)$/i.test(subject) ? 'am' : /^(you|we|they)$/i.test(subject) || this.isPlural(this.head(subject)) ? 'are' : 'is'; },
    };
}
