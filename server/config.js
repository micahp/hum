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
    // Generation corpus the app composes from: builtin | mcflow-train | mcflow-all | jsonl:<path>
    // (see lyrics/corpus.js). A corpus that fails to load is an error, never a silent fallback.
    // MCFlow lyrics are copyrighted: use the MCFlow corpora for research runs, not public songs.
    lyricsCorpus: env.LYRICS_CORPUS || 'builtin',
    // Generation-time content policy (lyrics/content.js): slurs | off. Corpora on disk stay unfiltered.
    lyricsContentPolicy: env.LYRICS_CONTENT_POLICY || 'slurs',
    // Where published songs are offered (e.g. US). Territory-limited licences (public-domain-us) are
    // publishable only when this matches. Unset = no territory-limited source is publishable.
    publicationTerritory: env.PUBLICATION_TERRITORY || null,
    rightsRegistry: env.RIGHTS_REGISTRY || null,
    spitfireCorpus: env.SPITFIRE_CORPUS || 'builtin',
    spitfireResearchLocal: env.SPITFIRE_RESEARCH_LOCAL === '1',
    // Interface to listen on. Unset = every interface. In research mode (a research-only corpus is served)
    // the server binds loopback and refuses any other HOST (server/access.js).
    host: env.HOST || null,
    mcflowDir: path.resolve(root, env.MCFLOW_DIR || path.join('data', 'mcflow', 'Humdrum')),

    // Demo synth output is capped so local dev stays snappy.
    demoMaxDuration: int(env.DEMO_MAX_DURATION, 60),
};
