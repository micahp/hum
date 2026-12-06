// ElevenLabs Music: the vocals provider. Sung lyrics go through a composition
// plan (music_v1 sections with lyric lines); instrumentals use a plain prompt.
import { config } from '../config.js';
import { ProviderError } from './errors.js';

const URL = 'https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128';

/** Split "[Verse 1]\nline\nline\n\n[Chorus]..." into sections. */
export function parseSections(lyrics) {
    const sections = [];
    let current = null;
    for (const raw of lyrics.split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        const marker = line.match(/^\[(.+?)\]$/);
        if (marker) {
            current = { name: marker[1].slice(0, 100), lines: [] };
            sections.push(current);
        } else {
            if (!current) {
                current = { name: 'Verse', lines: [] };
                sections.push(current);
            }
            current.lines.push(line.slice(0, 200));
        }
    }
    return sections.filter((s) => s.lines.length || /intro|outro|instrumental|solo|break/i.test(s.name));
}

export function compositionPlan({ style, lyrics, duration }) {
    const tags = style.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 8);
    let sections = parseSections(lyrics);
    if (!sections.length) sections = [{ name: 'Verse', lines: [] }];

    // Weight section length by line count so lyric-heavy sections get room.
    const totalMs = Math.max(10000, Math.min(600000, Math.round(duration * 1000)));
    const weights = sections.map((s) => Math.max(2, s.lines.length));
    const sum = weights.reduce((a, b) => a + b, 0);

    return {
        positive_global_styles: tags.length ? tags : ['pop'],
        negative_global_styles: [],
        sections: sections.map((s, i) => ({
            section_name: s.name,
            positive_local_styles: [],
            negative_local_styles: [],
            duration_ms: Math.max(3000, Math.min(120000, Math.round((totalMs * weights[i]) / sum))),
            lines: s.lines.slice(0, 30),
        })),
    };
}

async function call(body) {
    const res = await fetch(URL, {
        method: 'POST',
        headers: { 'xi-api-key': config.elevenlabsKey, 'content-type': 'application/json', accept: 'audio/mpeg' },
        body: JSON.stringify(body),
    });
    if (!res.ok) {
        let detail = '';
        try { detail = JSON.stringify(await res.json()); } catch { /* non-JSON */ }
        throw new ProviderError(`ElevenLabs ${res.status}: ${detail}`, {
            status: res.status,
            userMessage: res.status === 422 || res.status === 400
                ? 'The vocals model rejected this request. Try rewording the lyrics or style.'
                : res.status === 429 ? 'The vocals service is busy. Try again in a minute.' : 'The vocals service had a problem. Try again.',
            retryable: res.status === 429 || res.status >= 500,
        });
    }
    return { audio: Buffer.from(await res.arrayBuffer()), contentType: 'audio/mpeg', ext: 'mp3' };
}

export const elevenlabs = {
    name: 'elevenlabs',
    async generate({ prompt, style, lyrics, duration, vocals }) {
        if (vocals && lyrics.trim()) {
            return { ...(await call({ model_id: 'music_v1', composition_plan: compositionPlan({ style, lyrics, duration }) })), duration };
        }
        return {
            ...(await call({
                model_id: 'music_v1',
                prompt: prompt.slice(0, 4000),
                music_length_ms: Math.max(3000, Math.min(600000, Math.round(duration * 1000))),
                force_instrumental: !vocals,
            })),
            duration,
        };
    },
};
