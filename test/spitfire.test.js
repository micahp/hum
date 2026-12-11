// Spitfire P0, real API: typed flow end to end, honest failures, user text preserved, corpus gating.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-spitfire-'));
process.env.DATA_DIR = dir;
process.env.AUDIO_PROVIDER = 'demo';
process.env.SPITFIRE_CORPUS = 'builtin';

const { createApp } = await import('../server/app.js');
const { config } = await import('../server/config.js');

const research = path.join(dir, 'research.jsonl');
fs.writeFileSync(research, Array.from({ length: 6 }, (_, i) => JSON.stringify({ song_id: `r${i}`, source: 'unreviewed', usage_rights: 'CC-BY-4.0', lyrics: `the night is long and the road is cold ${i}\nI keep on walking till the story is told` })).join('\n'));

let server;
let base;
before(async () => { server = createApp().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}/api`; });
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };

test('typed flow: two lines + keywords -> candidates -> accept a rhyming line -> fill empty -> export', async () => {
    const info = await (await fetch(`${base}/spitfire/info`)).json();
    assert.equal(info.provenance.publication, 'allowed');
    assert.equal(info.provenance.external_llm, false);
    const lines = ['Built a vision in the dark tonight', 'Every scar became a reason', '', '', '', ''];
    const sug = await post('/spitfire/candidates', { lines, slot: 2, keywords: ['pressure', 'zzzqx'] });
    assert.equal(sug.status, 200);
    assert.ok(sug.body.candidates.length > 0);
    assert.ok(sug.body.candidates.every((c) => !lines.includes(c.text) && typeof c.score === 'number' && c.components));
    assert.deepEqual(sug.body.keywords_unmatched.includes('zzzqx'), true, 'an unmatched keyword must be reported');
    const rh = await post('/spitfire/candidates', { lines, slot: 2, rhyme: true, anchor: 'decision' });
    assert.equal(rh.status, 200);
    assert.equal(rh.body.anchor, 'decision');
    assert.ok(rh.body.candidates.length > 0, JSON.stringify(rh.body));
    for (const c of rh.body.candidates) assert.ok(c.components.rhyme >= 0.7 && c.components.end_word !== 'decision');
    lines[2] = rh.body.candidates[0].text;
    const fill = await post('/spitfire/fill', { lines, keywords: ['pressure'] });
    assert.equal(fill.status, 200);
    for (let i = 0; i < 3; i++) assert.equal(fill.body.lines[i], lines[i], 'fill changed a nonempty line');
    assert.equal(fill.body.lines.length, lines.length);
    assert.equal(fill.body.filled.length + fill.body.failed.length, 3);
    for (const f of fill.body.failed) assert.ok(f.reason);
    const exported = fill.body.lines.join('\n');
    assert.equal(exported.split('\n').length, 6);
});

test('no candidates is reported honestly, never replaced by unrelated text', async () => {
    const r = await post('/spitfire/candidates', { lines: ['', ''], slot: 0, rhyme: true });
    assert.equal(r.body.candidates.length, 0);
    assert.match(r.body.reason, /No rhyme anchor/);
    const u = await post('/spitfire/candidates', { lines: ['one', ''], slot: 1, rhyme: true, anchor: 'qxzzyv' });
    assert.equal(u.body.candidates.length, 0);
    assert.match(u.body.reason, /No pronunciation|No line in the corpus rhymes/);
});

test('bad drafts are refused', async () => {
    assert.equal((await post('/spitfire/candidates', { lines: [], slot: 0 })).status, 400);
    assert.equal((await post('/spitfire/candidates', { lines: ['a'], slot: 5 })).status, 400);
});

test('research-only corpus is refused for public use; unavailable corpus is an error', async () => {
    config.spitfireCorpus = `jsonl:${research}`;
    const r = await post('/spitfire/candidates', { lines: ['the night', ''], slot: 1 });
    assert.equal(r.status, 409);
    assert.equal(r.body.provenance.publication, 'research-only');
    config.spitfireResearchLocal = true;
    const local = await post('/spitfire/candidates', { lines: ['the night is long', ''], slot: 1 });
    assert.equal(local.status, 200);
    assert.equal(local.body.provenance.publication, 'research-only', 'local research responses must say research-only');
    config.spitfireResearchLocal = false;
    config.spitfireCorpus = `jsonl:${path.join(dir, 'missing.jsonl')}`;
    const miss = await post('/spitfire/fill', { lines: ['x', ''] });
    assert.equal(miss.status, 503);
    assert.match(miss.body.error, /Corpus unavailable/);
    config.spitfireCorpus = 'builtin';
});

test('rhyme suggestions are real Hum results for a typed word', async () => {
    const r = await (await fetch(`${base}/lyrics/rhymes?word=night`)).json();
    assert.ok(r.rhymes.some((x) => ['light', 'fight', 'sight', 'right', 'bright'].includes(x.word)));
    const t0 = performance.now();
    for (const w of ['vision', 'reason', 'pressure', 'treasure', 'decision']) await fetch(`${base}/lyrics/rhymes?word=${w}`);
    assert.ok((performance.now() - t0) / 5 < 500, 'warm rhyme latency over 500 ms');
});

test('the page is served and uses only the candidate APIs', async () => {
    const html = await (await fetch(base.replace('/api', '/spitfire.html'))).text();
    assert.match(html, /Spitfire/);
    const js = fs.readFileSync(new URL('../public/spitfire.js', import.meta.url), 'utf8');
    assert.doesNotMatch(js, /\/api\/songs|\/api\/write/, 'Spitfire must not create songs or call the writer');
});
