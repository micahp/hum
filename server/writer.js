// The songwriter: turns a one-line idea into a title, style tags, lyrics and a
// sound-design prompt for the audio model. Uses Claude when credentials are
// configured, otherwise a small template so the app still works offline.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { config } from './config.js';

const SongPlan = z.object({
    title: z.string().describe('Short, evocative song title, 1-5 words, no quotes'),
    style: z.string().describe('Comma-separated genre and style tags, 3-6 tags, lowercase, e.g. "lo-fi hip hop, dusty drums, mellow"'),
    lyrics: z.string().describe('Full lyrics with section markers on their own lines like [Verse 1], [Chorus], [Bridge]. Empty string if instrumental.'),
    sound_prompt: z.string().describe('One or two sentences for an instrumental music model: instruments, tempo in BPM, mood, production texture, genre. No lyrics, no artist names.'),
});

const SYSTEM = `You are the in-house songwriter for hum, an app where people make songs from a short idea.

Write original material only. Never reproduce or closely paraphrase existing copyrighted lyrics, and never name real artists in the style tags or sound prompt; describe the sound instead (e.g. "breathy female vocal, 90s trip-hop" rather than an artist's name).

Lyrics: singable, concrete imagery, natural rhymes and internal rhythm, a chorus with a memorable hook that repeats. Keep lines under about 10 words. Use section markers on their own lines: [Intro], [Verse 1], [Pre-Chorus], [Chorus], [Verse 2], [Bridge], [Outro]. Size the lyrics to the requested length: about 2 sections per minute.

If the user supplies their own lyrics, keep them exactly and only fill in the other fields. If the song is instrumental, return an empty lyrics string.`;

let client = null;
function getClient() {
    if (!client) client = new Anthropic();
    return client;
}

export function writerEnabled() {
    return config.claudeWriter;
}

/**
 * @param {{ idea?: string, title?: string, style?: string, lyrics?: string, instrumental?: boolean, duration?: number }} input
 * @returns {Promise<{ title: string, style: string, lyrics: string, sound_prompt: string, source: 'claude' | 'template' }>}
 */
export async function planSong(input) {
    if (!writerEnabled()) return { ...templatePlan(input), source: 'template' };
    try {
        return { ...(await claudePlan(input)), source: 'claude' };
    } catch (err) {
        console.warn('[writer] Claude unavailable, using template:', describeError(err));
        return { ...templatePlan(input), source: 'template' };
    }
}

async function claudePlan({ idea = '', title = '', style = '', lyrics = '', instrumental = false, duration = 120 }) {
    const brief = [
        idea && `Idea: ${idea}`,
        title && `Title (keep it): ${title}`,
        style && `Style (keep these tags, you may add 1-2): ${style}`,
        lyrics && `User's lyrics (keep exactly):\n${lyrics}`,
        `Instrumental: ${instrumental ? 'yes' : 'no'}`,
        `Length: about ${Math.round(duration)} seconds`,
    ].filter(Boolean).join('\n');

    const response = await getClient().beta.messages.parse({
        model: config.claudeModel,
        max_tokens: 4000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low', format: betaZodOutputFormat(SongPlan) },
        system: SYSTEM,
        messages: [{ role: 'user', content: brief }],
    });

    if (response.stop_reason === 'refusal') {
        throw new Error(`Writer declined: ${response.stop_details?.explanation || 'refusal'}`);
    }
    const plan = response.parsed_output;
    if (!plan) throw new Error(`No structured output (stop_reason ${response.stop_reason})`);

    return {
        title: (title || plan.title).trim().slice(0, 80),
        style: (style ? mergeTags(style, plan.style) : plan.style).slice(0, 200),
        lyrics: instrumental ? '' : (lyrics || plan.lyrics).trim(),
        sound_prompt: plan.sound_prompt.trim(),
    };
}

function describeError(err) {
    if (err instanceof Anthropic.AuthenticationError) return 'authentication failed (check ANTHROPIC_API_KEY)';
    if (err instanceof Anthropic.RateLimitError) return 'rate limited';
    if (err instanceof Anthropic.APIError) return `API error ${err.status}: ${err.message}`;
    return err?.message || String(err);
}

function mergeTags(a, b) {
    const seen = new Set();
    return [...a.split(','), ...b.split(',')]
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t && !seen.has(t) && seen.add(t))
        .slice(0, 7)
        .join(', ');
}

// ---------- Template fallback ----------

const STOP = new Set('a an the of and or to in on at for with about from my your our his her their song songs track tune that this these is are was it its be make me some who what when where how why all just like into over very really'.split(' '));

function keywords(text) {
    return (text.toLowerCase().match(/[a-z']+/g) || []).filter((w) => w.length > 2 && !STOP.has(w));
}

function titleCase(words) {
    return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

const GENRES = ['indie pop', 'lo-fi hip hop', 'synthwave', 'acoustic folk', 'house', 'r&b', 'rock', 'ambient', 'jazz', 'trap', 'country', 'drum and bass', 'funk', 'soul', 'reggaeton', 'punk', 'disco', 'cinematic'];

const GENRE_ALIASES = { lofi: 'lo-fi hip hop', 'lo-fi': 'lo-fi hip hop', 'hip hop': 'lo-fi hip hop', rap: 'trap', dnb: 'drum and bass', rnb: 'r&b', edm: 'house', techno: 'house', orchestral: 'cinematic', folk: 'acoustic folk', synth: 'synthwave' };

export function templatePlan({ idea = '', title = '', style = '', lyrics = '', instrumental = false }) {
    const words = keywords(`${idea} ${title}`);
    const lower = `${idea} ${style}`.toLowerCase();
    const alias = Object.entries(GENRE_ALIASES).find(([k]) => new RegExp(`\\b${k}\\b`).test(lower));
    const genre = GENRES.find((g) => lower.includes(g)) || alias?.[1] || '';
    const finalTitle = title || (words.length ? titleCase(words.slice(0, 3)) : 'Untitled Hum');
    const finalStyle = style || [genre || 'indie pop', /sad|lonely|rain|night|miss/.test(lower) ? 'melancholy' : 'uplifting', 'warm', 'modern production'].join(', ');
    const subject = words.slice(0, 2).join(' ') || 'this feeling';

    const generated = `[Verse 1]
Woke up with ${subject} on my mind
Street lights humming out of time
Every little thing I left behind
Keeps on calling, keeps on calling

[Chorus]
Oh, ${subject}, don't let go
Turn it up and take it slow
Everything I'll ever know
Sounds like ${subject}

[Verse 2]
Windows down and the radio low
Counting stars that I used to know
If you're leaving, then leave it slow
I'll be singing, I'll be singing

[Chorus]
Oh, ${subject}, don't let go
Turn it up and take it slow
Everything I'll ever know
Sounds like ${subject}`;

    return {
        title: finalTitle.slice(0, 80),
        style: finalStyle,
        lyrics: instrumental ? '' : (lyrics || generated),
        sound_prompt: `${finalStyle}. ${idea}`.trim(),
    };
}
