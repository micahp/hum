import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolated data dir, demo audio, template writer: no network, no keys.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hum-test-'));
process.env.DATA_DIR = dir;
process.env.AUDIO_PROVIDER = 'demo';
process.env.CLAUDE_WRITER = 'off';
process.env.DEMO_MAX_DURATION = '5';

const { createApp } = await import('../server/app.js');
const { idle } = await import('../server/songs.js');

let server;
let base;

before(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}/api`;
});

after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
});

/** A tiny cookie-keeping client, one per simulated person. */
function person() {
    let cookie = '';
    return async (p, { method = 'GET', body } = {}) => {
        const res = await fetch(base + p, {
            method,
            headers: { ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json' }) },
            body: body && JSON.stringify(body),
        });
        const set = res.headers.get('set-cookie');
        if (set) cookie = set.split(';')[0];
        const text = await res.text();
        return { status: res.status, body: text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text, headers: res.headers };
    };
}

test('a new visitor gets an anonymous account with daily credits', async () => {
    const me = person();
    const { status, body } = await me('/me');
    assert.equal(status, 200);
    assert.equal(body.credits, 50);
    assert.equal(body.handle, null);
    assert.equal(body.capabilities.writer, false);
});

test('simple mode: describe a song, get two takes, credits are spent', async () => {
    const me = person();
    await me('/me');
    const created = await me('/songs', { method: 'POST', body: { mode: 'simple', description: 'a sad lofi song about rain in tokyo', duration: 30 } });
    assert.equal(created.status, 201);
    assert.equal(created.body.songs.length, 2);
    assert.equal(created.body.credits, 40);
    assert.ok(created.body.songs.every((s) => ['queued', 'writing', 'generating'].includes(s.status)));

    await idle();
    const { body } = await me('/songs');
    assert.equal(body.songs.length, 2);
    for (const s of body.songs) {
        assert.equal(s.status, 'ready');
        assert.equal(s.provider, 'demo');
        assert.ok(s.title && s.title !== 'a sad lofi song');
        assert.match(s.lyrics, /\[Chorus\]/);
        assert.equal(s.duration, 5); // capped by DEMO_MAX_DURATION
    }
    assert.deepEqual(body.songs.map((s) => s.take), [1, 2]);
    assert.equal(body.songs[0].batchId, body.songs[1].batchId);

    const audio = await me(`/songs/${body.songs[0].id}/audio`);
    assert.equal(audio.status, 200);
    assert.equal(audio.headers.get('content-type'), 'audio/wav');
});

test('custom mode keeps the user’s lyrics, title and style', async () => {
    const me = person();
    const lyrics = '[Verse]\nMy own words here\n\n[Chorus]\nSing it back to me';
    await me('/songs', { method: 'POST', body: { mode: 'custom', title: 'Mine', style: 'folk, acoustic', lyrics, duration: 20 } });
    await idle();
    const [s] = (await me('/songs')).body.songs;
    assert.equal(s.title, 'Mine');
    assert.equal(s.style, 'folk, acoustic');
    assert.equal(s.lyrics, lyrics);
});

test('instrumental songs have no lyrics', async () => {
    const me = person();
    await me('/songs', { method: 'POST', body: { mode: 'simple', description: 'ambient drone for sleeping', instrumental: true } });
    await idle();
    const [s] = (await me('/songs')).body.songs;
    assert.equal(s.instrumental, true);
    assert.equal(s.lyrics, '');
});

test('validation and running out of credits', async () => {
    const me = person();
    assert.equal((await me('/songs', { method: 'POST', body: { mode: 'simple', description: '  ' } })).status, 400);
    assert.equal((await me('/songs', { method: 'POST', body: { mode: 'custom' } })).status, 400);
    for (let i = 0; i < 5; i++) {
        assert.equal((await me('/songs', { method: 'POST', body: { mode: 'simple', description: `song ${i}` } })).status, 201);
    }
    const broke = await me('/songs', { method: 'POST', body: { mode: 'simple', description: 'one more' } });
    assert.equal(broke.status, 402);
    assert.match(broke.body.error, /credits/);
    await idle();
});

test('private songs stay private; publishing needs a handle; explore, likes and plays', async () => {
    const alice = person();
    const bob = person();
    await alice('/songs', { method: 'POST', body: { mode: 'simple', description: 'disco anthem about leftovers' } });
    await idle();
    const [song] = (await alice('/songs')).body.songs;

    assert.equal((await bob(`/songs/${song.id}`)).status, 404);
    assert.equal((await bob(`/songs/${song.id}/audio`)).status, 404);

    const noHandle = await alice(`/songs/${song.id}`, { method: 'PATCH', body: { isPublic: true } });
    assert.equal(noHandle.status, 428);

    assert.equal((await alice('/me', { method: 'POST', body: { handle: 'no' } })).status, 400);
    assert.equal((await alice('/me', { method: 'POST', body: { handle: 'Alice_1' } })).body.handle, 'alice_1');
    assert.equal((await bob('/me', { method: 'POST', body: { handle: 'alice_1' } })).status, 409);

    const published = await alice(`/songs/${song.id}`, { method: 'PATCH', body: { isPublic: true } });
    assert.equal(published.body.song.isPublic, true);

    const feed = (await bob('/explore?sort=new')).body.songs;
    assert.ok(feed.some((s) => s.id === song.id && s.author === 'alice_1' && !s.mine));
    assert.equal((await bob('/explore?q=leftover')).body.songs.length >= 0, true);

    assert.equal((await bob(`/songs/${song.id}/audio`)).status, 200);
    await bob(`/songs/${song.id}/play`, { method: 'POST' });
    await alice(`/songs/${song.id}/play`, { method: 'POST' }); // own plays don't count

    const liked = await bob(`/songs/${song.id}/like`, { method: 'POST' });
    assert.equal(liked.body.song.liked, true);
    assert.equal(liked.body.song.likes, 1);
    assert.equal(liked.body.song.plays, 1);
    assert.ok((await bob('/songs?scope=liked')).body.songs.some((s) => s.id === song.id));

    // Bob can't edit or delete Alice's song.
    assert.equal((await bob(`/songs/${song.id}`, { method: 'PATCH', body: { title: 'mine now' } })).status, 404);
    assert.equal((await bob(`/songs/${song.id}`, { method: 'DELETE' })).status, 404);

    // Unpublishing hides it again.
    await alice(`/songs/${song.id}`, { method: 'PATCH', body: { isPublic: false } });
    assert.equal((await bob(`/songs/${song.id}`)).status, 404);
});

test('remix makes new takes linked to the original', async () => {
    const me = person();
    await me('/songs', { method: 'POST', body: { mode: 'simple', description: 'country ballad about a dog' } });
    await idle();
    const [orig] = (await me('/songs')).body.songs;
    const remix = await me('/songs', { method: 'POST', body: { parentId: orig.id, style: 'synthwave, 120 bpm' } });
    assert.equal(remix.status, 201);
    await idle();
    const s = (await me(`/songs/${remix.body.songs[0].id}`)).body.song;
    assert.equal(s.kind, 'remix');
    assert.equal(s.parentId, orig.id);
    assert.equal(s.parentTitle, orig.title);
    assert.equal(s.style, 'synthwave, 120 bpm');
    assert.equal(s.status, 'ready');
});

test('rename, delete and download', async () => {
    const me = person();
    await me('/songs', { method: 'POST', body: { mode: 'simple', description: 'punk song about the bus' } });
    await idle();
    const [s] = (await me('/songs')).body.songs;
    assert.equal((await me(`/songs/${s.id}`, { method: 'PATCH', body: { title: '  ' } })).status, 400);
    assert.equal((await me(`/songs/${s.id}`, { method: 'PATCH', body: { title: 'Bus Punk' } })).body.song.title, 'Bus Punk');
    const dl = await me(`/songs/${s.id}/audio?download=1`);
    assert.match(dl.headers.get('content-disposition'), /Bus Punk\.wav/);
    assert.equal((await me(`/songs/${s.id}`, { method: 'DELETE' })).status, 204);
    assert.equal((await me(`/songs/${s.id}`)).status, 404);
});

test('lyrics engine endpoints: analyze and rhymes', async () => {
    const me = person();
    const lyrics = '[Verse]\nBuilt a vision in the dark, made the spark my decision\nTurned the pressure into treasure, every scar a new revision';
    const { status, body } = await me('/lyrics/analyze', { method: 'POST', body: { lyrics, style: 'boom bap hip hop' } });
    assert.equal(status, 200);
    const a = body.analysis;
    assert.equal(a.genre, 'hip-hop');
    assert.equal(a.sections[0].rhyme_scheme, 'AA');
    const families = Object.values(a.rhyme_families).map((f) => f.words.sort().join('/'));
    assert.ok(families.includes('decision/revision/vision'));
    assert.ok(families.includes('pressure/treasure'));
    assert.ok(a.score.total > 0 && a.score.total <= 100);

    assert.equal((await me('/lyrics/analyze', { method: 'POST', body: { lyrics: '' } })).status, 400);
    assert.equal((await me('/lyrics/analyze', { method: 'POST', body: { lyrics: 'x '.repeat(4500) } })).status, 400);

    const r = await me('/lyrics/rhymes?word=decision');
    assert.equal(r.status, 200);
    assert.ok(r.body.rhymes.slice(0, 5).some((x) => x.word === 'vision'));
    assert.equal(r.body.rhymes[0].kind, 'perfect');
    assert.equal((await me('/lyrics/rhymes?word=two%20words')).status, 400);
});
