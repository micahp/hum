// Comparison frames: BOTH operands of a comparison, not only a metaphor anchor.
//
//   { kind, tenor, vehicle, ground, ground_implied, target_domain, source_domain, mapping,
//     conventional, cultural_referent, negated, construction, line }
//
// kind: literal_comparison | simile | metaphor | extended_metaphor | cultural_reference | nonsensical
// Constructions found by rules over the referential tokenizer/tagger (no parser, no LLM):
//   like      X ... (VERB|ADJ)? like (DET)* Y            "my pride is heavy like an anchor"
//   as-as     X ... as ADJ as (DET)* Y                   "she is cold as stone"
//   than      X ... ADJ-er than (DET)* Y                 "my brother is taller than my dad"
//   copula    X (is|was|'s|ain't ...) (DET|ADJ)* Y       "my heart is a jukebox"
//   genitive  the Y of (POSS|DET)* X  (Y a vehicle, X a tenor)   "the river of time"
//   verbal    X VERB  (X a tenor domain, VERB a source verb)      "grief chewed the week"
// Classification uses lyrics/mappings.js (hand inventory). Literal vs figurative = whether tenor
// and vehicle belong to the same kind of thing. Nonsensical = cross-domain, no stated ground, no
// conventional mapping and a vehicle with no known traits: a weak rule, measured in bench/figurative.
import { tokenize, tagTokens, HAND_LEXICON } from './referential.js';
import { frequencyRank } from './phonetics.js';
import {
    targetDomain, sourceDomain, conventionalMapping, VEHICLE_TRAITS, CULTURAL_REFERENTS, SOURCE_OF,
} from './mappings.js';

export const COMPARISON_VERSION = '1.1.0';

// Optional WordNet noun supersenses (Map word -> {WN_noun.x: p}); passed in, never read here.
const topSense = (ss, w) => {
    const d = ss?.get(String(w).split(' ').at(-1));
    if (!d) return null;
    return Object.entries(d).sort((a, b) => b[1] - a[1])[0][0].replace('WN_noun.', '');
};
const SENSE_TARGET = { feeling: 'EMOTION', time: 'TIME', cognition: 'MIND', communication: 'WORDS', person: 'PERSON', location: 'CITY', possession: 'WEALTH', body: 'BODY', state: 'EMOTION' };
const SENSE_SOURCE = { food: 'FOOD', animal: 'ANIMAL', plant: 'PLANT', person: 'PERSON', location: 'PLACE', body: 'BODY_PART', phenomenon: 'WEATHER', object: 'STONE' };
const LITERAL_SENSES = new Set(['person', 'time', 'location', 'animal', 'food']);
const COLOR_OR_CALENDAR = /^(red|blue|green|purple|yellow|orange|pink|violet|beige|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays)$/;

const BE = new Set(['is', 'am', 'are', 'was', 'were', 'be', 'been', "ain't", 'aint']);
const NOMINAL = new Set(['NOUN', 'PROPN']);
const SKIP_IN_NP = new Set(['DET', 'POSS', 'MOD', 'ADJ', 'NUM', 'ADVF', 'ADV']);
const PRON_TENOR = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us', 'them', 'this', 'that']);
const PERSON_PRON = new Set(['i', 'you', 'he', 'she', 'we', 'they', 'me', 'him', 'her', 'us', 'them']);
const CALENDAR = new Set('monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december christmas easter'.split(' '));
const VERBISH = new Set('feel look sound seem move walk talk run shine smell taste act dance ride roll hit flow glow burn fall rise hang sit stand sing cry breathe hold spin'.split(' '));
const PRIORITY = { like: 0, 'as-as': 0, than: 0, genitive: 1, copula: 2, verbal: 3 };

// Verbs whose literal subject is concrete; with an abstract tenor as subject they map a source domain.
const VERB_SOURCE = new Map(Object.entries({
    chew: 'FOOD', swallow: 'FOOD', feast: 'FOOD', devour: 'ANIMAL', bite: 'ANIMAL', roar: 'ANIMAL', howl: 'ANIMAL', prowl: 'ANIMAL',
    burn: 'FIRE', ignite: 'FIRE', smolder: 'FIRE', blaze: 'FIRE', drown: 'WATER', flood: 'WATER', flow: 'WATER', pour: 'WATER',
    bloom: 'PLANT', blossom: 'PLANT', root: 'PLANT', wilt: 'PLANT', sprout: 'PLANT', weigh: 'BURDEN', crush: 'BURDEN', anchor: 'BURDEN',
    chain: 'CONFINEMENT', cage: 'CONFINEMENT', lock: 'CONFINEMENT', trap: 'CONFINEMENT', shine: 'LIGHT', glow: 'LIGHT',
    thunder: 'WEATHER', storm: 'WEATHER', rain: 'WEATHER', cut: 'WEAPON', stab: 'WEAPON', shoot: 'WEAPON', knock: 'BUILDING',
    sing: 'MUSIC', hum: 'MUSIC', whisper: 'PERSON', walk: 'PERSON', sleep: 'PERSON', breathe: 'PERSON', raise: 'PERSON', call: 'PERSON',
}));

// "taller" -> tall, "bigger" -> big, "happier" -> happy: try each and keep the most frequent word.
const comparativeBase = (w) => {
    const c = [w.replace(/ier$/, 'y'), w.replace(/er$/, ''), w.replace(/(\w)\1er$/, '$1'), w.replace(/r$/, '')].filter((x) => x !== w);
    return c.sort((a, b) => frequencyRank(a) - frequencyRank(b))[0] || w;
};

function tagLine(line, lexicon) {
    return tagTokens(tokenize(line), lexicon);
}

/** Head of the noun phrase starting at i: skip determiners/modifiers, then take NOUN/PROPN run. */
function npAfter(toks, i) {
    let j = i;
    const mods = [];
    while (j < toks.length && (SKIP_IN_NP.has(toks[j].tag) || (toks[j].tag === 'VERB' && /ing$|ed$/.test(toks[j].lower) && NOMINAL.has(toks[j + 1]?.tag)))) {
        if (toks[j].tag === 'ADJ' || toks[j].tag === 'MOD' || toks[j].tag === 'VERB') mods.push(toks[j].lemma);
        j++;
    }
    if (j >= toks.length) return null;
    if (toks[j].tag === 'PRON' && PRON_TENOR.has(toks[j].lower)) return { head: toks[j].lower, tok: toks[j], start: j, end: j, mods, pron: true };
    if (!NOMINAL.has(toks[j].tag)) {
        // an unknown word in noun position (tagger default) still counts as a noun head, and so does
        // any open-class word right after a determiner ("a pickup with ...")
        const afterDet = j > i && ['DET', 'POSS'].includes(toks[j - 1]?.tag) && ['VERB', 'ADJ', 'MOD', 'ADV'].includes(toks[j].tag);
        if (toks[j].tag === 'X' || toks[j].tag === undefined || afterDet) return { head: toks[j].lemma || toks[j].lower, tok: toks[j], start: j, end: j, mods };
        return null;
    }
    let k = j;
    if (toks[j].tag === 'PROPN') while (toks[k + 1]?.tag === 'PROPN') k++;
    else while (NOMINAL.has(toks[k + 1]?.tag) && toks[k + 1].tag === 'NOUN') k++;
    const head = toks[j].tag === 'PROPN' ? toks.slice(j, k + 1).map((t) => t.lower).join(' ') : toks[k].lemma;
    return { head, tok: toks[k], start: j, end: k, mods, propn: toks[j].tag === 'PROPN' };
}

/** Nearest tenor to the left of i: NOUN/PROPN or a pronoun, skipping verbs/adjectives/adverbs/aux. */
function tenorBefore(toks, i) {
    let skippedVerb = false;
    for (let j = i - 1; j >= 0; j--) {
        const t = toks[j];
        if (t.tag === 'PUNCT' || t.tag === 'CONJ') {
            if (j < i - 1) return null;
            continue;
        }
        if (t.contraction) {
            const m = t.lower.match(/^(\w+)['’](s|re|m)$/);
            if (m) return { head: m[1], tok: t, start: j, end: j, pron: PRON_TENOR.has(m[1]) };
        }
        // "Houston feels like ...": a 3sg verb mis-tagged as a noun right after the subject
        if (t.tag === 'NOUN' && /s$/.test(t.lower) && j > 0 && (VERBISH.has(t.lower.replace(/e?s$/, '')) || VERBISH.has(t.lower.replace(/s$/, '')) || HAND_LEXICON.canBeVerb(t.lower.replace(/s$/, '')))) { skippedVerb = true; continue; }
        // a capitalized word tagged as a modifier is a proper-noun subject ("Houston feels ..."):
        // mid-line always; line-initial only when the next word was read as its verb
        if (t.tag === 'MOD' && /^[A-Z]/.test(t.text) && (j > 0 || skippedVerb)) return { head: t.lower, tok: t, start: j, end: j, propn: true };
        if (NOMINAL.has(t.tag)) {
            let s = j;
            if (t.tag === 'PROPN') while (toks[s - 1]?.tag === 'PROPN') s--;
            // an object ("I want the ball like ...", "to Dallas") is not the tenor: keep looking left
            let k = s - 1;
            while (k >= 0 && ['DET', 'POSS', 'MOD', 'ADJ', 'NUM'].includes(toks[k].tag)) k--;
            if (k >= 0 && (toks[k].tag === 'VERB' || (toks[k].tag === 'PREP' && toks[k].lower !== 'of'))) { j = k; continue; }
            // object of a preposition is not the tenor: "I move like Hakeem in the post" handled by order
            const head = t.tag === 'PROPN' ? toks.slice(s, j + 1).map((x) => x.lower).join(' ') : t.lemma;
            return { head, tok: t, start: s, end: j, propn: t.tag === 'PROPN' };
        }
        if (t.tag === 'PRON' && PRON_TENOR.has(t.lower)) return { head: t.lower, tok: t, start: j, end: j, pron: true };
    }
    return null;
}

function nounTypeOf(np, lexicon) {
    if (!np) return null;
    if (np.pron) return PERSON_PRON.has(np.head) ? 'PERSON' : null;
    return lexicon.nounType(np.head) || null;
}

const SAME_KIND = [
    ['CITY', 'PLACE'], ['HOME', 'PLACE'], ['HOME', 'BUILDING'], ['FAMILY', 'PERSON'], ['FRIENDSHIP', 'PERSON'], ['PERSON', 'PERSON'],
    ['CITY', 'CITY'], ['TIME', 'TIME'], ['MUSIC', 'MUSIC'], ['WEALTH', 'METAL'],
];

/** Classify one comparison candidate into a frame. */
function frame({ tenor, vehicle, ground = null, construction, negated = false, line = 0, complement = null }, lexicon, ss) {
    const tType = nounTypeOf(tenor, lexicon);
    const vType = nounTypeOf(vehicle, lexicon);
    const tSense = tenor.pron ? (PERSON_PRON.has(tenor.head) ? 'person' : null) : topSense(ss, tenor.head);
    const vSense = construction === 'verbal' ? null : topSense(ss, vehicle.head);
    const tDom = tenor.pron ? (PERSON_PRON.has(tenor.head) ? 'PERSON' : null) : (targetDomain(tenor.head, tType) || SENSE_TARGET[tSense] || null);
    let vDom = construction === 'verbal' ? VERB_SOURCE.get(vehicle.head) || null : (sourceDomain(vehicle.head, vType) || SENSE_SOURCE[vSense] || null);
    // a vehicle that is itself a tenor-domain word ("my dad") belongs to that kind of thing
    const vAsTarget = vehicle.pron ? 'PERSON' : targetDomain(vehicle.head, vType);
    const cultural = CULTURAL_REFERENTS[vehicle.head] || (vehicle.propn && !['PLACE', 'TIME'].includes(vType) && !vAsTarget && !CALENDAR.has(vehicle.head) ? { trait: null, domain: 'CULTURAL_FIGURE' } : null);

    let kind;
    const sameKind = (a, b) => a && b && (a === b || SAME_KIND.some(([x, y]) => (x === a && y === b) || (x === b && y === a)));
    if (tenor.head === vehicle.head) kind = 'literal_comparison';
    else if (cultural && !(vehicle.propn && (vAsTarget === 'CITY' || vType === 'PLACE') && sameKind(tDom, 'CITY'))) kind = 'cultural_reference';
    else if (sameKind(tDom, vAsTarget) || sameKind(tDom, vDom) || (tType && vType && tType === vType && tType !== 'ABSTRACT')
        || (tSense && tSense === vSense && LITERAL_SENSES.has(tSense))) kind = 'literal_comparison';
    else if (construction === 'than') kind = 'literal_comparison';
    else {
        kind = construction === 'like' || construction === 'as-as' ? 'simile' : 'metaphor';
        // Nonsense needs POSITIVE evidence of incongruity, not just an unknown vehicle: no stated
        // ground, no conventional mapping, no known vehicle trait, AND a vehicle phrase that mixes in
        // a colour/calendar word or a complement noun of a different sense ("a violin of gravel Thursdays").
        const traits = VEHICLE_TRAITS[vehicle.head];
        const conv = tDom && vDom ? conventionalMapping(tDom, vDom) : null;
        const cSense = complement ? topSense(ss, complement.head) : null;
        const clash = (vehicle.mods || []).some((m) => COLOR_OR_CALENDAR.test(m))
            || (complement && (COLOR_OR_CALENDAR.test(complement.head) || (complement.mods || []).some((m) => COLOR_OR_CALENDAR.test(m))
                || (cSense && vSense && cSense !== vSense && !['location', 'time'].includes(cSense))));
        if (!ground && !conv && !traits && clash) kind = 'nonsensical';
    }
    if (cultural && kind === 'cultural_reference') vDom = 'CULTURAL_FIGURE';
    const conv = tDom && vDom ? conventionalMapping(tDom, vDom) : null;
    const implied = kind === 'nonsensical' || ground ? null
        : (cultural?.trait || conv?.grounds?.[0] || VEHICLE_TRAITS[vehicle.head]?.[0] || null);
    return {
        kind,
        tenor: tenor.head,
        vehicle: vehicle.head,
        ground: ground || null,
        ground_implied: implied,
        target_domain: tDom,
        source_domain: kind === 'literal_comparison' ? (vAsTarget || vDom) : vDom,
        mapping: tDom && vDom && kind !== 'literal_comparison' ? `${tDom} IS ${vDom}` : null,
        conventional: Boolean(conv),
        cultural_referent: kind === 'cultural_reference' ? `${vehicle.head}${cultural?.trait ? `: ${cultural.trait}` : ''}` : null,
        negated,
        construction,
        line,
    };
}

const complementAfter = (toks, v) => (v && ['of', 'in', 'to', 'through', 'on', 'with'].includes(toks[v.end + 1]?.lower) ? npAfter(toks, v.end + 2) : null);

function candidatesInLine(toks, line, lexicon, ss) {
    const out = [];
    // "holding on to you like a rope": "like" after an object pronoun is a preposition
    for (let i = 1; i < toks.length; i++) {
        if (toks[i].lower === 'like' && toks[i].tag === 'VERB' && toks[i - 1].tag === 'PRON' && ['PREP', 'VERB'].includes(toks[i - 2]?.tag)) toks[i] = { ...toks[i], tag: 'PREP' };
    }
    for (let i = 0; i < toks.length; i++) {
        const t = toks[i];
        const negated = toks.slice(Math.max(0, i - 3), i).some((x) => /^(not|never|ain't|aint|isn't|wasn't|no)$/.test(x.lower) || /n't$/.test(x.lower));
        // like Y (preposition reading only)
        if (t.lower === 'like' && t.tag === 'PREP') {
            const v = npAfter(toks, i + 1);
            const prev = toks[i - 1];
            const ground = prev && (prev.tag === 'ADJ' || prev.tag === 'VERB' || prev.tag === 'MOD') && !BE.has(prev.lower) ? prev.lemma : null;
            const ten = tenorBefore(toks, i);
            if (v && ten) out.push({ tenor: ten, vehicle: v, ground, construction: 'like', negated, line, complement: complementAfter(toks, v) });
        }
        // bare "come fast as a freight train": ADJ/ADV as DET Y with no leading "as"
        if (t.lower === 'as' && i > 0 && ['ADJ', 'ADV', 'MOD'].includes(toks[i - 1].tag) && toks[i - 2]?.lower !== 'as' && ['DET', 'POSS'].includes(toks[i + 1]?.tag)) {
            const v = npAfter(toks, i + 1);
            const ten = tenorBefore(toks, i - 1);
            if (v && ten) out.push({ tenor: ten, vehicle: v, ground: toks[i - 1].lemma, construction: 'as-as', negated, line, complement: complementAfter(toks, v) });
        }
        // as ADJ as Y ("As long as you're home" is a conjunction: the vehicle must be a noun phrase)
        if (t.lower === 'as' && toks[i + 2]?.lower === 'as' && !['PRON', 'AUX'].includes(toks[i + 3]?.tag) && !toks[i + 3]?.contraction) {
            const v = npAfter(toks, i + 3);
            const ten = tenorBefore(toks, i);
            if (v && ten) out.push({ tenor: ten, vehicle: v, ground: toks[i + 1].lemma, construction: 'as-as', negated, line, complement: complementAfter(toks, v) });
        }
        // ADJ-er than Y / more ADJ than Y
        if (t.lower === 'than' && i > 0) {
            const v = npAfter(toks, i + 1);
            const adj = toks[i - 1];
            const ten = tenorBefore(toks, toks[i - 2]?.lower === 'more' ? i - 2 : i - 1);
            if (v && ten && adj) out.push({ tenor: ten, vehicle: v, ground: comparativeBase(adj.lower), construction: 'than', negated, line });
        }
        // X be Y (also contraction "she's a hurricane")
        // "Poverty's a coat": a noun with the 's flag followed by a determiner is a copula, not a possessive
        const nounIs = NOMINAL.has(t.tag) && t.poss && ['DET'].includes(toks[i + 1]?.tag) && /^(a|an)$/.test(toks[i + 1].lower);
        if (nounIs) {
            const v = npAfter(toks, i + 1);
            const ten = { head: t.tag === 'PROPN' ? t.lower : t.lemma, tok: t, start: i, end: i, propn: t.tag === 'PROPN' };
            if (v) out.push({ tenor: ten, vehicle: v, ground: null, construction: 'copula', negated, line, complement: complementAfter(toks, v) });
        }
        const isBe = (t.tag === 'AUX' && BE.has(t.lower)) || (t.contraction && /['’](s|re|m)$/.test(t.lower) && PRON_TENOR.has(t.lower.split(/['’]/)[0]));
        if (isBe && toks[i + 1]?.lower !== 'like' && !(toks[i + 1]?.lower === 'as' && toks[i + 3]?.lower === 'as')) {
            let k = i + 1;
            while (toks[k] && ['ADVF', 'ADV'].includes(toks[k].tag)) k++;
            // predicate must be a noun phrase with a determiner/possessive or a bare noun, not an adjective alone
            const v = npAfter(toks, k);
            const pronContraction = t.contraction && /^(\w+)['’](s|re|m)$/.test(t.lower) && PRON_TENOR.has(t.lower.split(/['’]/)[0]);
            const ten = pronContraction ? { head: t.lower.split(/['’]/)[0], tok: t, pron: true } : tenorBefore(toks, i);
            if (v && toks[v.end + 1]?.lower === 'than') continue; // "is taller than": the than-rule owns it
            // a metaphor predicate is a determiner- or possessive-led noun phrase ("is a jukebox"),
            // not a bare noun ("you're home", "it's Friday")
            if (v && !v.pron && !v.propn && !['DET', 'POSS'].includes(toks[k]?.tag) && !(toks[k]?.tag === 'ADJ' && ['DET', 'POSS'].includes(toks[k - 1]?.tag))) continue;
            if (v && ten && !(v.pron) && toks[v.end + 1]?.lower !== 'of') out.push({ tenor: ten, vehicle: v, ground: null, construction: 'copula', negated: negated || /ain't|aint/.test(t.lower) || toks[i + 1]?.lower === 'not', line, complement: complementAfter(toks, v) });
            else if (v && ten && toks[v.end + 1]?.lower === 'of') {
                // "my heart is the engine of the house": genitive inside a copula -> vehicle is the first noun
                out.push({ tenor: ten, vehicle: v, ground: null, construction: 'copula', negated, line, complement: complementAfter(toks, v) });
            }
        }
        // the Y of X
        if (t.lower === 'of' && i > 0 && NOMINAL.has(toks[i - 1].tag)) {
            const vehicleTok = toks[i - 1];
            const x = npAfter(toks, i + 1);
            const vHead = vehicleTok.lemma;
            const concreteVehicle = SOURCE_OF.has(vHead) || ['artifact', 'object', 'plant', 'animal', 'food', 'phenomenon', 'substance'].includes(topSense(ss, vHead));
            const abstractX = x && (targetDomain(x.head, nounTypeOf(x, lexicon)) || lexicon.abstractness(x.head) === 1 || ['feeling', 'cognition', 'time', 'possession', 'state', 'attribute'].includes(topSense(ss, x.head)));
            if (x && concreteVehicle && abstractX && !['bottom', 'top', 'side', 'end', 'middle', 'rest', 'kind', 'lot', 'part', 'piece', 'cup', 'bunch', 'couple'].includes(vHead)) {
                out.push({ tenor: x, vehicle: { head: vHead, tok: vehicleTok, start: i - 1, end: i - 1, mods: [] }, ground: null, construction: 'genitive', negated, line });
            }
        }
        // X VERB with an abstract/tenor-domain subject and a source verb
        if (t.tag === 'VERB' && VERB_SOURCE.has(t.lemma)) {
            const ten = tenorBefore(toks, i);
            if (ten && !ten.pron && i - ten.end <= 2) {
                const dom = targetDomain(ten.head, nounTypeOf(ten, lexicon));
                const abstract = lexicon.abstractness(ten.head) === 1 || ['GRIEF', 'ANGER', 'FEAR', 'HOPE', 'LOVE', 'TIME', 'MEMORY', 'IDENTITY', 'CITY', 'WEALTH', 'POVERTY', 'HARDSHIP', 'EMOTION', 'MIND', 'WORDS', 'FAME', 'MUSIC', 'DEATH', 'LIFE', 'FAITH'].includes(dom);
                const literalSubject = VERB_SOURCE.get(t.lemma) === 'PERSON' && nounTypeOf(ten, lexicon) === 'PERSON';
                if (abstract && !literalSubject) out.push({ tenor: ten, vehicle: { head: t.lemma, tok: t, mods: [] }, ground: null, construction: 'verbal', negated, line });
            }
        }
    }
    return out;
}

/**
 * All comparison frames in a text (lines split on newlines), plus `main`: the first one, or an
 * extended_metaphor frame when one source domain is carried over >= 2 lines.
 * @returns {{ frames: object[], main: object|null }}
 */
export function extractComparisons(text, { lexicon = HAND_LEXICON, supersenses = null } = {}) {
    const ss = supersenses;
    const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const frames = [];
    lines.forEach((line, li) => {
        const toks = tagLine(line, lexicon);
        const cands = candidatesInLine(toks, li, lexicon, ss).sort((a, b) => PRIORITY[a.construction] - PRIORITY[b.construction]);
        for (const c of cands) frames.push(frame(c, lexicon, ss));
    });
    let main = frames[0] || null;
    if (lines.length >= 2) {
        // extended: the same source domain appears in >= 2 lines (comparison vehicles or vehicle words)
        const domLines = new Map();
        lines.forEach((line, li) => {
            for (const tok of tagLine(line, lexicon)) {
                const d = NOMINAL.has(tok.tag) || tok.tag === 'VERB' ? (SOURCE_OF.get(tok.lemma) || (tok.tag === 'VERB' ? VERB_SOURCE.get(tok.lemma) : null)) : null;
                if (d && !['PERSON', 'PLACE', 'BODY_PART'].includes(d)) {
                    if (!domLines.has(d)) domLines.set(d, new Set());
                    domLines.get(d).add(li);
                }
            }
        });
        const best = [...domLines.entries()].sort((a, b) => b[1].size - a[1].size)[0];
        // Or: a figurative comparison in one line, carried on by a pronoun subject in a later line
        // ("Time's a thief in Sunday shoes / He shook my hand ...").
        const first = frames.find((f) => ['simile', 'metaphor'].includes(f.kind));
        const carried = first && lines.slice(first.line + 1).some((l) => /^(and |but |so )?(it|he|she|they|its|his|her|their)\b/i.test(l));
        if (carried && !(best && best[1].size >= 2)) {
            main = { ...first, kind: 'extended_metaphor', lines: lines.length - first.line };
        } else if (best && best[1].size >= 2) {
            const anchor = frames.find((f) => f.source_domain === best[0]) || frames[0];
            main = {
                ...(anchor || {}),
                kind: 'extended_metaphor',
                tenor: anchor?.tenor ?? null,
                vehicle: anchor?.vehicle ?? null,
                source_domain: best[0],
                mapping: anchor?.target_domain ? `${anchor.target_domain} IS ${best[0]}` : null,
                lines: best[1].size,
            };
        }
    }
    return { frames, main };
}
