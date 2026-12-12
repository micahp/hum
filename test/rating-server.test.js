// Public rating server: serves only the blind pages, never the keys; accepts only complete human ballots.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const { handler, checkBallot, PAGES } = await import('../bench/creativity/serve-rating.js');

function serve() {
    return new Promise((resolve) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(s)); });
}
async function get(s, p, opts) { const r = await fetch(`http://127.0.0.1:${s.address().port}${p}`, opts); return { status: r.status, body: await r.text(), cc: r.headers.get('cache-control') }; }

test('rating server: only the two blind pages are reachable; keys and other files are not', async () => {
    const s = await serve();
    try {
        for (const p of ['/', '/r3/', '/discovery/']) { const r = await get(s, p); assert.equal(r.status, 200, p); assert.match(r.cc, /no-store/); }
        for (const p of ['/rating-r3/key.json', '/bench/creativity/rating-r3/key.json', '/discovery-r1/key.json', '/r3/key.json', '/../package.json', '/rating-r3/rate.html', '/api/submit'])
            assert.equal((await get(s, p)).status, 404, p);
        const r3 = (await get(s, '/r3/')).body;
        assert.doesNotMatch(r3, /realize:|ref:|claude-opus|gpt-6|concept-map|ngram/, 'system names must not reach raters');
        assert.match(r3, /fetch\('\/api\/submit'/);
    } finally { s.close(); }
});

test('rating server: ballots must be human, complete and match the page items', () => {
    const p = PAGES['/r3/'];
    const votes = [...p.items].map((item) => ({ item, grammar: 3, fidelity: 3, aptness: 3, originality: 3, flow: 3 }));
    const ok = { round_id: p.round, rater_kind: 'human', rater: 'T', votes };
    assert.equal(checkBallot(ok), null);
    assert.match(checkBallot({ ...ok, rater_kind: 'ai:x' }), /human/);
    assert.match(checkBallot({ ...ok, votes: votes.slice(1) }), /every item/);
    assert.match(checkBallot({ ...ok, votes: [...votes.slice(1), { item: 'zz9' }] }), /do not match/);
    assert.match(checkBallot({ ...ok, round_id: 'c03c08-r1-old' }), /unknown round/);
    assert.match(checkBallot({ ...ok, rater: ' ' }), /name/);
    const d = PAGES['/discovery/'];
    assert.equal(checkBallot({ round_id: d.round, rater_kind: 'human', rater: 'T', labels: [...d.items].map((item) => ({ item })) }), null);
});
