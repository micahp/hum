import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const int = (v, d) => (v === undefined || v === '' ? d : Number.parseInt(v, 10));

const dataDir = path.resolve(root, env.DATA_DIR || 'data');

export const config = {
    root,
    port: int(env.PORT, 3000),
    dataDir,
    dbPath: env.DB_PATH || path.join(dataDir, 'hum.db'),
    publicDir: path.join(root, 'public'),

    // Credits: everyone gets a daily allowance; each take costs CREDITS_PER_TAKE.
    dailyCredits: int(env.DAILY_CREDITS, 50),
    creditsPerTake: int(env.CREDITS_PER_TAKE, 5),
    takesPerCreate: int(env.TAKES_PER_CREATE, 2),

    maxDuration: int(env.MAX_DURATION, 240),
    defaultDuration: int(env.DEFAULT_DURATION, 120),

    // Provider keys. With none set, the built-in demo synth makes the audio.
    stabilityKey: env.STABILITY_API_KEY || '',
    elevenlabsKey: env.ELEVENLABS_API_KEY || '',
    // Force a provider for every generation: demo | stability | elevenlabs
    forceProvider: env.AUDIO_PROVIDER || '',

    // Claude writes lyrics, titles and style tags. Set CLAUDE_WRITER=off to use templates.
    claudeWriter: env.CLAUDE_WRITER
        ? env.CLAUDE_WRITER !== 'off'
        : Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE),
    claudeModel: env.CLAUDE_MODEL || 'claude-opus-5-5',
    // Which lyrics system writes the words (see lyrics/systems.js): v0 | v1 | v2 | v3 | off.
    // off = one combined call for everything (the original writer).
    lyricsSystem: env.LYRICS_SYSTEM || 'v2',
    lyricsCandidates: int(env.LYRICS_CANDIDATES, 3),

    // Demo synth output is capped so local dev stays snappy.
    demoMaxDuration: int(env.DEMO_MAX_DURATION, 60),
};
