// C03/C08 pilot modules: morphology, realization variants, discovery and the n-gram baseline.
// WordNet is gitignored data; tests that need it skip when it is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWordNet } from '../lyrics/wordnet.js';
import { makeMorph } from '../lyrics/morph.js';
import { realize, rhymeAgainst } from '../lyrics/realize.js';
import { discoverInventory } from '../lyrics/discover.js';
import { trainTrigram, generateConstrained } from '../lyrics/ngram.js';

const wn = loadWordNet();
const frame = { tenor: 'grief', vehicle: 'tides', ground: 'returns on a predictable schedule', correspondences: [['tide table', 'calendar of anniversaries']] };

test('morphology from WordNet exceptions: participles, agreement, mass nouns', { skip: !wn && 'WordNet not fetched' }, () => {
    const m = makeMorph(wn);
    assert.deepEqual(['go', 'begin', 'take', 'sell'].map((v) => [m.past(v), m.participle(v)]), [['went', 'gone'], ['began', 'begun'], ['took', 'taken'], ['sold', 'sold']]);
    assert.equal(m.article('grief'), 'grief');
    assert.equal(m.article('smoke alarm'), 'a smoke alarm');
    assert.equal(m.be('calendar of anniversaries'), 'is');
    assert.equal(m.be('tides'), 'are');
});

test('legacy pastes the raw ground; morph agrees the verb with the tenor', { skip: !wn && 'WordNet not fetched' }, () => {
    assert.match(realize(frame, { variant: 'legacy' }).text, /returns on a predictable schedule/);
    assert.equal(realize(frame, { variant: 'morph', wn }).text, 'Grief returns on a predictable schedule like tides');
});

test('legacy reaches rhyme by an arbitrary tag; notags never adds one', { skip: !wn && 'WordNet not fetched' }, () => {
    const c = { rhyme_anchor: 'landing', syllables: [10, 16] };
    const f = { tenor: 'gentrification', vehicle: 'musical chairs', ground: 'fewer seats every round', correspondences: [] };
    const legacy = realize(f, { variant: 'legacy', constraints: c, wn, seed: 1 });
    assert.match(legacy.used.addition || '', /^ (in|on|with|by) the /);
    for (const seed of [1, 2, 3]) assert.equal(realize(f, { variant: 'notags', constraints: c, wn, seed }).used.addition, null);
});

test('compat only admits rhyme words related to the frame', { skip: !wn && 'WordNet not fetched' }, () => {
    const f = { tenor: 'gentrification', vehicle: 'musical chairs', ground: 'chairs removed until someone is left standing', correspondences: [] };
    const r = realize(f, { variant: 'compat', constraints: { rhyme_anchor: 'landing', syllables: [8, 16] }, wn, seed: 1 });
    if (r.used.addition) assert.match(r.used.addition, /standing/);
});

test('rhymeAgainst requires the multisyllabic tail', () => {
    assert.equal(rhymeAgainst('the growth is astounding', 'compounding').ok, true);
    assert.equal(rhymeAgainst('the growth is a thing', 'compounding').ok, false);
});

test('inventory discovery answers only for subjects in its hand domains', () => {
    assert.equal(discoverInventory({ tenor: 'gentrification', vehicle: 'musical chairs' }), null);
});

test('n-gram baseline keeps required words in order and ends on a rhyme', () => {
    const lm = trainTrigram(Array.from({ length: 30 }, () => 'the night is like a river that keeps flowing\nmy heart is like a fire that keeps glowing\nthe road is long and the wind is blowing'));
    const r = generateConstrained(lm, { required: [['night'], ['like', 'a', 'river']], constraints: { rhyme_anchor: 'flowing', syllables: [6, 14] } });
    assert.ok(r.text, 'no line');
    assert.match(r.text.toLowerCase(), /night.*like a river/);
    assert.ok(r.rhyme.score > 0.5, JSON.stringify(r));
});

test('rating tally refuses bad ballots and excludes repeats from means', async () => {
    const { tallyRatings, validateRatingBallots } = await import('../bench/creativity/tally-ratings.js');
    const dims = ['grammar', 'fidelity'];
    const key = { round_id: 'r', dims, min_raters_for_claims: 3, pending: [], items: { i1: { family: 'd01', system: 'A', repeat_of: null }, i2: { family: 'd01', system: 'B', repeat_of: null }, r1: { family: 'd01', system: 'A', repeat_of: 'i1' } } };
    const ballot = (rater, id, a, b, rep) => ({ round_id: 'r', ballot_id: id, rater, votes: [{ item: 'i1', grammar: a, fidelity: a }, { item: 'i2', grammar: b, fidelity: b }, { item: 'r1', grammar: rep, fidelity: rep }] });
    assert.match(validateRatingBallots(key, [ballot('x', '1', 5, 1, 5), ballot('X', '2', 5, 1, 5)]).join(), /rater already submitted/);
    assert.match(validateRatingBallots(key, [ballot('x', '1', 5, 1, 5), ballot('y', '1', 5, 1, 5)]).join(), /duplicate ballot_id/);
    assert.match(validateRatingBallots(key, [{ ...ballot('x', '1', 5, 1, 5), round_id: 'old' }]).join(), /is not r/);
    assert.match(validateRatingBallots(key, [ballot('x', '1', 6, 1, 5)]).join(), /integer 1-5/);
    const t = tallyRatings(key, [ballot('x', '1', 5, 1, 1)]);
    assert.equal(t.systems.A.grammar.mean, 5, 'repeat leaked into the mean');
    assert.equal(t.claims_allowed, false);
    assert.equal(t.consistency[0].within_one_point, 0);
});
