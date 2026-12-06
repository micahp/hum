import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

test('Claude writer sends a structured-output request and parses the plan', async () => {
    let seen;
    const server = http.createServer((req, res) => {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
            seen = { url: req.url, headers: req.headers, body: JSON.parse(body) };
            const plan = { title: 'Sock Thief', style: 'funk, slap bass', lyrics: '[Verse 1]\nShe took my socks', sound_prompt: 'Funky slap bass, 105 BPM.' };
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({
                id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-5',
                content: [{ type: 'text', text: JSON.stringify(plan) }],
                stop_reason: 'end_turn', stop_sequence: null,
                usage: { input_tokens: 10, output_tokens: 10 },
            }));
        });
    });
    await new Promise((r) => server.listen(0, r));
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.CLAUDE_WRITER = 'on';
    try {
        const { planSong } = await import('../server/writer.js?claude');
        const plan = await planSong({ idea: 'my cat steals socks', style: 'funk', duration: 90 });
        assert.equal(plan.source, 'claude');
        assert.equal(plan.title, 'Sock Thief');
        assert.equal(plan.style, 'funk, slap bass');
        assert.match(plan.lyrics, /socks/);

        assert.match(seen.url, /^\/v1\/messages/);
        assert.match(seen.headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
        assert.equal(seen.body.model, 'claude-opus-5-5');
        assert.equal(seen.body.fallbacks, 'default');
        assert.equal(seen.body.output_config.effort, 'low');
        assert.equal(seen.body.output_config.format.type, 'json_schema');
        assert.deepEqual(Object.keys(seen.body.output_config.format.schema.properties).sort(), ['lyrics', 'sound_prompt', 'style', 'title']);
        assert.match(seen.body.messages[0].content, /my cat steals socks/);
    } finally {
        server.close();
    }
});
