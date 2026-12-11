// Research-only corpora must never reach public publication or an external audio provider.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-guard-'));
const corpusFile = path.join(dir, 'research.jsonl');
fs.writeFileSync(corpusFile, Array.from({ length: 8 }, (_, i) => JSON.stringify({
    song_id: `r${i}`, source: 'test', usage_rights: 'research-only: copyrighted test lyrics',
    lyrics: `silver engine ${i} humming under winter stars\nheavy rain on the ${i} window of the bar`,
})).join('\n'));
process.env.DATA_DIR = dir;
process.env.LYRICS_CORPUS = `jsonl:${corpusFile}`;
process.env.CLAUDE_WRITER = 'off';
process.env.AUDIO_PROVIDER = 'elevenlabs'; // would be used if the guard failed
process.env.ELEVENLABS_API_KEY = 'not-a-real-key';
process.env.DEMO_MAX_DURATION = '5';

const { createApp } = await import('../server/app.js');
const { idle } = await import('../server/songs.js');
const { chooseProvider } = await import('../server/providers/index.js');
const { corpusRights } = await import('../lyrics/rights.js');

let server;
let base;
before(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const call = (() => {
    let cookie = '';
    return async (p, { method = 'GET', body } = {}) => {
        const res = await fetch(base + p, { method, headers: { ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
        const set = res.headers.get('set-cookie');
        if (set) cookie = set.split(';')[0];
        const text = await res.text();
        return { status: res.status, body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
    };
})();

test('publication needs an approved review: licence strings and proposed reviews fail closed', () => {
    const reg = { reviews: [
        { source: 'pd', license: 'public-domain-us', status: 'approved', approved_by: 'X', approved_on: '2026-12-11' },
        { source: 'cc', license: 'cc-by-4.0', status: 'proposed' },
        { source: 'nc', license: 'cc-by-nc-4.0', status: 'approved', approved_by: 'X', approved_on: '2026-12-11' },
        { source: 'by', license: 'cc-by-4.0', status: 'approved', approved_by: 'X', approved_on: '2026-12-11' },
    ] };
    assert.equal(corpusRights([{ source: 'pd' }], { registry: reg, territory: 'US' }).publication, 'allowed');
    assert.equal(corpusRights([{ source: 'pd' }], { registry: reg }).publication, 'research-only', 'territory undeclared');
    assert.equal(corpusRights([{ source: 'cc', artist: 'a', title: 't', url: 'u' }], { registry: reg }).publication, 'research-only', 'proposed review');
    assert.equal(corpusRights([{ source: 'nc', artist: 'a', title: 't', url: 'u' }], { registry: reg }).publication, 'research-only', 'non-commercial');
    assert.equal(corpusRights([{ source: 'by', artist: 'a', title: 't' }], { registry: reg }).publication, 'research-only', 'attribution incomplete');
    assert.equal(corpusRights([{ source: 'unknown' }], { registry: reg }).publication, 'research-only');
    assert.equal(corpusRights([], { registry: reg }).publication, 'research-only');
});

test('localOnly wins over AUDIO_PROVIDER and keys', () => {
    assert.equal(chooseProvider({ wantsVocals: true, remix: false, localOnly: true }).provider.name, 'demo');
    assert.equal(chooseProvider({ wantsVocals: true, remix: true, localOnly: true }).provider.name, 'demo');
    assert.equal(chooseProvider({ wantsVocals: true, remix: false }).provider.name, 'elevenlabs');
});

test('a server on a research-only corpus renders locally and refuses to publish, user lyrics included', async () => {
    await call('/me', { method: 'POST', body: { handle: 'guarded' } });
    await call('/songs', { method: 'POST', body: { mode: 'simple', description: 'night drive' } });
    await call('/songs', { method: 'POST', body: { mode: 'custom', style: 'folk', lyrics: '[Verse]\nsilver engine humming under winter stars' } });
    await idle();
    const songs = (await call('/songs')).body.songs;
    assert.ok(songs.length >= 2);
    for (const s of songs) {
        assert.equal(s.status, 'ready', `take failed: ${s.error || ''}`);
        assert.equal(s.provider, 'demo', 'research-only lyrics went to an external provider');
        assert.equal(s.writerMeta.publication, 'research-only');
        const pub = await call(`/songs/${s.id}`, { method: 'PATCH', body: { isPublic: true } });
        assert.equal(pub.status, 403);
    }
    const remix = await call('/songs', { method: 'POST', body: { parentId: songs[0].id, style: 'house' } });
    assert.ok(remix.status < 300, JSON.stringify(remix.body));
    await idle();
    const all = (await call('/songs')).body.songs;
    const rm = all.filter((s) => s.parentId === songs[0].id || s.kind === 'remix');
    assert.ok(rm.length > 0);
    for (const s of rm) { assert.equal(s.provider, 'demo'); assert.equal(s.writerMeta.publication, 'research-only'); }
    assert.equal((await call('/explore')).body?.songs?.length ?? 0, 0);
});
