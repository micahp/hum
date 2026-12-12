// Read-only access to WordNet 3.0 (Princeton; WordNet License, permissive with notice) from the local
// files fetched by bench/referential/fetch-data.sh into data/referential/wordnet/dict (gitignored).
// Synsets, glosses, hypernyms and lexicographer files for nouns, verbs and adjectives, and the
// exception lists for irregular inflection. Returns null when the files are absent.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEXNAMES = ['adj.all', 'adj.pert', 'adv.all', 'noun.Tops', 'noun.act', 'noun.animal', 'noun.artifact', 'noun.attribute', 'noun.body', 'noun.cognition', 'noun.communication', 'noun.event', 'noun.feeling', 'noun.food', 'noun.group', 'noun.location', 'noun.motive', 'noun.object', 'noun.person', 'noun.phenomenon', 'noun.plant', 'noun.possession', 'noun.process', 'noun.quantity', 'noun.relation', 'noun.shape', 'noun.state', 'noun.substance', 'noun.time', 'verb.body', 'verb.change', 'verb.cognition', 'verb.communication', 'verb.competition', 'verb.consumption', 'verb.contact', 'verb.creation', 'verb.emotion', 'verb.motion', 'verb.perception', 'verb.possession', 'verb.social', 'verb.stative', 'verb.weather', 'adj.ppl'];
const POS = { noun: 'n', verb: 'v', adj: 'a' };
let cache = null;

function parseData(file) {
    const syn = new Map();
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line || line.startsWith('  ')) continue;
        const [head, gloss = ''] = line.split(' | ');
        const t = head.trim().split(' ');
        const offset = t[0];
        const lex = LEXNAMES[Number(t[1])];
        const wcnt = parseInt(t[3], 16);
        const words = [];
        for (let i = 0; i < wcnt; i++) words.push(t[4 + i * 2].toLowerCase().replace(/\(.*\)$/, ''));
        let j = 4 + wcnt * 2;
        const pcnt = Number(t[j]);
        const hyper = [];
        const deriv = [];
        for (let i = 0; i < pcnt; i++) {
            const sym = t[j + 1 + i * 4];
            if (sym === '@' || sym === '@i') hyper.push(t[j + 2 + i * 4]);
            else if (sym === '+') deriv.push([t[j + 2 + i * 4], t[j + 3 + i * 4]]);
        }
        syn.set(offset, { offset, lex, words, gloss: gloss.trim(), hyper, deriv });
    }
    return syn;
}
function parseIndex(file) {
    const idx = new Map();
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line || line.startsWith('  ')) continue;
        const t = line.trim().split(' ');
        const synCnt = Number(t[2]);
        idx.set(t[0], t.slice(t.length - synCnt));
    }
    return idx;
}
function parseExc(file) {
    const m = new Map();
    if (!fs.existsSync(file)) return m;
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        const [form, base] = line.trim().split(' ');
        if (form && base) (m.get(base) || m.set(base, []).get(base)).push(form);
    }
    return m;
}

export function loadWordNet(dir = path.join(root, 'data/referential/wordnet/dict')) {
    if (cache?.dir === dir) return cache;
    if (!fs.existsSync(path.join(dir, 'data.noun'))) return null;
    const wn = { dir, data: {}, index: {}, exc: {} };
    for (const p of ['noun', 'verb', 'adj']) {
        wn.data[p] = parseData(path.join(dir, `data.${p}`));
        wn.index[p] = parseIndex(path.join(dir, `index.${p}`));
        wn.exc[p] = parseExc(path.join(dir, `${p}.exc`));
    }
    wn.sha256 = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'data.noun'))).digest('hex').slice(0, 16);
    wn.synsets = (lemma, pos = 'noun') => (wn.index[pos].get(String(lemma).toLowerCase().trim().replace(/\s+/g, '_')) || []).map((o) => wn.data[pos].get(o)).filter(Boolean);
    wn.has = (lemma, pos = 'noun') => wn.index[pos].has(String(lemma).toLowerCase().trim().replace(/\s+/g, '_'));
    wn.hypernyms = (s, pos = 'noun') => s.hyper.map((o) => wn.data[pos].get(o)).filter(Boolean);
    /** Derivationally related synsets in another part of speech (WordNet '+' pointers), e.g. displacement -> displace. */
    wn.derived = (s, toPos) => (s.deriv || []).filter(([, ps]) => ps === POS[toPos]).map(([o]) => wn.data[toPos].get(o)).filter(Boolean);
    wn.posOf = (w) => Object.keys(POS).filter((p) => wn.has(w, p));
    cache = wn;
    return wn;
}
