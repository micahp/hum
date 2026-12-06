// Layer 1 — phonetics: pronunciation, syllables and stress.
//
// Pronunciations come from the CMU Pronouncing Dictionary (134k words, ARPAbet).
// Words it doesn't know (slang, dropped g's, inflections, coinages) go through
// three fallbacks, in order of confidence:
//   1. a small table of common lyric slang,
//   2. morphology: strip a suffix, look up the stem, re-attach the suffix's phones,
//   3. letter-to-sound rules (low confidence; flagged as `source: 'g2p'`).
import { dictionary as CMU } from 'cmu-pronouncing-dictionary';
import subtlex from 'subtlex-word-frequencies/index.json' with { type: 'json' };

export const VOWELS = new Set(['AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW']);
export const isVowel = (p) => VOWELS.has(p.replace(/\d$/, ''));
const base = (p) => p.replace(/\d$/, '');

// Word frequency rank from SUBTLEX-US (spoken English from film subtitles), 1 = most common.
const RANK = new Map();
subtlex.forEach(({ word }, i) => {
    const w = word.toLowerCase();
    if (!RANK.has(w)) RANK.set(w, i + 1);
});
export const frequencyRank = (word) => RANK.get(word.toLowerCase()) ?? Infinity;

// Function words carry little stress in sung lines and rarely anchor a rhyme mid-line.
export const FUNCTION_WORDS = new Set(`a an the and or but nor so yet for of to in on at by with from up as into onto over
    i me my mine you your yours he him his she her hers it its we us our they them their this that these those
    is am are was were be been being do does did have has had will would shall should can could may might must
    not no if then than there here what when where who whom which why how all some any each just too very
    oh ooh ah yeah uh la na hey`.split(/\s+/));

// Lyric slang CMUdict lacks. ARPAbet with stress digits.
const SLANG = {
    finna: 'F IH1 N AH0', tryna: 'T R AY1 N AH0', gon: 'G AA1 N', lil: 'L IH1 L', shawty: 'SH AO1 T IY0',
    bae: 'B EY1', opps: 'AA1 P S', ima: 'AY1 M AH0', imma: 'IH1 M AH0', yall: 'Y AO1 L', aint: 'EY1 N T',
    ya: 'Y AH0', cuz: 'K AH1 Z', coz: 'K AH1 Z', bout: 'B AW1 T', til: 'T IH1 L', em: 'AH0 M',
    tho: 'DH OW1', thru: 'TH R UW1', nah: 'N AA1', yuh: 'Y AH1', skrrt: 'S K ER1 T', lowkey: 'L OW1 K IY2',
    highkey: 'HH AY1 K IY2', vibe: 'V AY1 B', vibes: 'V AY1 B Z', flexin: 'F L EH1 K S IH0 N', drip: 'D R IH1 P',
    homie: 'HH OW1 M IY0', homies: 'HH OW1 M IY0 Z', sus: 'S AH1 S', lit: 'L IH1 T', fam: 'F AE1 M',
    bruh: 'B R AH1', bro: 'B R OW1', ok: 'OW2 K EY1', okay: 'OW2 K EY1', woah: 'W OW1', whoa: 'W OW1',
};

function lookup(word) {
    const out = [];
    if (CMU[word]) out.push(CMU[word]);
    for (let i = 2; CMU[`${word}(${i})`]; i++) out.push(CMU[`${word}(${i})`]);
    return out.map((s) => s.split(' '));
}

// Suffixes tried by the morphology fallback. `phones` may depend on the stem's last phone.
const SUFFIXES = [
    { re: /in'?$/, add: 'g', fix: (p) => (p.at(-1) === 'NG' ? [...p.slice(0, -1), 'N'] : p) },  // drippin' -> dripping, NG->N
    { re: /'s$/, phones: (last) => (['S', 'Z', 'SH', 'ZH', 'CH', 'JH'].includes(last) ? ['IH0', 'Z'] : ['P', 'T', 'K', 'F', 'TH'].includes(last) ? ['S'] : ['Z']) },
    { re: /ies$/, cands: (w) => [[`${w.slice(0, -3)}y`, ['Z']], [w.slice(0, -3), ['IY0', 'Z']]] },
    { re: /es$/, phones: (last) => (['S', 'Z', 'SH', 'ZH', 'CH', 'JH'].includes(last) ? ['IH0', 'Z'] : ['Z']) },
    { re: /s$/, phones: (last) => (['P', 'T', 'K', 'F', 'TH'].includes(last) ? ['S'] : ['Z']) },
    { re: /ied$/, cands: (w) => [[`${w.slice(0, -3)}y`, ['D']], [w.slice(0, -3), ['IY0', 'D']]] },
    { re: /ed$/, phones: (last) => (['T', 'D'].includes(last) ? ['IH0', 'D'] : ['P', 'K', 'F', 'S', 'SH', 'CH', 'TH'].includes(last) ? ['T'] : ['D']) },
    { re: /ing$/, phones: () => ['IH0', 'NG'] },
    { re: /in$/, phones: () => ['IH0', 'N'] },
    { re: /er$/, phones: () => ['ER0'] },
    { re: /est$/, phones: () => ['AH0', 'S', 'T'] },
    { re: /ly$/, phones: () => ['L', 'IY0'] },
    { re: /ness$/, phones: () => ['N', 'AH0', 'S'] },
    { re: /less$/, phones: () => ['L', 'AH0', 'S'] },
    { re: /y$/, phones: () => ['IY0'] },
];

function morphology(word) {
    for (const s of SUFFIXES) {
        if (!s.re.test(word) || word.length < 4) continue;
        if (s.add) {
            const full = word.replace(/'$/, '') + s.add;
            const hit = lookup(full)[0];
            if (hit) return s.fix(hit);
            continue;
        }
        if (s.cands) {
            for (const [stem, extra] of s.cands(word)) {
                const hit = lookup(stem)[0] || (SLANG[stem] && SLANG[stem].split(' '));
                if (hit) return [...hit, ...extra];
            }
            continue;
        }
        const stripped = word.replace(s.re, '');
        const candidates = [stripped, `${stripped}e`];
        // doubled final consonant: "grabbed" -> "grab"
        if (/(.)\1$/.test(stripped)) candidates.push(stripped.slice(0, -1));
        for (const stem of candidates) {
            const hit = lookup(stem)[0] || (SLANG[stem] && SLANG[stem].split(' '));
            if (hit) return [...hit, ...s.phones(hit.at(-1))];
        }
    }
    return null;
}

// ---------- Letter-to-sound fallback ----------

const G2P = [
    ['tion', 'SH AH0 N'], ['sion', 'ZH AH0 N'], ['ture', 'CH ER0'], ['eigh', 'EY'], ['igh', 'AY'], ['ough', 'OW'],
    ['augh', 'AO'], ['tch', 'CH'], ['dge', 'JH'], ['sch', 'S K'],
    ['ee', 'IY'], ['ea', 'IY'], ['oo', 'UW'], ['ou', 'AW'], ['ow', 'OW'], ['oi', 'OY'], ['oy', 'OY'],
    ['ai', 'EY'], ['ay', 'EY'], ['au', 'AO'], ['aw', 'AO'], ['ie', 'IY'], ['ue', 'UW'], ['ew', 'UW'],
    ['ey', 'IY'], ['oa', 'OW'],
    ['ar', 'AA R'], ['er', 'ER'], ['ir', 'ER'], ['ur', 'ER'], ['or', 'AO R'],
    ['ch', 'CH'], ['sh', 'SH'], ['th', 'TH'], ['ph', 'F'], ['wh', 'W'], ['ck', 'K'], ['ng', 'NG'], ['qu', 'K W'],
    ['kn', 'N'], ['wr', 'R'], ['gh', 'G'],
    ['a', 'AE'], ['e', 'EH'], ['i', 'IH'], ['o', 'AA'], ['u', 'AH'],
    ['b', 'B'], ['c', 'K'], ['d', 'D'], ['f', 'F'], ['g', 'G'], ['h', 'HH'], ['j', 'JH'], ['k', 'K'], ['l', 'L'],
    ['m', 'M'], ['n', 'N'], ['p', 'P'], ['r', 'R'], ['s', 'S'], ['t', 'T'], ['v', 'V'], ['w', 'W'], ['x', 'K S'],
    ['z', 'Z'],
];
const MAGIC_E = { a: 'EY', e: 'IY', i: 'AY', o: 'OW', u: 'UW' };

export function letterToSound(word) {
    let w = word.toLowerCase().replace(/[^a-z]/g, '');
    const out = [];
    // Magic e: "vibe" -> AY, "flake" -> EY
    let magic = null;
    const m = w.match(/([aeiou])([^aeiouy]{1,2})e$/);
    if (m && w.length > 3) {
        magic = { at: w.length - m[0].length, vowel: MAGIC_E[m[1]] };
        w = w.slice(0, -1);
    }
    for (let i = 0; i < w.length;) {
        if (magic && i === magic.at) {
            out.push(magic.vowel);
            i++;
            continue;
        }
        if (w[i] === 'y') {
            out.push(i === 0 ? 'Y' : i === w.length - 1 ? (out.filter(isVowel).length ? 'IY' : 'AY') : 'IH');
            i++;
            continue;
        }
        if (w[i] === 'c' && /[eiy]/.test(w[i + 1] || '')) { out.push('S'); i++; continue; }
        if (i > 0 && w[i] === w[i - 1] && !/[aeiou]/.test(w[i])) { i++; continue; } // doubled consonant
        if (w[i] === 'e' && i === w.length - 1 && out.some(isVowel)) { i++; continue; } // silent final e
        const rule = G2P.find(([g]) => w.startsWith(g, i));
        if (!rule) { i++; continue; }
        out.push(...rule[1].split(' '));
        i += rule[0].length;
    }
    // Stress: primary on the first vowel, or the second for common unstressed prefixes.
    const vowelIdx = out.map((p, i) => (isVowel(p) ? i : -1)).filter((i) => i >= 0);
    const primary = /^(re|de|be|a|con|com|pre|un)[^aeiou]/.test(word) && vowelIdx.length > 1 ? 1 : 0;
    return out.map((p, i) => (isVowel(p) ? `${base(p)}${vowelIdx.indexOf(i) === primary ? 1 : 0}` : p));
}

// ---------- Public API ----------

export function normalizeWord(raw) {
    return raw.toLowerCase().replace(/[’‘]/g, "'").replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '').replace(/^'+(?!(bout|cause|til|em|round)$)/, '');
}

const cache = new Map();

/**
 * @returns {{ word: string, phones: string[], variants: string[][], source: 'cmu'|'slang'|'morph'|'g2p' } | null}
 */
export function pronounce(raw) {
    const word = normalizeWord(raw);
    if (!word || !/[a-z]/.test(word)) return null;
    if (cache.has(word)) return cache.get(word);
    let result;
    const hits = lookup(word);
    if (hits.length) result = { word, phones: hits[0], variants: hits, source: 'cmu' };
    else {
        const bare = word.replace(/'/g, '');
        const slang = SLANG[bare] || SLANG[word];
        const alt = lookup(bare);
        if (slang) result = { word, phones: slang.split(' '), variants: [slang.split(' ')], source: 'slang' };
        else if (alt.length) result = { word, phones: alt[0], variants: alt, source: 'cmu' };
        else {
            const morph = morphology(word);
            if (morph) result = { word, phones: morph, variants: [morph], source: 'morph' };
            else {
                const g = letterToSound(word);
                result = g.some(isVowel) ? { word, phones: g, variants: [g], source: 'g2p' } : null;
            }
        }
    }
    if (cache.size > 50000) cache.clear();
    cache.set(word, result);
    return result;
}

const LEGAL_ONSETS = new Set(['P R', 'P L', 'B R', 'B L', 'T R', 'T W', 'D R', 'D W', 'K R', 'K L', 'K W', 'G R', 'G L', 'F R', 'F L',
    'TH R', 'SH R', 'S P', 'S T', 'S K', 'S M', 'S N', 'S L', 'S W', 'S P R', 'S T R', 'S K R', 'S P L', 'S K W', 'P Y', 'B Y', 'K Y',
    'F Y', 'M Y', 'V Y', 'HH Y', 'N Y', 'L Y']);

/**
 * Splits phones into syllables (maximal onset). Each syllable:
 *   { onset: string[], vowel: 'IH', stress: 0|1|2, coda: string[] }
 * plus `tail`: the consonants after the vowel up to the next vowel (what matters for rhyme).
 */
export function syllabify(phones) {
    const vowelAt = phones.map((p, i) => (isVowel(p) ? i : -1)).filter((i) => i >= 0);
    if (!vowelAt.length) return [];
    const syllables = vowelAt.map((vi) => ({ onset: [], vowel: base(phones[vi]), stress: Number(phones[vi].slice(-1)) || 0, coda: [], tail: [] }));
    syllables[0].onset = phones.slice(0, vowelAt[0]);
    for (let k = 0; k < vowelAt.length; k++) {
        const end = k + 1 < vowelAt.length ? vowelAt[k + 1] : phones.length;
        const between = phones.slice(vowelAt[k] + 1, end);
        syllables[k].tail = between;
        if (k + 1 === vowelAt.length) {
            syllables[k].coda = between;
        } else {
            // Give the next syllable the longest legal onset.
            let split = between.length;
            for (let s = 0; s <= between.length; s++) {
                const onset = between.slice(s);
                if (onset.length <= 1 || LEGAL_ONSETS.has(onset.join(' '))) { split = s; break; }
            }
            syllables[k].coda = between.slice(0, split);
            syllables[k + 1].onset = between.slice(split);
        }
    }
    return syllables;
}

/** Full phonetic record for a word token. */
export function wordInfo(raw) {
    const p = pronounce(raw);
    if (!p) return null;
    const syllables = syllabify(p.phones);
    const isFunction = FUNCTION_WORDS.has(p.word.replace(/'.*$/, '')) && (syllables.length === 1 || ['into', 'onto'].includes(p.word));
    let lastStressed = -1;
    syllables.forEach((s, i) => { if (s.stress === 1) lastStressed = i; });
    if (lastStressed < 0) syllables.forEach((s, i) => { if (s.stress === 2) lastStressed = i; });
    if (lastStressed < 0) lastStressed = syllables.length - 1;
    return {
        word: p.word,
        phones: p.phones,
        variants: p.variants,
        source: p.source,
        syllables,
        lastStressed,
        isFunction,
        rank: frequencyRank(p.word),
    };
}

/** Stress string for a word: '/' primary, '\\' secondary, 'x' unstressed. One-syllable function words are 'x'. */
export function stressPattern(info) {
    if (info.isFunction) return 'x';
    if (info.syllables.length === 1) return '/';
    return info.syllables.map((s) => (s.stress === 1 ? '/' : s.stress === 2 ? '\\' : 'x')).join('');
}

export { CMU as cmuDictionary };
