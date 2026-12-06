import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// A stand-in Messages API that answers by the requested output schema.
function mockApi() {
    const seen = [];
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
            const parsed = JSON.parse(body);
            seen.push({ url: req.url, headers: req.headers, body: parsed });
            const props = Object.keys(parsed.output_config.format.schema.properties).sort().join(',');
            let out;
            if (props === 'lyrics,title') {
                const n = seen.filter((s) => Object.keys(s.body.output_config.format.schema.properties).sort().join(',') === 'lyrics,title').length;
                // Draft 2 rhymes properly, so the analyzer should pick it.
                out = n === 2
                    ? { title: 'Sock Thief', lyrics: '[Verse 1]\nShe took my socks and ran away\nShe hides them where the kittens play\nI find them in the flower bed\nI find them underneath the shed\n\n[Chorus]\nSock thief, sock thief, where did they go\nSock thief, sock thief, I\'ll never know\nSock thief, sock thief, where did they go\nSock thief, sock thief, I\'ll never know' }
                    : { title: 'Laundry Day', lyrics: '[Verse 1]\nShe took my socks\nOne by one across the floor\nNothing matches anymore\nThe cat is happy\n\n[Chorus]\nLaundry day again' };
            } else if (props === 'sound_prompt,style,title') {
                out = { title: 'Socks', style: 'funk, slap bass', sound_prompt: 'Funky slap bass, 105 BPM.' };
            } else {
                out = { title: 'Sock Thief', style: 'funk, slap bass', lyrics: '[Verse 1]\nShe took my socks', sound_prompt: 'Funky slap bass, 105 BPM.' };
            }
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({
                id: `msg_${seen.length}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5',
                content: [{ type: 'text', text: JSON.stringify(out) }],
                stop_reason: 'end_turn', stop_sequence: null,
                usage: { input_tokens: 100, output_tokens: 50 },
            }));
        });
    });
    return { server, seen };
}

test('Claude writer: lyrics engine (v2) writes the words, a parallel call styles the song', async () => {
    const { server, seen } = mockApi();
    await new Promise((r) => server.listen(0, r));
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.CLAUDE_WRITER = 'on';
    process.env.LYRICS_SYSTEM = 'v2';
    process.env.LYRICS_CANDIDATES = '3';
    try {
        const { planSong } = await import('../server/writer.js?claude');
        const plan = await planSong({ idea: 'my cat steals socks', style: 'funk', duration: 90 });
        assert.equal(plan.source, 'claude');
        assert.equal(plan.title, 'Sock Thief', 'title comes from the winning lyric draft');
        assert.match(plan.lyrics, /flower bed/, 'the analyzer picks the draft that rhymes and repeats its hook');
        assert.equal(plan.style, 'funk, slap bass');
        assert.equal(plan.sound_prompt, 'Funky slap bass, 105 BPM.');
        assert.equal(plan.lyrics_info.system, 'v2');
        assert.ok(plan.lyrics_info.score > 50);

        assert.equal(seen.length, 4, '3 lyric candidates + 1 style call');
        for (const s of seen) {
            assert.match(s.url, /^\/v1\/messages/);
            assert.match(s.headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
            assert.equal(s.body.model, 'claude-opus-5-5');
            assert.equal(s.body.fallbacks, 'default');
            assert.equal(s.body.output_config.format.type, 'json_schema');
            assert.equal(s.body.temperature, undefined);
        }
        const drafts = seen.filter((s) => 'lyrics' in s.body.output_config.format.schema.properties);
        assert.equal(drafts.length, 3);
        assert.equal(new Set(drafts.map((d) => d.body.messages[0].content)).size, 3, 'each candidate gets a different angle');
        assert.match(drafts[0].body.messages[0].content, /my cat steals socks/);
        assert.match(drafts[0].body.messages[0].content, /Verse 1, Chorus, Verse 2, Chorus/, 'structure sized to a 90s song');
        assert.match(drafts[0].body.system, /funk|soul/i, 'genre craft notes in the system prompt');

        // User-supplied lyrics skip the engine: one combined call that keeps them.
        seen.length = 0;
        const own = await planSong({ lyrics: '[Verse]\nMy own words here', style: 'funk' });
        assert.equal(seen.length, 1);
        assert.deepEqual(Object.keys(seen[0].body.output_config.format.schema.properties).sort(), ['lyrics', 'sound_prompt', 'style', 'title']);
        assert.equal(own.lyrics, '[Verse]\nMy own words here');
    } finally {
        server.close();
    }
});
