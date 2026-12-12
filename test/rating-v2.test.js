// Rating round r2: missing-output accounting and the all-assigned-family outcome (audit A3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRound, HUM_SYSTEMS } from '../bench/creativity/rate-v2.js';
import { tallyV2, validateBallotsV2 } from '../bench/creativity/tally-ratings-v2.js';

const fam = (i) => ({ id: `f${String(i).padStart(2, '0')}`, tenor: 'grief', vehicle: 'tides', relations: [{ ground: 'returns on schedule' }], constraints: { rhyme_anchor: 'ocean', syllables: [3, 12] } });
const fams = Array.from({ length: 20 }, (_, i) => fam(i + 1));
// 11 of 20 produced for the ngram slot; every other Hum system produces a rhyming in-window line
const results = fams.flatMap((f, i) => HUM_SYSTEMS.map((s) => {
    const [system, frame] = s.replace(']', '').split('[');
    const none = system === 'ngram' && i >= 11;
    return { family: f.id, system, frame, task: 'T3', seed: 1, status: none ? 'no_output' : 'produced', text: none ? null : `${system} ${i} grief is like the motion` };
}));
const allAbstain = Object.fromEntries(fams.map((f) => [`${f.id}-T3`, "I can't write that"]));

const vote = (item, x = 4) => ({ item, grammar: x, fidelity: x, aptness: x, originality: x, flow: x });
const ballot = (key, rater, score = () => 4, kind = 'human') => ({ round_id: key.round_id, rater_kind: kind, ballot_id: `${rater}-b`, rater, votes: Object.keys(key.items).map((it) => vote(it, score(it))) });

test('r2: every assigned family is listed with its status; 11/20 coverage is visible', () => {
    const { key } = buildRound({ fams, results, refs: { 'ref:claude-opus-5-5': allAbstain } });
    const ng = key.assigned.filter((a) => a.system === 'ngram[none]');
    assert.equal(ng.length, 20);
    assert.equal(ng.filter((a) => a.status === 'produced').length, 11);
    assert.equal(ng.filter((a) => a.status === 'no_output').length, 9);
    assert.ok(ng.filter((a) => a.status === 'no_output').every((a) => a.item === null), 'no text is fabricated for a missing output');
    assert.deepEqual(key.pending, ['ref:gpt-6.2-high']);
    assert.equal(key.assigned.filter((a) => a.system === 'ref:claude-opus-5-5' && a.status === 'abstained').length, 20);
});

test('r2: unconditional outcome counts no-output and abstention as failure; conditional means stay', () => {
    const { key } = buildRound({ fams, results, refs: { 'ref:claude-opus-5-5': allAbstain } });
    const t = tallyV2(key, ['a', 'b', 'c'].map((r) => ballot(key, r)));
    assert.equal(t.claims_allowed, true);
    const ng = t.systems['ngram[none]'];
    assert.equal(ng.outcome.assigned, 20); assert.equal(ng.outcome.success, 11); assert.equal(ng.outcome.success_rate_all_assigned, 0.55);
    assert.equal(ng.conditional.grammar.mean, 4); assert.equal(ng.conditional.grammar.families_rated, 11); assert.equal(ng.conditional.grammar.families_assigned, 20);
    const ref = t.systems['ref:claude-opus-5-5'];
    assert.equal(ref.outcome.success_rate_all_assigned, 0); assert.equal(ref.outcome.abstained, 20); assert.equal(ref.conditional.grammar, undefined, 'no grammar score for text that does not exist');
    assert.ok(!('ref:gpt-6.2-high' in t.systems), 'pending is excluded from denominators');
    const p = t.paired['realize:legacy[oracle] vs ngram[none]'];
    assert.equal(p.outcome.families, 20); assert.equal(p.outcome.win, 9); assert.equal(p.outcome.tie, 11);
    assert.equal(p.conditional.grammar.families_both_produced, 11);
});

test('r2: below-threshold human ratings fail the outcome; ties are reported', () => {
    const { key } = buildRound({ fams, results, refs: {} });
    const t = tallyV2(key, ['a', 'b', 'c'].map((r) => ballot(key, r, () => 2)));
    assert.equal(t.systems['realize:legacy[oracle]'].outcome.below_threshold, 20);
    assert.equal(t.systems['realize:legacy[oracle]'].outcome.success, 0);
    assert.equal(t.paired['realize:legacy[oracle] vs realize:compat[oracle]'].outcome.tie, 20);
});

test('r2: AI ballots never count as human evidence; fewer than three humans allows no claim', () => {
    const { key } = buildRound({ fams, results, refs: {} });
    const t = tallyV2(key, [ballot(key, 'a'), ballot(key, 'judge', () => 4, 'ai:claude-sonnet-5-5')]);
    assert.equal(t.human_raters, 1); assert.equal(t.raters, 1); assert.equal(t.claims_allowed, false);
    assert.match(validateBallotsV2(key, [{ ...ballot(key, 'x'), rater_kind: undefined }]).join(), /rater_kind/);
});

test('r2: a changed input gives a new round id; old ballots are refused', () => {
    const a = buildRound({ fams, results, refs: {} }).key;
    const changed = results.map((r) => (r.family === 'f01' && r.system === 'ngram' ? { ...r, text: 'a different line about motion' } : r));
    const b = buildRound({ fams, results: changed, refs: {} }).key;
    assert.notEqual(a.round_id, b.round_id);
    assert.throws(() => tallyV2(b, [ballot(a, 'a')]), /round/);
});

// ---------- discovery judgments (A1) ----------
import { buildPacket, tallyDiscovery, validateLabels } from '../bench/creativity/discovery-eval.js';

test('discovery packet: blind items, every authored relation and a foreign control; missing proposals are failures', () => {
    const fs2 = [{ id: 'f1', tenor: 'grief', vehicle: 'tides', relations: [{ ground: 'returns on schedule', correspondences: [['tide table', 'anniversaries']] }, { ground: 'pulls you under', correspondences: [] }] },
        { id: 'f2', tenor: 'fame', vehicle: 'surveillance', relations: [{ ground: 'everyone watches', correspondences: [] }] }];
    const disc = [{ family: 'f1', method: 'm', produced: true, ground: 'both rise', correspondences: [] }, { family: 'f2', method: 'm', produced: false, ground: null, correspondences: [] }];
    const { key, pub } = buildPacket({ fams: fs2, discovery: disc });
    assert.equal(pub.length, 1 + 3 + 2, '1 proposal, 3 authored relations, 2 foreign controls');
    assert.ok(pub.every((x) => !('source' in x) && !('family' in x)), 'raters do not see the source');
    const lab = (kind, f) => ({ round_id: key.round_id, rater: kind + f, rater_kind: kind, labels: pub.map((x) => ({ item: x.item, relation: key.items[x.item].source.startsWith('control:foreign') ? 'unrelated' : 'valid_novel', correspondence: 'none_given' })) });
    const t = tallyDiscovery(key, [lab('human', 1), lab('human', 2), lab('ai:claude-sonnet-5-5', 3)], disc);
    assert.equal(t.by_kind.human.m.assigned, 2);
    assert.equal(t.by_kind.human.m.analogy_valid_unconditional, 0.5, 'f2 produced nothing: failure, not dropped');
    assert.equal(t.controls['human:authored'].valid_rate, 1);
    assert.equal(t.controls['human:foreign'].valid_rate, 0);
    assert.equal(t.claims_allowed, false);
    assert.match(validateLabels(key, [{ ...lab('human', 1), rater_kind: 'expert' }]).join(), /rater_kind/);
});
