import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    tokenize, tagTokens, lemmatize, stripBoilerplate, extractThemes, extractEntities, extractAttributes, extractRelations,
    detectFigurative, analyzeReferential, themeRelevance, referentialCoverage, selectionalViolation, pairViolation,
    parseSupersenses, parseAbstractness, buildExternalLexicon, HAND_LEXICON, DEFAULT_REFERENTIAL_OPTIONS,
} from '../lyrics/referential.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ALIEF = 'Growing up in Alief, leaving Houston, and realizing how much of your identity is tied to the city.';
const tags = (s) => tagTokens(tokenize(stripBoilerplate(s))).map((t) => `${t.lower}/${t.tag}`);

test('referential: the module is pure (no fs, network or process access)', () => {
    const src = fs.readFileSync(path.join(here, '../lyrics/referential.js'), 'utf8');
    for (const bad of ["from 'node:fs'", "from 'fs'", 'node:http', 'fetch(', 'process.env', 'child_process']) {
        assert.ok(!src.includes(bad), `referential.js must not use ${bad}`);
    }
});

test('referential: lemmatizer handles inflection, irregulars and -ing nouns', () => {
    assert.equal(lemmatize('growing', 'VERB'), 'grow');
    assert.equal(lemmatize('leaving', 'VERB'), 'leave');
    assert.equal(lemmatize('tied', 'VERB'), 'tie');
    assert.equal(lemmatize('carried', 'VERB'), 'carry');
    assert.equal(lemmatize('planned', 'VERB'), 'plan');
    assert.equal(lemmatize('left', 'VERB'), 'leave');
    assert.equal(lemmatize('closes', 'VERB'), 'close');
    assert.equal(lemmatize('dryers', 'NOUN'), 'dryer');
    assert.equal(lemmatize('children', 'NOUN'), 'child');
    assert.equal(lemmatize('bus', 'NOUN'), 'bus', 'a word ending in -us is not a plural');
    assert.equal(lemmatize('feeling', 'NOUN'), 'feeling', 'a noun keeps its -ing');
    assert.equal(lemmatize('morning', 'MOD'), 'morning');
    assert.equal(lemmatize('loudly', 'ADV'), 'loud');
    assert.equal(lemmatize('lonely', 'ADV'), 'lonely', '-ly adjective is not an adverb');
    assert.equal(lemmatize("mother's", 'NOUN'), 'mother');
});

test('referential: tagger separates noun runs from verbs after a noun', () => {
    assert.deepEqual(tags('a father watching his son'), ['a/DET', 'father/NOUN', 'watching/VERB', 'his/POSS', 'son/NOUN']);
    assert.deepEqual(tags('the corner store owner'), ['the/DET', 'corner/MOD', 'store/MOD', 'owner/NOUN']);
    assert.ok(tags('voice notes your late father left').includes('left/VERB'));
    assert.ok(tags('A song about a block party got rained out').includes('rained/VERB'));
    // possessive splits two noun phrases
    assert.deepEqual(tags("your mother's debt"), ['your/POSS', 'mother/NOUN', 'debt/NOUN']);
});

test('referential: Alief brief, all five components', () => {
    const r = analyzeReferential(ALIEF);
    assert.deepEqual(r.themes.map((t) => t.lemma).sort(), ['alief', 'city', 'grow', 'houston', 'identity', 'leave', 'realize', 'tie']);
    assert.deepEqual(r.named.map((n) => [n.text, n.type]), [['Alief', 'PLACE'], ['Houston', 'PLACE']]);
    assert.deepEqual(r.referents.map((x) => [x.head, x.type]), [['city', 'PLACE']], 'identity is abstract, not a referent');
    assert.deepEqual(r.attributes.map((a) => [a.entity, a.attribute]), [['identity', 'tie']]);
    const rel = r.relations.map((x) => `${x.head}|${x.pred}|${x.arg}`);
    for (const want of ['grow|in|alief', 'leave|dobj|houston', 'tie|subj|identity', 'tie|to|city', 'city|coref|houston']) {
        assert.ok(rel.includes(want), `missing relation ${want} in ${rel}`);
    }
    assert.equal(r.figurative.length, 1);
    assert.equal(r.figurative[0].anchor, 'tie');
    assert.equal(r.figurative[0].source, 'CONFINEMENT');
});

test('referential: every component is independently switchable; off means null, nothing found means []', () => {
    for (const c of ['themes', 'entities', 'attributes', 'relations', 'figurative']) {
        const r = analyzeReferential(ALIEF, { [c]: false });
        const fields = c === 'entities' ? ['named', 'referents'] : [c];
        for (const f of fields) assert.equal(r[f], null, `${f} should be null when ${c} is off`);
        for (const other of ['themes', 'named', 'referents', 'attributes', 'relations', 'figurative'].filter((f) => !fields.includes(f))) {
            assert.ok(Array.isArray(r[other]), `${other} should still run when ${c} is off`);
        }
    }
    const empty = analyzeReferential('the');
    assert.deepEqual(empty.themes, []);
    assert.deepEqual(empty.figurative, []);
    assert.deepEqual(Object.keys(DEFAULT_REFERENTIAL_OPTIONS).sort(), ['attributes', 'dropAttributive', 'entities', 'figurative', 'relations', 'themes']);
});

test('referential: boilerplate and attributive adjectives are not themes', () => {
    const th = extractThemes('A song about an old woman remembering her first love at a train station.').map((t) => t.lemma);
    assert.ok(!th.includes('song') && !th.includes('old') && !th.includes('first'), th.join(','));
    for (const w of ['woman', 'remember', 'love', 'train', 'station']) assert.ok(th.includes(w), `${w} in ${th}`);
    const kept = extractThemes('an old woman', { dropAttributive: false }).map((t) => t.lemma);
    assert.ok(kept.includes('old'), 'dropAttributive:false keeps modifiers');
});

test('referential: entities, dates and attributes from patterns', () => {
    const e = extractEntities('Forgiving your father at his bedside after thirty years of silence.');
    assert.deepEqual(e.named.map((n) => [n.text, n.type]), [['thirty years', 'DATE']]);
    assert.ok(e.referents.some((x) => x.head === 'father' && x.type === 'PERSON'));
    const a = extractAttributes('A landlord, a leaking ceiling, and a mother who never complains.').map((x) => `${x.entity}|${x.attribute}`);
    assert.deepEqual(a.sort(), ['ceiling|leak', 'mother|complain']);
    const cop = extractAttributes('Why the barbershop on Saturday was church for everybody.').map((x) => `${x.entity}|${x.attribute}`);
    assert.ok(cop.includes('barbershop|church'), 'copula subject found across the PP "on Saturday"');
    const sat = extractEntities('Why the barbershop on Saturday was church.').named;
    assert.deepEqual(sat.map((n) => [n.text, n.type]), [['Saturday', 'DATE']]);
});

test('referential: relations do not use pronouns as arguments and skip durations as objects', () => {
    const r = extractRelations('Getting back together with someone everyone warned you about.');
    assert.deepEqual(r, []);
    const d = extractRelations('A letter from a soldier that arrived forty years late.').map((x) => `${x.head}|${x.pred}|${x.arg}`);
    assert.ok(d.includes('letter|from|soldier'));
    assert.ok(!d.some((x) => x.startsWith('arrive|dobj')), d.join(','));
});

test('referential: figurative candidates (copula, simile, selectional violations)', () => {
    assert.ok(detectFigurative('a relationship that is all fire').some((f) => f.anchor === 'fire' && f.rule === 'copula'));
    assert.ok(detectFigurative('she moves like a hurricane').some((f) => f.kind === 'simile' && f.anchor === 'hurricane'));
    assert.ok(!detectFigurative('I like a hurricane').some((f) => f.kind === 'simile'), '"I like" is a verb, not a simile');
    assert.ok(!detectFigurative('my father was a soldier').length, 'person is person: literal categorization');
    assert.ok(detectFigurative('the quiet faith of a janitor').some((f) => f.anchor === 'quiet' && f.rule === 'adj-noun'));
    assert.equal(selectionalViolation({ verb: 'carry', obj: 'grief' })?.kind, 'metaphor');
    assert.equal(selectionalViolation({ verb: 'carry', obj: 'box' }), null);
    assert.equal(selectionalViolation({ verb: 'remember', subj: 'kitchen' })?.kind, 'personification');
    assert.equal(selectionalViolation({ verb: 'remember', subj: 'mother' }), null);
    assert.equal(pairViolation({ source: 'burn', target: 'love' })?.source, 'FIRE');
});

test('referential: external lexicon parsers and builder (inline fixtures in the published file formats)', () => {
    // Line formats copied from the published files (data/referential/tsvetkov2014/*), not invented fields.
    const nouns = parseSupersenses('identity\t{"WN_noun.cognition": 0.6, "WN_noun.attribute": 0.4}\nkitchen\t{"WN_noun.artifact": 1.0}\nmother\t{"WN_noun.person": 1.0}\n');
    const verbs = parseSupersenses('tie\t{"WN_verb.contact": 0.7, "WN_verb.social": 0.3}\nremember\t{"WN_verb.cognition": 1.0}\n');
    const adjs = parseSupersenses('quiet\t{"WN_adj.perception": 1.0}\n');
    const abstractness = parseAbstractness('identity\tA\t{"A": 0.88, "C": 0.12}\nkitchen\tC\t{"A": 0.1, "C": 0.9}\nquiet\tC\t{"A": 0.3, "C": 0.7}\n');
    assert.equal(abstractness.get('identity'), 0.88);
    const lex = buildExternalLexicon({ nouns, verbs, adjs, abstractness });
    assert.equal(lex.nounType('identity'), 'ABSTRACT');
    assert.equal(lex.nounType('kitchen'), 'OBJECT');
    assert.equal(lex.verbType('tie'), 'physical');
    assert.equal(lex.isAnimate('mother'), true);
    assert.equal(selectionalViolation({ verb: 'tie', subj: 'identity' }, { lexicon: lex })?.kind, 'metaphor');
    assert.equal(selectionalViolation({ verb: 'remember', subj: 'kitchen' }, { lexicon: lex })?.kind, 'personification');
    assert.equal(selectionalViolation({ adj: 'quiet', noun: 'identity' }, { lexicon: lex })?.kind, 'metaphor');
    // malformed lines are skipped, not thrown
    assert.equal(parseSupersenses('bad line\nx\t{not json}\n').size, 0);
});

test('referential: themeRelevance and referentialCoverage are lexical shares in [0,1]', () => {
    const themes = extractThemes(ALIEF);
    const hit = themeRelevance('I left Houston but the city never left me', themes);
    assert.ok(hit.matched.includes('houston') && hit.matched.includes('leave') && hit.matched.includes('city'), hit.matched.join(','));
    assert.ok(hit.score > 0 && hit.score < 1);
    assert.equal(themeRelevance('nothing here matches', themes).score, 0);
    const exp = themeRelevance('back on my block', themes, { expand: true });
    assert.ok(exp.expanded.includes('city') && exp.score > 0, 'block shares the home field with city');
    assert.equal(themeRelevance('back on my block', themes).score, 0, 'no expansion unless asked');
    const cov = referentialCoverage('Grew up in Alief, I was leaving', { themes: ['grow', 'leave', 'houston'], named: ['alief', 'houston'], referents: [] });
    assert.equal(cov.themes, 2 / 3);
    assert.equal(cov.named, 1 / 2);
    assert.equal(cov.referents, null);
});

test('referential: gold file is well formed and matches the benchmark briefs', () => {
    const gold = JSON.parse(fs.readFileSync(path.join(here, '../bench/referential/gold.json'), 'utf8'));
    const ids = new Set([
        ...JSON.parse(fs.readFileSync(path.join(here, '../bench/prompts.json'), 'utf8')),
        ...JSON.parse(fs.readFileSync(path.join(here, '../bench/prompts-semantic.json'), 'utf8')),
    ].map((p) => p.id));
    assert.equal(gold.items.length, 50);
    assert.equal(gold.items.filter((i) => i.split === 'dev').length, 30);
    assert.equal(gold.items.filter((i) => i.split === 'test').length, 20);
    const TYPES = new Set(['PERSON', 'PLACE', 'OBJECT', 'EVENT', 'TIME', 'DATE', 'ORG']);
    for (const it of gold.items) {
        assert.ok(ids.has(it.id), `${it.id} not in bench prompts`);
        for (const [, ty] of [...it.named_entities, ...it.referents]) assert.ok(TYPES.has(ty), `${it.id}: type ${ty}`);
        for (const r of it.relations) assert.equal(r.length, 3, `${it.id}: relation ${r}`);
        for (const f of it.figurative) assert.ok(['metaphor', 'personification', 'metonymy', 'simile'].includes(f[1]), `${it.id}: ${f}`);
    }
    assert.ok(HAND_LEXICON.name === 'hand');
});
