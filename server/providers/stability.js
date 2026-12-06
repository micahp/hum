// Stable Audio 3 (Stability AI). Instrumental text-to-audio and audio-to-audio.
// Both endpoints are asynchronous: submit returns a generation id, then poll
// GET /v2beta/audio/results/{id} until it answers 200 with the audio bytes.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { ProviderError } from './errors.js';

const BASE = 'https://api.stability.ai/v2beta';
const POLL_MS = 4000;
const TIMEOUT_MS = 10 * 60 * 1000;

function headers(extra = {}) {
    return {
        authorization: `Bearer ${config.stabilityKey}`,
        'stability-client-id': 'hum',
        ...extra,
    };
}

async function errorFrom(res) {
    let body = {};
    try { body = await res.json(); } catch { /* non-JSON */ }
    const detail = Array.isArray(body.errors) ? body.errors.join('; ') : body.message || res.statusText;
    const friendly = {
        400: 'The audio request was invalid.',
        403: 'That prompt was flagged by content moderation. Try rewording it.',
        404: 'The generation expired before it could be fetched.',
        422: body.name === 'copyrighted_content'
            ? 'That prompt looks like it references copyrighted material. Describe the sound instead of naming songs or artists.'
            : 'The audio model only supports English prompts and original material.',
        429: 'The audio service is busy. Try again in a minute.',
    }[res.status] || 'The audio service had a problem. Try again.';
    return new ProviderError(`Stability ${res.status} ${body.name || ''}: ${detail}`, {
        status: res.status,
        userMessage: friendly,
        retryable: res.status === 429 || res.status >= 500,
    });
}

function seedValue(seed) {
    // Stability accepts 0..4294967294; 0 means random, so keep ours non-zero.
    return String((seed % 4294967294) + 1);
}

async function submit(endpoint, form) {
    const res = await fetch(`${BASE}/audio/stable-audio/${endpoint}`, {
        method: 'POST',
        headers: headers({ accept: 'application/json' }),
        body: form,
    });
    if (res.status !== 202 && res.status !== 200) throw await errorFrom(res);
    const body = await res.json();
    if (!body.id) throw new ProviderError('Stability returned no generation id');
    return body.id;
}

async function poll(id, { signal } = {}) {
    const started = Date.now();
    while (Date.now() - started < TIMEOUT_MS) {
        if (signal?.aborted) throw new ProviderError('Cancelled');
        const res = await fetch(`${BASE}/audio/results/${id}`, { headers: headers({ accept: 'audio/*' }) });
        if (res.status === 200) {
            const contentType = res.headers.get('content-type') || 'audio/mpeg';
            const audio = Buffer.from(await res.arrayBuffer());
            return { audio, contentType, ext: contentType.includes('wav') ? 'wav' : 'mp3' };
        }
        if (res.status !== 202) throw await errorFrom(res);
        await new Promise((r) => setTimeout(r, POLL_MS));
    }
    throw new ProviderError('Stability generation timed out', { userMessage: 'Generation took too long. Try again.' });
}

export const stability = {
    name: 'stability',
    async generate({ prompt, duration, seed }) {
        const form = new FormData();
        form.set('prompt', prompt.slice(0, 10000));
        form.set('model', 'stable-audio-3');
        form.set('duration', String(Math.max(1, Math.min(380, Math.round(duration)))));
        form.set('seed', seedValue(seed));
        form.set('output_format', 'mp3');
        const id = await submit('text-to-audio', form);
        return { ...(await poll(id)), duration };
    },
    async remix({ prompt, duration, seed, sourcePath, strength = 0.7 }) {
        const form = new FormData();
        const bytes = await fs.readFile(sourcePath);
        const ext = path.extname(sourcePath).slice(1) || 'mp3';
        form.set('audio', new Blob([bytes], { type: ext === 'wav' ? 'audio/wav' : 'audio/mpeg' }), `source.${ext}`);
        form.set('prompt', prompt.slice(0, 10000));
        form.set('model', 'stable-audio-3');
        form.set('duration', String(Math.max(1, Math.min(380, Math.round(duration)))));
        form.set('seed', seedValue(seed));
        form.set('strength', String(Math.max(0, Math.min(1, strength))));
        form.set('output_format', 'mp3');
        const id = await submit('audio-to-audio', form);
        return { ...(await poll(id)), duration };
    },
};
