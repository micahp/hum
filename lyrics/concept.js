// Concept-first generation baseline (no LLM, no corpus retrieval).
//
// 1. Read the brief with the referential baselines: places, people, themes, relations, attributes.
// 2. Realize PROPOSITIONS with a small grammar: relation clauses ("I grew up in Alief",
//    "leaving Houston"), attribute clauses, and a closed set of literal frames per slot type.
//    Entities are inserted as written in the brief, so names absent from every lyric corpus appear.
// 3. With mappings on, add NEW COMPARISONS from the conventional mapping inventory
//    (lyrics/mappings.js): tenor = a brief concept, vehicle and ground from a TARGET IS SOURCE
//    mapping ("my identity holds like roots", "Houston raised me like a mother").
// 4. Assemble lines under the SAME phonological constraints the sub-line composer scores: syllable
//    target, rhyme scheme (end rhyme vs partner, no rhyme with other letters), internal rhyme. Up to
//    k candidate lines are evaluated per line, the same budget as subline's ~sqrt(k)^2 pairs.
//
// It is a deliberately small baseline to test whether concept-first is promising. The frames are
// written by hand (a claim), English only, first person, present/past tense only.
import { analyze, expandScheme, targetFor } from './analyze.js';
import { profileFor, detectGenre } from './profiles.js';
import { wordInfo, frequencyRank } from './phonetics.js';
import { wordRhyme, suggestRhymes, THRESHOLDS } from './rhyme.js';
import { mulberry32, hashSeed } from './compose.js';
import { analyzeReferential, HAND_LEXICON } from './referential.js';
import { CONVENTIONAL_MAPPINGS, targetDomain } from './mappings.js';

export const CONCEPT_VERSION = '1.0.0';

// ---------- morphology ----------
const IRREG_PAST = {
    grow: 'grew', leave: 'left', take: 'took', go: 'went', come: 'came', make: 'made', find: 'found', keep: 'kept', hold: 'held',
    run: 'ran', give: 'gave', get: 'got', know: 'knew', see: 'saw', feel: 'felt', lose: 'lost', teach: 'taught', bring: 'brought',
    buy: 'bought', think: 'thought', fight: 'fought', sing: 'sang', drive: 'drove', ride: 'rode', write: 'wrote', speak: 'spoke',
    break: 'broke', wake: 'woke', stand: 'stood', sit: 'sat', say: 'said', pay: 'paid', build: 'built', send: 'sent', spend: 'spent',
    meet: 'met', sleep: 'slept', fall: 'fell', forget: 'forgot', begin: 'began', win: 'won', throw: 'threw', fly: 'flew',
    catch: 'caught', dig: 'dug', tell: 'told', hear: 'heard', leave_: 'left', become: 'became', light: 'lit', shine: 'shone',
};
const IRREG_PP = {
    grow: 'grown', take: 'taken', give: 'given', know: 'known', see: 'seen', break: 'broken', write: 'written', drive: 'driven',
    ride: 'ridden', speak: 'spoken', forget: 'forgotten', fall: 'fallen', go: 'gone', fly: 'flown', throw: 'thrown', sing: 'sung',
    begin: 'begun', wake: 'woken', become: 'become', come: 'come', run: 'run',
};
const DOUBLE = new Set(['run', 'sit', 'get', 'stop', 'drop', 'plan', 'win', 'dig', 'hit', 'shop', 'swim', 'begin', 'forget']);
const PARTICLE = { grow: ' up' };
export const past = (v) => IRREG_PAST[v] || (/e$/.test(v) ? `${v}d` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ied` : DOUBLE.has(v) ? `${v}${v.at(-1)}ed` : `${v}ed`);
export const pp = (v) => IRREG_PP[v] || past(v);
export const s3 = (v) => (/(s|sh|ch|x|z|o)$/.test(v) ? `${v}es` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ies` : `${v}s`);
export const ger = (v) => (/ie$/.test(v) ? `${v.slice(0, -2)}ying` : /[^e]e$/.test(v) ? `${v.slice(0, -1)}ing` : DOUBLE.has(v) ? `${v}${v.at(-1)}ing` : `${v}ing`);
const vowelSound = (w) => {
    const i = wordInfo(w);
    return i ? /^(AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW)/.test(i.phones[0]) : /^[aeiou]/i.test(w);
};
const plural = (w) => /[^s]s$/.test(w) || /(ies)$/.test(w);
export const a = (n) => (plural(n) ? n : `${vowelSound(n) ? 'an' : 'a'} ${n}`);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function syllablesOf(text) {
    let n = 0;
    for (const w of String(text).toLowerCase().match(/[a-z']+/g) || []) n += wordInfo(w)?.syllables.length || Math.max(1, (w.match(/[aeiouy]+/g) || []).length);
    return n;
}
const lastWord = (text) => (String(text).toLowerCase().match(/[a-z']+/g) || []).at(-1) || '';
const PERSON_KIN = new Set(['mother', 'father', 'mama', 'daddy', 'grandmother', 'grandfather', 'brother', 'sister', 'son', 'daughter', 'cousin', 'uncle', 'aunt', 'friend', 'wife', 'husband', 'grandma', 'granddad', 'mom', 'dad']);

// ---------- brief -> concepts ----------
export function conceptsOf(prompt) {
    const r = analyzeReferential(prompt);
    const surface = new Map(r.named.map((n) => [n.lemma, n.text]));
    const render = (lemma) => {
        if (surface.has(lemma)) return surface.get(lemma);
        const t = HAND_LEXICON.nounType(lemma);
        if (t === 'PERSON' || PERSON_KIN.has(lemma)) return `my ${lemma}`;
        if (HAND_LEXICON.abstractness(lemma) === 1) return `my ${lemma}`;
        return `the ${lemma}`;
    };
    const places = [...r.named.filter((n) => n.type === 'PLACE').map((n) => n.lemma), ...r.referents.filter((x) => x.type === 'PLACE').map((x) => x.head)];
    const people = [...r.named.filter((n) => n.type === 'PERSON').map((n) => n.lemma), ...r.referents.filter((x) => x.type === 'PERSON').map((x) => x.head)];
    const nouns = r.themes.filter((t) => t.tag === 'NOUN' && !places.includes(t.lemma) && !people.includes(t.lemma)).map((t) => t.lemma);
    const verbs = r.themes.filter((t) => t.tag === 'VERB').map((t) => t.lemma);
    return { r, render, places: [...new Set(places)], people: [...new Set(people)], nouns: [...new Set(nouns)], verbs: [...new Set(verbs)] };
}

/** Literal clause candidates: { text, concepts: [keys], kind: 'literal' } */
export function literalClauses(c) {
    const out = [];
    const add = (text, concepts) => out.push({ text, concepts, kind: 'literal' });
    for (const rel of c.r.relations) {
        if (rel.pred === 'coref') continue;
        const V = HAND_LEXICON.canBeVerb(rel.head);
        const P = PARTICLE[rel.head] || '';
        const ARG = c.render(rel.arg);
        if (rel.pred === 'dobj' && V) { add(`I ${past(rel.head)}${P} ${ARG}`, [rel.head, rel.arg]); add(`${ger(rel.head)}${P} ${ARG}`, [rel.head, rel.arg]); }
        else if (rel.pred === 'subj' && V) {
            const pp2 = c.r.relations.find((x) => x.head === rel.head && !['subj', 'dobj', 'coref'].includes(x.pred));
            if (pp2) add(`${c.render(rel.arg)} is ${pp(rel.head)} ${pp2.pred} ${c.render(pp2.arg)}`, [rel.head, rel.arg, pp2.arg]);
            add(`${c.render(rel.arg)} ${past(rel.head)}`, [rel.head, rel.arg]);
        } else if (V) { add(`I ${past(rel.head)}${P} ${rel.pred} ${ARG}`, [rel.head, rel.arg]); add(`${ger(rel.head)}${P} ${rel.pred} ${ARG}`, [rel.head, rel.arg]); }
        else add(`the ${rel.head} ${rel.pred} ${ARG}`, [rel.head, rel.arg]);
    }
    for (const at of c.r.attributes) {
        if (HAND_LEXICON.canBeAdj(at.attribute)) add(`${c.render(at.entity)} is ${at.attribute}`, [at.entity, at.attribute]);
    }
    for (const p of c.places) {
        const P = c.render(p);
        add(`every road leads back to ${P}`, [p]); add(`${P} is in my voice`, [p]); add(`I can still hear ${P}`, [p]); add(`I'm still from ${P}`, [p]);
    }
    for (const who of c.people) {
        const W = c.render(who);
        add(`${W} told me`, [who]); add(`I still hear ${W}`, [who]); add(`I owe it all to ${W}`, [who]);
    }
    for (const n of c.nouns) {
        const N = c.render(n);
        add(`I still carry ${N}`, [n]); add(`${N} never left me`, [n]); add(`${N} on my mind`, [n]); add(`all I know is ${N}`, [n]);
    }
    for (const v of c.verbs) {
        if (c.r.relations.some((x) => x.head === v)) continue;
        add(`it took me years to ${v}`, [v]); add(`I ${past(v)} it late`, [v]);
    }
    return out;
}

/** New comparison clauses from conventional mappings: { text, concepts, kind: 'comparison', frame } */
export function comparisonClauses(c) {
    const out = [];
    const tenors = [
        ...c.places.map((p) => ({ key: p, dom: 'CITY', text: c.render(p), proper: true })),
        ...c.people.map((p) => ({ key: p, dom: 'PERSON', text: c.render(p) })),
        ...c.nouns.map((n) => ({ key: n, dom: targetDomain(n, HAND_LEXICON.nounType(n)), text: c.render(n) })),
    ].filter((t) => t.dom && CONVENTIONAL_MAPPINGS[t.dom]);
    for (const t of tenors) {
        for (const m of CONVENTIONAL_MAPPINGS[t.dom].slice(0, 2)) {
            for (const v of m.vehicles.slice(0, 2)) {
                for (const g of m.grounds.slice(0, 2)) {
                    const frame = { tenor: t.key, vehicle: v, ground: g, mapping: `${t.dom} IS ${m.source}` };
                    const push = (text, construction) => out.push({ text, concepts: [t.key], kind: 'comparison', frame: { ...frame, construction } });
                    if (/ed$/.test(g)) push(`${t.text} ${g} me like ${a(v)}`, 'simile');
                    else if (/s$/.test(g)) { push(`${t.text} ${g} like ${a(v)}`, 'simile'); push(`${t.text} ${g} me like ${a(v)}`, 'simile'); }
                    else push(`${t.text} ${g} as ${a(v)}`, 'simile');
                    push(`${t.text} is ${a(v)}`, 'metaphor');
                }
            }
        }
    }
    return out;
}

const FILLERS = [['', 0], ['and ', 1], ['now ', 1], ['still ', 1], ['yeah, ', 1], ['and now ', 2]];
const TAG_PREPS = ['in the', 'on the', 'with the', 'by the'];

/** Section plan: same defaults as the sub-line composer (lyrics/compose.js defaultSectionsForBrief). */
function sectionsFor(brief, profile) {
    const names = brief.structure || (profile.chorus ? ['Verse 1', 'Chorus', 'Verse 2', 'Chorus'] : ['Verse 1', 'Verse 2']);
    return names.map((name) => {
        const kind = /chorus|hook|refrain/i.test(name) ? 'chorus' : /bridge/i.test(name) ? 'bridge' : 'verse';
        const lineCount = kind === 'chorus' ? 4 : (brief.linesPerVerse || 4);
        const scheme = targetFor(brief.targets, kind, 'scheme') || profile.scheme || 'AABB';
        const sylSpec = targetFor(brief.targets, kind, 'syllables');
        const targetSyl = Array.isArray(sylSpec) ? Math.round((sylSpec[0] + sylSpec[1]) / 2) : typeof sylSpec === 'number' ? sylSpec : Math.round((profile.syllables[0] + profile.syllables[1]) / 2);
        return { name, kind, lineCount, scheme, targetSyl };
    });
}

/**
 * The per-line candidate search of composeConcept, unchanged: k draws of clause, optional second clause or
 * rhyme tag, filler; scored by syllable cost, end rhyme against the partner, no rhyme with other letters,
 * internal rhyme, novelty. Consumes rand in the same order as before the extraction (dev1 reproduces).
 */
function searchLine({ clauses, k, rand, pick, sylCost, partnerEnd, unwantedEnds, tags, wantInternal, usedClauses, usedConcepts, secHasComparison }) {
    const pInfo = partnerEnd ? wordInfo(partnerEnd) : null;
    let best = null;
    let bestScore = -Infinity;
    let evaluated = 0;
    for (let e = 0; e < k; e++) {
        const c1 = pick(clauses);
        const r = rand();
        let text;
        let parts = [c1];
        if (r < 0.35 && clauses.length > 1) { const c2 = pick(clauses); if (c2 !== c1) { parts = [c1, c2]; text = `${cap(c1.text)}, ${c2.text}`; } }
        if (!text && tags.length && r < 0.75) text = `${cap(c1.text)} ${pick(TAG_PREPS)} ${pick(tags)}`;
        if (!text) text = cap(c1.text);
        const [fill, fs] = pick(FILLERS);
        // keep "I" and names capitalized: lowercase only a clause that began lowercase
        if (fill) text = cap(`${fill}${parts[0].text.charAt(0) === parts[0].text.charAt(0).toLowerCase() ? text.charAt(0).toLowerCase() : text.charAt(0)}${text.slice(1)}`);
        const syl = syllablesOf(text);
        evaluated++;
        let s = 0;
        s -= sylCost(syl);
        const end = lastWord(text);
        const eInfo = wordInfo(end);
        if (partnerEnd && eInfo && pInfo) {
            const rt = end === partnerEnd ? { score: 0 } : wordRhyme(eInfo, pInfo);
            s += rt.score >= THRESHOLDS.rhyme ? 3.8 + rt.score : -1.8 + rt.score;
        }
        for (const u of unwantedEnds) { const ui = wordInfo(u); if (eInfo && ui && wordRhyme(eInfo, ui).score >= THRESHOLDS.rhyme) s -= 1.2; }
        if (wantInternal && parts.length === 2) {
            const i1 = wordInfo(lastWord(parts[0].text));
            if (i1 && eInfo && wordRhyme(i1, eInfo).score >= THRESHOLDS.rhyme) s += 2.2;
        }
        for (const p of parts) {
            s -= 2.0 * (usedClauses.get(p.text) || 0);
            for (const cc of p.concepts) if (!usedConcepts.has(cc)) s += 0.9;
            if (p.kind === 'comparison' && !secHasComparison) s += 0.8;
        }
        s -= 0.3 * fs; // fillers are cheap syllables, not content
        if (s > bestScore) { bestScore = s; best = { text, end, parts }; }
    }
    return { best, evaluated };
}

export function composeConcept(brief, { k = 64, seed, mappings = false, supersenses = null, system = mappings ? 'concept-map' : 'concept' } = {}) {
    const t0 = Date.now();
    // A rhyme tag "in the X" needs X to be a noun: WordNet noun supersense when available (and not
    // mainly a verb or function word), else the hand lexicon.
    const isNoun = (w) => (supersenses ? supersenses.has(w) && !HAND_LEXICON.canBeVerb(w) && !wordInfo(w)?.isFunction : HAND_LEXICON.canBeNoun(w));
    const genre = brief.genre && profileFor(brief.genre).label !== 'General' ? brief.genre : detectGenre(`${brief.genre || ''} ${brief.prompt || ''}`);
    const profile = profileFor(genre);
    const rand = mulberry32(seed ?? hashSeed(`concept:${brief.prompt || ''}:${genre}`));
    const c = conceptsOf(brief.prompt || '');
    const clauses = [...literalClauses(c), ...(mappings ? comparisonClauses(c) : [])].map((x) => ({ ...x, syl: syllablesOf(x.text) }));
    if (!clauses.length) clauses.push({ text: 'I keep it moving', concepts: [], kind: 'literal', syl: 5 });
    const wantInternal = profile.internal[1] >= 0.6 || genre === 'hip-hop';
    const sections = sectionsFor(brief, profile);
    const usedClauses = new Map();
    const usedConcepts = new Set();
    const comparisons = [];
    const rendered = [];
    let cachedChorus = null;
    let evaluations = 0;
    const pick = (xs) => xs[Math.floor(rand() * xs.length)];

    for (const sec of sections) {
        if (sec.kind === 'chorus' && cachedChorus) { rendered.push(`[${sec.name}]\n${cachedChorus.join('\n')}`); continue; }
        const want = expandScheme(sec.scheme, sec.lineCount);
        const built = [];
        let secHasComparison = false;
        for (let i = 0; i < sec.lineCount; i++) {
            const partnerIdx = want[i] ? want.findIndex((w, j) => j < i && w === want[i]) : -1;
            const partner = partnerIdx >= 0 ? built[partnerIdx] : null;
            const unwanted = want[i] ? built.filter((_, j) => j < i && want[j] && want[j] !== want[i]) : [];
            const pInfo = partner ? wordInfo(partner.end) : null;
            // rhyme tags for the partner's end word: frequent nouns only, so the tag reads as English
            const tags = pInfo ? suggestRhymes(partner.end, { limit: 60 }).map((x) => x.word || x).filter((w) => /^[a-z]+$/.test(w) && frequencyRank(w) <= 12000 && w !== partner.end && isNoun(w)).slice(0, 12) : [];

            const sylCost = (syl) => { const d = Math.abs(syl - sec.targetSyl); return d === 0 ? -1.4 : 0.55 * d; };
            const { best, evaluated } = searchLine({ clauses, k, rand, pick, sylCost, partnerEnd: partner?.end ?? null, unwantedEnds: unwanted.map((u) => u.end), tags, wantInternal, usedClauses, usedConcepts, secHasComparison });
            evaluations += evaluated;
            for (const p of best.parts) {
                usedClauses.set(p.text, (usedClauses.get(p.text) || 0) + 1);
                for (const cc of p.concepts) usedConcepts.add(cc);
                if (p.kind === 'comparison') { secHasComparison = true; comparisons.push({ section: sec.name, line: best.text, ...p.frame }); }
            }
            built.push(best);
        }
        const texts = built.map((b) => b.text);
        if (sec.kind === 'chorus') cachedChorus = texts;
        rendered.push(`[${sec.name}]\n${texts.join('\n')}`);
    }
    const lyrics = rendered.join('\n\n');
    const title = brief.title || (c.places[0] ? c.render(c.places[0]) : cap((c.nouns[0] || c.verbs[0] || 'untitled')));
    const analysis = analyze(lyrics, { genre, title, targets: brief.targets, structure: brief.structure });
    return {
        title,
        lyrics,
        analysis,
        meta: {
            system, k, candidates_evaluated: evaluations, ms: Date.now() - t0,
            experiment: { concept_version: CONCEPT_VERSION, mappings, clauses: clauses.length, concepts_used: [...usedConcepts], comparisons, entities: [...c.places, ...c.people] },
        },
    };
}

/**
 * Constrained single-line adapter (audit A2): the same brief reading, clause inventory, candidate search
 * and budget k as composeConcept, but the line itself receives the task's requirements: its rhyme
 * partner is the anchor's end word (rhyme tags drawn for that word, as for any partner) and its syllable
 * cost is the distance outside the window [lo, hi]. One line is generated and returned as is; nothing is
 * picked from a longer song. The result may still miss either constraint; it is never repaired here.
 */
export function composeConceptLine(brief, { constraints, k = 64, seed, mappings = false, supersenses = null } = {}) {
    const t0 = Date.now();
    if (!constraints?.rhyme_anchor || !Array.isArray(constraints.syllables)) throw new Error('composeConceptLine needs constraints { rhyme_anchor, syllables: [lo, hi] }');
    const isNoun = (w) => (supersenses ? supersenses.has(w) && !HAND_LEXICON.canBeVerb(w) && !wordInfo(w)?.isFunction : HAND_LEXICON.canBeNoun(w));
    const genre = brief.genre && profileFor(brief.genre).label !== 'General' ? brief.genre : detectGenre(`${brief.genre || ''} ${brief.prompt || ''}`);
    const profile = profileFor(genre);
    const rand = mulberry32(seed ?? hashSeed(`concept-line:${brief.prompt || ''}:${genre}`));
    const c = conceptsOf(brief.prompt || '');
    const clauses = [...literalClauses(c), ...(mappings ? comparisonClauses(c) : [])].map((x) => ({ ...x, syl: syllablesOf(x.text) }));
    if (!clauses.length) clauses.push({ text: 'I keep it moving', concepts: [], kind: 'literal', syl: 5 });
    const wantInternal = profile.internal[1] >= 0.6 || genre === 'hip-hop';
    const pick = (xs) => xs[Math.floor(rand() * xs.length)];
    const partnerEnd = String(constraints.rhyme_anchor).toLowerCase().match(/[a-z']+/g)?.at(-1) ?? null;
    const tags = partnerEnd && wordInfo(partnerEnd) ? suggestRhymes(partnerEnd, { limit: 60 }).map((x) => x.word || x).filter((w) => /^[a-z]+$/.test(w) && frequencyRank(w) <= 12000 && w !== partnerEnd && isNoun(w)).slice(0, 12) : [];
    const [lo, hi] = constraints.syllables;
    const sylCost = (syl) => { const d = syl < lo ? lo - syl : syl > hi ? syl - hi : 0; return d === 0 ? -1.4 : 0.55 * d; };
    const { best, evaluated } = searchLine({ clauses, k, rand, pick, sylCost, partnerEnd, unwantedEnds: [], tags, wantInternal, usedClauses: new Map(), usedConcepts: new Set(), secHasComparison: false });
    return { text: best?.text ?? null, candidates_evaluated: evaluated, ms: Date.now() - t0, comparison: best?.parts.some((p) => p.kind === 'comparison') ?? false, clauses: clauses.length, rhyme_tags: tags.length };
}
