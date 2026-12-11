// End to end, with the computational writer ON: real corpus-derived output, remixes, configuration
// changes and reviewed rights. A research-only corpus must never reach publication or an external
// audio provider; a reviewed corpus is publishable only with its licence obligations attached.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-e2e-'));
const words = ['zephyr', 'quartz', 'lantern', 'harbor', 'violet', 'engine', 'meadow', 'copper'];
const corpus = (name, source, extra = {}) => {
    const file = path.join(dir, `${name}.jsonl`);
    fs.writeFileSync(file, Array.from({ length: 16 }, (_, i) => JSON.stringify({
        song_id: `${name}-${i}`, source, usage_rights: 'CC-BY-4.0 (claimed by uploader)', artist: `Writer ${i}`, title: `Song ${i}`, url: `https://example.org/${name}/${i}`,
        lyrics: [0, 1, 2, 3].map((j) => `${words[(i + j) % 8]} ${name} light on the ${words[(i + 2 * j + 1) % 8]} road tonight\nwe ride the ${words[(i + j + 3) % 8]} wire until the ${words[(i + 5) % 8]} morning`).join('\n'),
        ...extra,
    })).join('\n'));
    return file;
};
const research = corpus('alpha', 'test-research');
const reviewed = corpus('beta', 'test-cc-by');
const sharealike = corpus('gamma', 'test-sa');
const pd = corpus('delta', 'test-pd');
const registry = path.join(dir, 'rights.json');
const approved = { status: 'approved', approved_by: 'Test Owner', approved_on: '2026-12-11' };
fs.writeFileSync(registry, JSON.stringify({ reviews: [
    { source: 'test-cc-by', license: 'cc-by-4.0', ...approved },
    { source: 'test-sa', license: 'cc-by-sa-4.0', ...approved },
    { source: 'test-pd', license: 'public-domain-us', ...approved },
    { source: 'test-research', license: 'cc-by-4.0', status: 'proposed', approved_by: null, approved_on: null },
] }));

process.env.DATA_DIR = dir;
process.env.LYRICS_CORPUS = `jsonl:${research}`;
process.env.LYRICS_WRITER = 'on';
process.env.LYRICS_SYSTEM = 'subline';
process.env.LYRICS_CANDIDATES = '4';
process.env.RIGHTS_REGISTRY = registry;
process.env.AUDIO_PROVIDER = 'elevenlabs'; // would be used if the guard failed
process.env.ELEVENLABS_API_KEY = 'not-a-real-key';
process.env.DEMO_MAX_DURATION = '5';
process.env.DAILY_CREDITS = '1000';

const { createApp } = await import('../server/app.js');
const { idle, isResearchOnly } = await import('../server/songs.js');
const { config } = await import('../server/config.js');
const { loadCorpus } = await import('../lyrics/corpus.js');

let server;
let base;
before(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

let cookie = '';
async function call(p, { method = 'GET', body } = {}) {
    const res = await fetch(base + p, { method, headers: { ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
}
async function make(description) {
    const before = new Set((await call('/songs')).body.songs.map((s) => s.id));
    const r = await call('/songs', { method: 'POST', body: { mode: 'simple', description } });
    assert.ok(r.status < 300, JSON.stringify(r.body));
    await idle();
    const made = (await call('/songs')).body.songs.filter((s) => !before.has(s.id));
    assert.ok(made.length >= 1, `no new song: ${JSON.stringify(r.body).slice(0, 300)}`);
    for (const s of made) assert.equal(s.status, 'ready', s.error || '');
    return made;
}
const fromCorpus = (lyrics, tag) => lyrics.split('\n').some((l) => l.includes(tag) && words.some((w) => l.includes(w)));

test('research corpus, writer on: corpus-derived lyrics, local audio only, no publish, remix inherits', async () => {
    await call('/me', { method: 'POST', body: { handle: 'e2e' } });
    const [s] = await make('night ride on the harbor road');
    assert.equal(s.writerMeta.source, 'subline');
    assert.equal(s.writerMeta.corpus, `jsonl:${research}`);
    assert.ok(fromCorpus(s.lyrics, 'alpha'), `lyrics not composed from the configured corpus:\n${s.lyrics}`);
    assert.equal(s.provider, 'demo');
    assert.equal(s.writerMeta.publication, 'research-only');
    assert.equal((await call(`/songs/${s.id}`, { method: 'PATCH', body: { isPublic: true } })).status, 403);
    const remix = await call('/songs', { method: 'POST', body: { parentId: s.id, style: 'house' } });
    assert.ok(remix.status < 300);
    await idle();
    const rm = (await call('/songs')).body.songs.filter((x) => x.parentId === s.id);
    assert.ok(rm.length >= 1);
    for (const x of rm) {
        assert.equal(x.provider, 'demo');
        assert.equal(x.writerMeta.publication, 'research-only');
        assert.equal(x.writerMeta.corpus, `jsonl:${research}`, 'remix lost its corpus provenance');
        assert.equal((await call(`/songs/${x.id}`, { method: 'PATCH', body: { isPublic: true } })).status, 403);
    }
});

test('a licence string alone never makes a corpus publishable; the reviewed registry does', () => {
    const r = loadCorpus(`jsonl:${research}`, { rightsRegistry: registry });
    assert.equal(r.publication, 'research-only');
    assert.match(Object.keys(r.rights.reasons)[0], /not approved/);
    const none = loadCorpus(`jsonl:${reviewed}`, { rightsRegistry: path.join(dir, 'missing.json') });
    assert.equal(none.publication, 'research-only');
    const ok = loadCorpus(`jsonl:${reviewed}`, { rightsRegistry: registry });
    assert.equal(ok.publication, 'allowed');
    assert.equal(ok.rights.attribution.length, ok.songs);
});

test('config change to a reviewed CC BY corpus: publishable with attribution; earlier research songs stay blocked', async () => {
    config.lyricsCorpus = `jsonl:${reviewed}`;
    config.forceProvider = 'demo'; // keep the test offline; the guard is what decides localOnly
    const [s] = await make('morning wire on the meadow');
    assert.equal(s.writerMeta.corpus, `jsonl:${reviewed}`);
    assert.ok(fromCorpus(s.lyrics, 'beta'), s.lyrics);
    assert.equal(s.writerMeta.rights.publication, 'allowed');
    assert.ok(s.credits.attribution.length > 0 && s.credits.attribution.every((a) => a.author && a.url && a.license === 'cc-by-4.0'));
    const pub = await call(`/songs/${s.id}`, { method: 'PATCH', body: { isPublic: true } });
    assert.equal(pub.status, 200, JSON.stringify(pub.body));
    assert.ok(pub.body.song?.credits || pub.body.credits);
    const old = (await call('/songs')).body.songs.filter((x) => x.writerMeta?.corpus === `jsonl:${research}`);
    assert.ok(old.length >= 2);
    for (const x of old) assert.equal((await call(`/songs/${x.id}`, { method: 'PATCH', body: { isPublic: true } })).status, 403, 'a research-only song became publishable after a config change');
    const rm = await call('/songs', { method: 'POST', body: { parentId: s.id, style: 'folk' } });
    assert.ok(rm.status < 300);
    await idle();
    const remix = (await call('/songs')).body.songs.find((x) => x.parentId === s.id);
    assert.deepEqual(remix.credits, s.credits, 'remix dropped the attribution it inherits');
});

test('share-alike corpus: output carries the SA licence', async () => {
    config.lyricsCorpus = `jsonl:${sharealike}`;
    const [s] = await make('copper engine at night');
    assert.equal(s.credits.output_license, 'cc-by-sa-4.0');
});

test('territory-limited licence: research-only until the deployment declares the territory', async () => {
    config.lyricsCorpus = `jsonl:${pd}`;
    config.publicationTerritory = null;
    const [a] = await make('violet harbor');
    assert.equal(a.writerMeta.publication, 'research-only');
    assert.equal((await call(`/songs/${a.id}`, { method: 'PATCH', body: { isPublic: true } })).status, 403);
    config.publicationTerritory = 'US';
    const [b] = await make('violet harbor again');
    assert.equal(b.writerMeta.publication, 'allowed');
    assert.equal((await call(`/songs/${b.id}`, { method: 'PATCH', body: { isPublic: true } })).status, 200);
});

test('switching back to a research corpus puts the server in research mode; content policy is recorded', async () => {
    config.lyricsCorpus = `jsonl:${research}`;
    config.forceProvider = null;
    config.lyricsContentPolicy = 'off';
    const [s] = await make('quartz lantern');
    assert.equal(s.provider, 'demo');
    assert.equal(s.writerMeta.content_policy, 'off');
    const anyAllowed = (await call('/songs')).body.songs.find((x) => x.writerMeta?.publication === 'allowed' && !x.isPublic);
    if (anyAllowed) assert.equal((await call(`/songs/${anyAllowed.id}`, { method: 'PATCH', body: { isPublic: true } })).status, 403);
});

test('legacy song from a jsonl corpus without reviewed rights fails closed', () => {
    config.lyricsCorpus = 'builtin';
    assert.equal(isResearchOnly({ writer_meta: JSON.stringify({ corpus: 'jsonl:old.jsonl', publication: 'allowed' }) }), true);
    assert.equal(isResearchOnly({ writer_meta: JSON.stringify({ corpus: 'builtin', publication: 'allowed' }) }), false);
    assert.equal(isResearchOnly({ writer_meta: null }), false);
});
