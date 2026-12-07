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

    // Computational lyric writer (zero LLM dependency): subline | deepbeat | template.
    // Set LYRICS_WRITER=off (or legacy CLAUDE_WRITER=off) to disable /api/write capability and use basic templates.
    lyricsWriter: (env.LYRICS_WRITER ?? env.CLAUDE_WRITER ?? 'on') !== 'off',
    lyricsSystem: env.LYRICS_SYSTEM || 'subline',
    lyricsCandidates: int(env.LYRICS_CANDIDATES, 8),

    // Demo synth output is capped so local dev stays snappy.
    demoMaxDuration: int(env.DEMO_MAX_DURATION, 60),
};
