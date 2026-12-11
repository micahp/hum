// Relation DISCOVERY for a given subject pair (C03): find a ground shared by tenor and vehicle.
//
//   inventory   the existing hand mapping inventory (lyrics/mappings.js): tenor domain x vehicle domain
//               -> conventional mapping -> its first ground. No domain or no mapping = no answer.
//   gloss       data-driven, no hand entries: WordNet 3.0 glosses, synonyms and hypernyms of both subjects
//               (1 hop), weighted by inverse gloss frequency; shared content words are candidate grounds.
//               Harvested simile properties of the vehicle ("as hard as a rock") are added when the
//               property word also occurs in the tenor's WordNet neighbourhood.
// Each returns { ground, ground_words, evidence, method } or null. Correspondences are not discovered.
import { HAND_LEXICON, lemmatize } from './referential.js';
import { targetDomain, sourceDomain, conventionalMapping, VEHICLE_TRAITS } from './mappings.js';
import { frequencyRank } from './phonetics.js';

export const DISCOVER_VERSION = '1.0.0';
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

function neighbourhood(term, wn) {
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
