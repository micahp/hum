// The songwriter: turns a one-line idea into a title, style tags, lyrics and a
// sound-design prompt for the audio model using the local computational
// sub-line lyric composer (zero external LLM or Claude API dependency).
import { config } from './config.js';
import { ANALYZER_VERSION, analyze } from '../lyrics/analyze.js';
import { buildCompositionPool, compose, SYSTEMS } from '../lyrics/compose.js';
import { loadCorpus } from '../lyrics/corpus.js';
import { filterPool } from '../lyrics/content.js';

export function writerEnabled() {
    return config.lyricsWriter;
}

// The composition pool for the configured generation corpus, built once per corpus id.
// The benchmark builds its pool the same way (bench/run.js), so app and benchmark compose
// from the same lines when they name the same corpus.
let cached = null;
export function generationCorpus() {
    const spec = config.lyricsCorpus;
    const policy = config.lyricsContentPolicy;
    const rightsKey = `${config.publicationTerritory}|${config.rightsRegistry}`;
    if (cached?.spec !== spec || cached?.policy !== policy || cached?.rightsKey !== rightsKey) {
        const corpus = loadCorpus(spec, { mcflowDir: config.mcflowDir, territory: config.publicationTerritory, rightsRegistry: config.rightsRegistry || undefined });
        const base = cached?.spec === spec ? cached.basePool : buildCompositionPool(corpus.rawLines);
        cached = { spec, policy, rightsKey, corpus, basePool: base, pool: filterPool(base, policy) };
    }
    return cached;
}

/**
 * 'research-only' when the configured corpus may not be published (lyrics/corpus.js). Then the whole
 * server is in research mode: every song it writes, including user-typed lyrics (they may have been
 * copied from /api/write), is research-only, cannot be published and renders on the local synth only.
 */
export function corpusPublication() {
    return generationCorpus().corpus.publication || 'research-only';
}

/** The obligations a song inherits from its corpus: licence of the output and attribution list. */
export function corpusRightsInfo(corpus = generationCorpus().corpus) {
    const r = corpus.rights || {};
    return { publication: r.publication || 'research-only', licenses: r.licenses || [], output_license: r.output_license || null, attribution: r.attribution || [], registry_sha256: r.registry_sha256 || null, territory: r.territory || null };
}

/** Sections sized to the song length (about 2 sections per minute). */
export function structureFor(duration) {
    if (duration <= 50) return ['Verse', 'Chorus'];
    if (duration <= 100) return ['Verse 1', 'Chorus', 'Verse 2', 'Chorus'];
    if (duration <= 160) return ['Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Bridge', 'Chorus'];
    return ['Intro', 'Verse 1', 'Chorus', 'Verse 2', 'Chorus', 'Bridge', 'Chorus', 'Outro'];
}

/**
 * @param {{ idea?: string, title?: string, style?: string, lyrics?: string, instrumental?: boolean, duration?: number }} input
 */
export async function planSong(input = {}) {
    const { idea = '', title = '', style = '', lyrics = '', instrumental = false, duration = 120 } = input;
    const base = templatePlan(input);

    if (instrumental) {
        return {
            ...base,
            lyrics: '',
            source: 'instrumental',
            lyrics_info: { system: 'instrumental', analyzer_version: ANALYZER_VERSION, publication: corpusPublication() },
        };
    }

    if (lyrics && lyrics.trim()) {
        const a = analyze(lyrics, { genre: style || base.style, title: title || base.title });
        return {
            ...base,
            lyrics: lyrics.trim(),
            source: 'user',
            lyrics_info: {
                system: 'user',
                publication: corpusPublication(),
                analyzer_version: ANALYZER_VERSION,
                rhyme_model: a.rhyme_model,
                score: a.score.total,
            },
        };
    }

    const system = SYSTEMS.includes(config.lyricsSystem) && config.lyricsSystem !== 'structural-transfer'
        ? config.lyricsSystem
        : 'subline';

    if (!writerEnabled() || config.lyricsSystem === 'template') {
        const a = analyze(base.lyrics, { genre: style || base.style, title: base.title });
        return {
            ...base,
            source: 'template',
            lyrics_info: {
                system: 'template',
                publication: corpusPublication(),
                analyzer_version: ANALYZER_VERSION,
                rhyme_model: a.rhyme_model,
                score: a.score.total,
            },
        };
    }

    const { corpus, pool } = generationCorpus();
    const song = compose(system, {
        prompt: idea || title || style,
        genre: style || base.style,
        title: title || base.title,
        structure: structureFor(duration),
    }, { k: config.lyricsCandidates, pool });

    return {
        title: (title || song.title || base.title).trim().slice(0, 80),
        style: base.style,
        lyrics: song.lyrics,
        sound_prompt: base.sound_prompt,
        source: system,
        lyrics_info: {
            system,
            analyzer_version: ANALYZER_VERSION,
            rhyme_model: song.analysis.rhyme_model,
            score: song.analysis.score.total,
            candidates_evaluated: song.meta.candidates_evaluated,
            ms: song.meta.ms,
            corpus: corpus.id,
            corpus_sha256: corpus.sha256,
            corpus_lines: corpus.lines,
            publication: corpus.publication || 'research-only',
            rights: corpusRightsInfo(corpus),
            content_policy: config.lyricsContentPolicy,
        },
    };
}

// ---------- Deterministic style & offline template fallback ----------

const STOP = new Set('a an the of and or to in on at for with about from my your our his her their song songs track tune that this these is are was it its be make me some who what when where how why all just like into over very really'.split(' '));

function keywords(text) {
    return (text.toLowerCase().match(/[a-z']+/g) || []).filter((w) => w.length > 2 && !STOP.has(w));
}

function titleCase(words) {
    return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

const GENRES = ['indie pop', 'lo-fi hip hop', 'synthwave', 'acoustic folk', 'house', 'r&b', 'rock', 'ambient', 'jazz', 'trap', 'country', 'drum and bass', 'funk', 'soul', 'reggaeton', 'punk', 'disco', 'cinematic'];
const GENRE_ALIASES = { lofi: 'lo-fi hip hop', 'lo-fi': 'lo-fi hip hop', 'hip hop': 'lo-fi hip hop', rap: 'trap', dnb: 'drum and bass', rnb: 'r&b', edm: 'house', techno: 'house', orchestral: 'cinematic', folk: 'acoustic folk', synth: 'synthwave' };

export function templatePlan({ idea = '', title = '', style = '', lyrics = '', instrumental = false } = {}) {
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
