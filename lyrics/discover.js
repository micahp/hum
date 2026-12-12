// Relation DISCOVERY for a given subject pair (C03): find a ground shared by tenor and vehicle.
//
//   inventory   the existing hand mapping inventory (lyrics/mappings.js): tenor domain x vehicle domain
//               -> conventional mapping -> its first ground. No domain or no mapping = no answer.
//   relational  structure-mapping, minimal (Workstream B): relations, not shared words. Predicates
//               (verb, object) are read from each operand's WordNet glosses (verbs, and verbs derived
//               from gloss nominalizations by WordNet '+' links). A vehicle predicate maps to a tenor
//               predicate when the verbs share a synset or a hypernym within two hops; objects then
//               correspond. Mappings that share arguments score higher (systematicity, Gentner 1983).
//               Returns correspondences. Identical objects are attribute overlap and are not counted.
//   gloss       data-driven, no hand entries: WordNet 3.0 glosses, synonyms and hypernyms of both subjects
//               (1 hop), weighted by inverse gloss frequency; shared content words are candidate grounds.
//               Harvested simile properties of the vehicle ("as hard as a rock") are added when the
//               property word also occurs in the tenor's WordNet neighbourhood.
// Each returns { ground, ground_words, evidence, method } or null. Correspondences are not discovered.
import { HAND_LEXICON, lemmatize, tagTokens, tokenize } from './referential.js';
import { targetDomain, sourceDomain, conventionalMapping, VEHICLE_TRAITS } from './mappings.js';
import { frequencyRank } from './phonetics.js';

export const DISCOVER_VERSION = '1.1.0'; // 1.1.0 adds relational; inventory and gloss unchanged from 1.0.0
const STOP = new Set(('a an the of to in on at by for with and or but is are was be been being it its that this who which what when where while as like than from into '
    + 'one ones some any all each other such used use using especially usually often esp something someone person people thing things way part kind type form act '
    + 'make made having has have do does done can may often very more most less many much etc also not no').split(' '));

const head = (s) => lemmatize(String(s).toLowerCase().split(/\s+/).at(-1), 'NOUN') || String(s).toLowerCase().split(/\s+/).at(-1);

export function discoverInventory(fam) {
    const th = head(fam.tenor);
    const vh = head(fam.vehicle);
    const tDom = targetDomain(th, HAND_LEXICON.nounType(th));
    const sDom = sourceDomain(vh, HAND_LEXICON.nounType(vh));
    const m = tDom && sDom ? conventionalMapping(tDom, sDom) : null;
    if (m?.grounds?.length) return { method: 'inventory', ground: m.grounds[0], ground_words: [m.grounds[0]], evidence: `${tDom} IS ${sDom}` };
    const traits = VEHICLE_TRAITS[vh];
    if (traits?.length) return { method: 'inventory', ground: traits[0], ground_words: [traits[0]], evidence: `vehicle trait of ${vh}` };
    return null;
}

export function neighbourhood(term, wn) {
    const out = new Map(); // word -> weight
    const add = (text, w) => {
        for (const raw of String(text).toLowerCase().match(/[a-z]+/g) || []) {
            if (STOP.has(raw) || raw.length < 3) continue;
            const l = lemmatize(raw) || raw;
            if (STOP.has(l)) continue;
            out.set(l, Math.max(out.get(l) || 0, w));
        }
    };
    const variants = [term, String(term).replace(/^(a|an|the|my|his|her)\s+/i, ''), head(term)];
    let found = false;
    for (const v of variants) {
        for (const pos of ['noun', 'verb']) {
            const syns = wn.synsets(v, pos).slice(0, 3);
            if (!syns.length) continue;
            found = true;
            for (const [i, s] of syns.entries()) {
                const w = 1 / (i + 1);
                for (const x of s.words) add(x.replace(/_/g, ' '), w);
                add(s.gloss.split(';')[0], w);
                for (const h of wn.hypernyms(s, pos)) { for (const x of h.words) add(x.replace(/_/g, ' '), 0.6 * w); add(h.gloss.split(';')[0], 0.4 * w); }
            }
        }
        if (found) break;
    }
    return found ? out : null;
}

export function discoverGloss(fam, { wn, similes = null } = {}) {
    if (!wn) throw new Error('discoverGloss needs WordNet (bench/referential/fetch-data.sh)');
    const T = neighbourhood(fam.tenor, wn);
    const V = neighbourhood(fam.vehicle, wn);
    if (!T || !V) return null;
    const ownWords = new Set([...String(fam.tenor).toLowerCase().split(/\s+/), ...String(fam.vehicle).toLowerCase().split(/\s+/)].map((w) => lemmatize(w) || w));
    const scored = [];
    for (const [w, tw] of T) {
        if (!V.has(w) || ownWords.has(w)) continue;
        const idf = Math.log(2 + Math.min(frequencyRank(w), 60000) / 500);
        scored.push({ w, s: tw * V.get(w) * idf, src: 'gloss' });
    }
    if (similes) {
        const props = similes.byVehicle[head(fam.vehicle)] || {};
        for (const [p, c] of Object.entries(props)) {
            const word = p.replace(/^~/, '');
            if (T.has(word)) scored.push({ w: p.startsWith('~') ? word : word, s: 0.5 * Math.log(1 + c) + T.get(word), src: 'simile' });
        }
    }
    scored.sort((a, b) => b.s - a.s);
    if (!scored.length) return null;
    const top = scored.slice(0, 2).map((x) => x.w);
    return { method: 'gloss', ground: top[0], ground_words: top, evidence: scored.slice(0, 5).map((x) => `${x.w}:${x.s.toFixed(2)}:${x.src}`).join(' ') };
}

// ---------------- relational (structure-mapping, minimal) ----------------
const VSTOP = new Set(['be', 'have', 'do', 'make', 'get', 'use', 'give', 'take', 'become', 'go', 'come', 'let', 'cause', 'include', 'involve', 'relate', 'refer', 'consist', 'contain', 'concern', 'characterize', 'mean', 'say']);

/** (verb, object) predicates from the first three noun senses of a term (or its head word). */
export function predicates(term, wn) {
    const variants = [term, String(term).replace(/^(a|an|the|my|his|her)\s+/i, ''), head(term)];
    for (const v of variants) {
        const syns = wn.synsets(v, 'noun').slice(0, 3);
        if (!syns.length) continue;
        const out = [];
        for (const [i, s] of syns.entries()) {
            const toks = tagTokens(tokenize(s.gloss.replace(/"[^"]*"/g, '').split(';').slice(0, 2).join(' ; ')));
            const nounAfter = (k) => { for (let j = k + 1; j < Math.min(toks.length, k + 6); j++) { if (toks[j].tag === 'NOUN') return lemmatize(toks[j].lower, 'NOUN') || toks[j].lower; if (toks[j].tag === 'VERB' || toks[j].lower === ';') return null; } return null; };
            for (const [k, t] of toks.entries()) {
                let verbs = [];
                if (t.tag === 'VERB') verbs = [lemmatize(t.lower, 'VERB') || t.lower];
                else if (t.tag === 'NOUN') {
                    const n = lemmatize(t.lower, 'NOUN') || t.lower;
                    for (const ns of wn.synsets(n, 'noun').slice(0, 1)) for (const vs of wn.derived(ns, 'verb')) verbs.push(vs.words[0]);
                }
                for (const vb of new Set(verbs)) {
                    if (!vb || VSTOP.has(vb) || STOP.has(vb) || !wn.has(vb, 'verb')) continue;
                    out.push({ verb: vb, object: nounAfter(k), sense: i, from: t.tag === 'VERB' ? 'verb' : 'nominal' });
                }
            }
        }
        return out;
    }
    return [];
}

function verbAncestors(v, wn, depth = 2) {
    const out = new Map(); // offset -> [distance, synset]
    for (const s of wn.synsets(v, 'verb').slice(0, 3)) {
        let frontier = [s];
        for (let d = 0; d <= depth && frontier.length; d++) {
            const next = [];
            for (const x of frontier) { if (!out.has(x.offset) || out.get(x.offset)[0] > d) out.set(x.offset, [d, x]); next.push(...wn.hypernyms(x, 'verb')); }
            frontier = next;
        }
    }
    return out;
}

function depthOf(s, wn) { let d = 0; let x = s; while (x && d < 20) { const h = wn.hypernyms(x, 'verb')[0]; if (!h) break; x = h; d++; } return d; }

/**
 * Do two verbs express the same relation? Shared synset (distance 0) or shared hypernym within two hops.
 * A shared node at depth < 2 of the verb hierarchy (a root such as "change", "be", "act", or its direct
 * child) is too general to be a relation in common and does not count.
 */
export function relationMatch(a, b, wn) {
    const A = verbAncestors(a, wn);
    const B = verbAncestors(b, wn);
    let best = null;
    for (const [o, [da, s]] of A) if (B.has(o) && depthOf(s, wn) >= 2) { const d = da + B.get(o)[0]; if (!best || d < best.distance) best = { via: s.words[0].replace(/_/g, ' '), distance: d }; }
    return best;
}

export function discoverRelational(fam, { wn } = {}) {
    if (!wn) throw new Error('discoverRelational needs WordNet');
    const T = predicates(fam.tenor, wn);
    const V = predicates(fam.vehicle, wn);
    if (!T.length || !V.length) return null;
    const own = new Set([...String(fam.tenor).toLowerCase().split(/\s+/), ...String(fam.vehicle).toLowerCase().split(/\s+/)].map((w) => lemmatize(w) || w));
    const matches = [];
    for (const v of V) for (const t of T) {
        const m = relationMatch(v.verb, t.verb, wn);
        if (!m || m.distance > 3) continue;
        if (v.object && t.object && v.object === t.object) continue; // attribute overlap, not a mapping
        matches.push({ v, t, m, s: 1 / (1 + m.distance) + (v.object && t.object ? 0.5 : 0) - 0.1 * (v.sense + t.sense) });
    }
    if (!matches.length) return null;
    // systematicity: matches whose verbs share the same relation (via) support each other
    const byVia = new Map();
    for (const x of matches) (byVia.get(x.m.via) || byVia.set(x.m.via, []).get(x.m.via)).push(x);
    const ranked = [...byVia.entries()].map(([via, xs]) => ({ via, xs, s: xs.reduce((a, x) => a + x.s, 0) + 0.3 * (new Set(xs.map((x) => x.v.object)).size - 1) })).sort((a, b) => b.s - a.s || a.via.localeCompare(b.via));
    const top = ranked[0];
    const best = top.xs.sort((a, b) => b.s - a.s)[0];
    const correspondences = [[fam.vehicle, fam.tenor]];
    for (const x of top.xs) if (x.v.object && x.t.object && !own.has(x.v.object) && !correspondences.some(([a, b]) => a === x.v.object && b === x.t.object)) correspondences.push([x.v.object, x.t.object]);
    const ground = best.v.verb === best.t.verb ? `both ${best.v.verb}` : `both ${top.via} (${best.v.verb} / ${best.t.verb})`;
    return {
        method: 'relational', ground, ground_words: [...new Set([top.via, best.v.verb, best.t.verb].flatMap((w) => w.split(' ')))],
        correspondences, relation: { via: top.via, vehicle_verb: best.v.verb, tenor_verb: best.t.verb, distance: best.m.distance },
        evidence: ranked.slice(0, 3).map((r) => `${r.via}:${r.s.toFixed(2)}:${r.xs.map((x) => `${x.v.verb}(${x.v.object ?? '-'})~${x.t.verb}(${x.t.object ?? '-'})`).slice(0, 3).join(',')}`).join(' '),
    };
}
