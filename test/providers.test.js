import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSections, compositionPlan } from '../server/providers/elevenlabs.js';
import { renderDemo } from '../server/providers/demo.js';
import { templatePlan } from '../server/writer.js';
import { config } from '../server/config.js';
import { chooseProvider } from '../server/providers/index.js';

test('lyrics split into sections for the vocals model', () => {
    const sections = parseSections('no marker first\n\n[Verse 1]\na\nb\n\n[Chorus]\nc\n[Outro]\n');
    assert.deepEqual(sections.map((s) => s.name), ['Verse', 'Verse 1', 'Chorus', 'Outro']);
    assert.deepEqual(sections[1].lines, ['a', 'b']);
});

test('composition plan respects ElevenLabs limits', () => {
    const lyrics = `[Verse]\n${Array.from({ length: 40 }, (_, i) => `line ${i} ${'x'.repeat(250)}`).join('\n')}\n[Chorus]\nhook`;
    const plan = compositionPlan({ style: 'pop, bright, female vocals', lyrics, duration: 600 });
    assert.deepEqual(plan.positive_global_styles, ['pop', 'bright', 'female vocals']);
    for (const s of plan.sections) {
        assert.ok(s.duration_ms >= 3000 && s.duration_ms <= 120000);
        assert.ok(s.lines.length <= 30);
        assert.ok(s.lines.every((l) => l.length <= 200));
    }
});

test('demo synth renders a valid, non-silent, deterministic WAV', () => {
    const a = renderDemo({ prompt: 'house 124 bpm', duration: 5, seed: 42 });
    const b = renderDemo({ prompt: 'house 124 bpm', duration: 5, seed: 42 });
    assert.equal(a.audio.toString('ascii', 0, 4), 'RIFF');
    assert.equal(a.audio.length, 44 + 5 * 22050 * 2);
    assert.ok(a.audio.equals(b.audio));
    let peak = 0;
    for (let i = 44; i < a.audio.length; i += 2) peak = Math.max(peak, Math.abs(a.audio.readInt16LE(i)));
    assert.ok(peak > 3000);
});

test('template writer works offline and respects instrumental', () => {
    const p = templatePlan({ idea: 'a lofi song about my cat who steals socks' });
    assert.match(p.title, /Cat/);
    assert.match(p.style, /lo-fi/);
    assert.match(p.lyrics, /\[Chorus\]/);
    assert.equal(templatePlan({ idea: 'x', instrumental: true }).lyrics, '');
});

test('provider routing', () => {
    const saved = { s: config.stabilityKey, e: config.elevenlabsKey, f: config.forceProvider };
    try {
        config.forceProvider = '';
        config.stabilityKey = '';
        config.elevenlabsKey = '';
        assert.equal(chooseProvider({ wantsVocals: true, remix: false }).provider.name, 'demo');

        config.stabilityKey = 'k';
        assert.deepEqual(pick({ wantsVocals: true, remix: false }), ['stability', false]); // instrumental bed
        assert.deepEqual(pick({ wantsVocals: false, remix: true }), ['stability', false]);

        config.elevenlabsKey = 'k';
        assert.deepEqual(pick({ wantsVocals: true, remix: false }), ['elevenlabs', true]);
        assert.deepEqual(pick({ wantsVocals: false, remix: false }), ['stability', false]);

        config.stabilityKey = '';
        assert.deepEqual(pick({ wantsVocals: false, remix: false }), ['elevenlabs', false]);
    } finally {
        config.stabilityKey = saved.s;
        config.elevenlabsKey = saved.e;
        config.forceProvider = saved.f;
    }
    function pick(job) {
        const r = chooseProvider(job);
        return [r.provider.name, r.vocals];
    }
});

test('Stable Audio: submits multipart form, polls results until 200', async () => {
    const { stability } = await import('../server/providers/stability.js');
    const calls = [];
    const real = globalThis.fetch;
    let polls = 0;
    globalThis.fetch = async (url, init = {}) => {
        calls.push({ url, init });
        if (url.endsWith('/text-to-audio')) return new Response(JSON.stringify({ id: 'a'.repeat(64) }), { status: 202 });
        if (url.includes('/audio/results/')) {
            polls++;
            if (polls < 2) return new Response(JSON.stringify({ id: 'a'.repeat(64), status: 'in-progress' }), { status: 202 });
            return new Response(Buffer.from('ID3fake'), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
        }
        throw new Error(`unexpected ${url}`);
    };
    config.stabilityKey = 'sk-test';
    try {
        const out = await stability.generate({ prompt: 'warm house, 124 bpm. Instrumental.', duration: 90.4, seed: 7 });
        assert.equal(out.ext, 'mp3');
        assert.equal(out.audio.toString(), 'ID3fake');
        const submit = calls[0];
        assert.equal(submit.url, 'https://api.stability.ai/v2beta/audio/stable-audio/text-to-audio');
        assert.equal(submit.init.headers.authorization, 'Bearer sk-test');
        const form = submit.init.body;
        assert.equal(form.get('model'), 'stable-audio-3');
        assert.equal(form.get('duration'), '90');
        assert.equal(form.get('output_format'), 'mp3');
        assert.equal(form.get('seed'), '8');
        assert.match(calls.at(-1).url, /\/v2beta\/audio\/results\/a{64}$/);
    } finally {
        globalThis.fetch = real;
        config.stabilityKey = '';
    }
});

test('Stable Audio: moderation errors become friendly messages', async () => {
    const { stability } = await import('../server/providers/stability.js');
    const real = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ name: 'content_moderation', errors: ['flagged'] }), { status: 403 });
    try {
        await assert.rejects(stability.generate({ prompt: 'x', duration: 10, seed: 1 }), (err) => /moderation/.test(err.userMessage));
    } finally {
        globalThis.fetch = real;
    }
});

test('ElevenLabs: sung lyrics go through a composition plan', async () => {
    const { elevenlabs } = await import('../server/providers/elevenlabs.js');
    const real = globalThis.fetch;
    let sent;
    globalThis.fetch = async (url, init) => {
        sent = { url, init, body: JSON.parse(init.body) };
        return new Response(Buffer.from('mp3'), { status: 200 });
    };
    config.elevenlabsKey = 'xi-test';
    try {
        await elevenlabs.generate({ prompt: 'p', style: 'soul, horns', lyrics: '[Verse]\nhello\n[Chorus]\nworld', duration: 60, vocals: true });
        assert.match(sent.url, /^https:\/\/api\.elevenlabs\.io\/v1\/music/);
        assert.equal(sent.init.headers['xi-api-key'], 'xi-test');
        assert.equal(sent.body.model_id, 'music_v1');
        assert.equal(sent.body.prompt, undefined);
        assert.deepEqual(sent.body.composition_plan.sections.map((s) => s.lines), [['hello'], ['world']]);

        await elevenlabs.generate({ prompt: 'ambient pads', style: '', lyrics: '', duration: 30, vocals: false });
        assert.equal(sent.body.force_instrumental, true);
        assert.equal(sent.body.music_length_ms, 30000);
    } finally {
        globalThis.fetch = real;
        config.elevenlabsKey = '';
    }
});
