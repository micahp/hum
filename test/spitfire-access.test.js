// Audit B1, B3, B4: refresh exclusion and exhaustion, corpus-order independence, and the local research
// server boundary tested on real sockets (binding, remote address, forwarded headers, Host).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-access-'));
process.env.DATA_DIR = dir;
process.env.AUDIO_PROVIDER = 'demo';
process.env.SPITFIRE_CORPUS = 'builtin';

const { createApp } = await import('../server/app.js');
const { config } = await import('../server/config.js');
const { listenHost, localOnlyRefusal, isLoopbackAddress } = await import('../server/access.js');
const { nextLineCandidates, candidatesFor } = await import('../lyrics/nextline.js');
const { buildCompositionPool, mulberry32 } = await import('../lyrics/compose.js');
const { loadCorpus } = await import('../lyrics/corpus.js');

const research = path.join(dir, 'research.jsonl');
fs.writeFileSync(research, Array.from({ length: 6 }, (_, i) => JSON.stringify({ song_id: `r${i}`, source: 'unreviewed', usage_rights: 'CC-BY-4.0', lyrics: `the night is long and the road is cold ${i}\nI keep on walking till the story is told` })).join('\n'));

const req = (port, { host = '127.0.0.1', headers = {}, pathName = '/api/spitfire/candidates', body = { lines: ['the night is long', ''], slot: 1 } } = {}) => new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const r = http.request({ host, port, path: pathName, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers } }, (res) => { let s = ''; res.on('data', (c) => { s += c; }); res.on('end', () => resolve({ status: res.statusCode, body: s ? JSON.parse(s) : null })); });
    r.on('error', reject); r.end(data);
});
const externalIPv4 = Object.values(os.networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address;

let local; let wide;
before(async () => {
    local = createApp().listen(0, listenHost({ research: true, host: null }));
    wide = createApp().listen(0, '0.0.0.0');
    await Promise.all([local, wide].map((s) => new Promise((r) => (s.listening ? r() : s.once('listening', r)))));
});
after(() => { local.close(); wide.close(); config.spitfireCorpus = 'builtin'; config.spitfireResearchLocal = false; fs.rmSync(dir, { recursive: true, force: true }); });

test('B4: research mode binds loopback and refuses a public HOST', () => {
    assert.equal(local.address().address, '127.0.0.1');
    assert.throws(() => listenHost({ research: true, host: '0.0.0.0' }), /loopback/);
    assert.throws(() => listenHost({ research: true, host: '203.0.113.5' }), /loopback/);
    assert.equal(listenHost({ research: true, host: 'localhost' }), 'localhost');
    assert.equal(listenHost({ research: false, host: null }), undefined, 'public mode keeps the default');
    assert.ok(isLoopbackAddress('::ffff:127.0.0.1')); assert.ok(!isLoopbackAddress('::ffff:10.0.0.1'));
});

test('B4: with a research-only corpus, only direct local requests reach Spitfire', async () => {
    config.spitfireCorpus = `jsonl:${research}`;
    config.spitfireResearchLocal = true;
    const port = local.address().port;
    const ok = await req(port);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.provenance.publication, 'research-only');
    for (const h of [{ 'x-forwarded-for': '198.51.100.7' }, { forwarded: 'for=198.51.100.7' }, { 'cf-connecting-ip': '198.51.100.7' }, { 'x-real-ip': '198.51.100.7' }]) {
        const r = await req(port, { headers: h });
        assert.equal(r.status, 403, JSON.stringify(h)); assert.match(r.body.reason, /forwarded/);
    }
    const rebind = await req(port, { headers: { host: 'attacker.example' } });
    assert.equal(rebind.status, 403); assert.match(rebind.body.reason, /host/);
    const fill = await req(port, { pathName: '/api/spitfire/fill', headers: { 'x-forwarded-for': '1.2.3.4' }, body: { lines: ['a', ''] } });
    assert.equal(fill.status, 403);
});

test('B4: a non-loopback socket is refused (real remote address)', { skip: !externalIPv4 && 'no external IPv4 interface' }, async () => {
    config.spitfireCorpus = `jsonl:${research}`;
    config.spitfireResearchLocal = true;
    const r = await req(wide.address().port, { host: externalIPv4, headers: { host: 'localhost' } });
    assert.equal(r.status, 403);
    assert.equal(r.body.reason, 'remote client');
    assert.equal(localOnlyRefusal({ socket: { remoteAddress: externalIPv4 }, headers: { host: 'localhost' } }), 'remote client');
});

test('B4: an approved corpus is served normally, also behind a proxy', async () => {
    config.spitfireCorpus = 'builtin';
    config.spitfireResearchLocal = true; // flag alone does not make the server research-only
    const r = await req(wide.address().port, { headers: { 'x-forwarded-for': '198.51.100.7', host: 'hum.example' } });
    assert.equal(r.status, 200);
    assert.equal(r.body.provenance.publication, 'allowed');
    config.spitfireResearchLocal = false;
});

const pool = buildCompositionPool(loadCorpus('builtin').rawLines);
test('B1: refresh returns new lines until exhausted, then says so; rhyme is kept', () => {
    const draft = { lines: ['Built a vision in the dark tonight', ''], slot: 1, rhyme: true, limit: 4 };
    const seen = new Set();
    let r; let pages = 0;
    do {
        r = nextLineCandidates(pool, { ...draft, exclude: [...seen] });
        for (const c of r.candidates) { assert.ok(!seen.has(c.text), 'a refresh never repeats a shown line'); assert.ok(c.components.rhyme >= 0.5); seen.add(c.text); }
        pages++;
    } while (r.candidates.length && pages < 200);
    assert.ok(pages >= 2, 'more than one page');
    assert.equal(r.exhausted, true);
    assert.match(r.reason, /No more candidates/);
    const first = nextLineCandidates(pool, draft).candidates.map((c) => c.text);
    assert.deepEqual(nextLineCandidates(pool, draft).candidates.map((c) => c.text), first, 'same request, same answer');
});

test('B3: candidates depend on the phrase set, not on corpus order; budget spread over all cadences', () => {
    const r = mulberry32(5);
    const sh = (xs) => { const y = [...xs]; for (let i = y.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [y[i], y[j]] = [y[j], y[i]]; } return y; };
    const p2 = { ...pool, lines: sh(pool.lines), phrases: sh(pool.phrases) };
    const a = candidatesFor(pool, null, { maxRecombined: 300 }).map((c) => c.text).sort();
    const b = candidatesFor(p2, null, { maxRecombined: 300 }).map((c) => c.text).sort();
    assert.deepEqual(a, b);
    const cads = new Set(pool.phrases.filter((p) => p.role === 'cadence').map((p) => p.text));
    const used = new Set(candidatesFor(pool, null, { maxRecombined: 300 }).filter((c) => c.origin === 'recombined').map((c) => c.cadence));
    assert.ok(used.size / cads.size > 0.95, `cadence coverage ${used.size}/${cads.size}`);
});
