import express from 'express';
import path from 'node:path';
import { config } from './config.js';
import { capabilities } from './providers/index.js';
import { planSong, writerEnabled } from './writer.js';
import { analyze } from '../lyrics/analyze.js';
import { suggestRhymes } from '../lyrics/rhyme.js';
import { spitfireRouter } from './spitfire.js';
import { researchBoundary } from './access.js';
import {
    UserError, getOrCreateUser, setHandle, getSong, listSongs, explore, createBatch,
    updateSong, deleteSong, toggleLike, countPlay, audioFor,
} from './songs.js';

const COOKIE = 'hum_uid';
const YEAR = 365 * 24 * 3600 * 1000;

function readCookie(req, name) {
    const header = req.headers.cookie || '';
    for (const part of header.split(';')) {
        const [k, ...v] = part.trim().split('=');
        if (k === name) return decodeURIComponent(v.join('='));
    }
    return null;
}

// Anonymous accounts: a random id in an httpOnly cookie. A handle is only needed to publish.
function identify(req, res, next) {
    const user = getOrCreateUser(readCookie(req, COOKIE));
    if (readCookie(req, COOKIE) !== user.id) {
        res.cookie(COOKIE, user.id, { httpOnly: true, sameSite: 'lax', maxAge: YEAR, secure: req.secure });
    }
    req.user = user;
    next();
}

// Per-user limiter for the writer endpoint (Claude calls cost money even though they don't spend credits).
const writeHits = new Map();
function limitWrites(req, res, next) {
    const now = Date.now();
    const hits = (writeHits.get(req.user.id) || []).filter((t) => now - t < 60_000);
    if (hits.length >= 6) return res.status(429).json({ error: 'Slow down a little — try again in a minute.' });
    hits.push(now);
    writeHits.set(req.user.id, hits);
    next();
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function createApp() {
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', 1);
    // research-only material is served to direct local requests only (audit B4)
    app.use(researchBoundary());
    app.use(express.json({ limit: '64kb' }));

    const api = express.Router();
    api.use(identify);

    api.get('/me', (req, res) => {
        const user = getOrCreateUser(req.user.id);
        res.json({
            handle: user.handle,
            credits: user.credits,
            dailyCredits: config.dailyCredits,
            costPerCreate: config.creditsPerTake * config.takesPerCreate,
            takesPerCreate: config.takesPerCreate,
            maxDuration: config.maxDuration,
            defaultDuration: config.defaultDuration,
            capabilities: { ...capabilities(), writer: writerEnabled() },
        });
    });

    api.post('/me', (req, res) => {
        res.json({ handle: setHandle(req.user.id, req.body?.handle) });
    });

    // Lyrics/title/style helper for custom mode. Free, but rate limited.
    api.post('/write', limitWrites, wrap(async (req, res) => {
        const { idea = '', title = '', style = '', instrumental = false, duration } = req.body || {};
        if (!String(idea).trim() && !String(title).trim() && !String(style).trim()) {
            throw new UserError('Give the writer an idea, a title or a style to work from.');
        }
        const plan = await planSong({
            idea: String(idea).slice(0, 500),
            title: String(title).slice(0, 80),
            style: String(style).slice(0, 200),
            instrumental: Boolean(instrumental),
            duration: Number(duration) || config.defaultDuration,
        });
        res.json({ title: plan.title, style: plan.style, lyrics: plan.lyrics, source: plan.source, lyricsInfo: plan.lyrics_info || null });
    }));

    // The lyrics engine's analysis: rhyme scheme, rhyme families, syllables, devices, score.
    // Pure computation (a few ms), so no rate limit beyond the body size cap.
    api.post('/lyrics/analyze', (req, res) => {
        const { lyrics = '', style = '', title = '' } = req.body || {};
        if (typeof lyrics !== 'string' || !lyrics.trim()) throw new UserError('No lyrics to analyze.');
        if (lyrics.length > 8000) throw new UserError('Lyrics are too long to analyze (8,000 characters max).');
        const a = analyze(lyrics, { genre: String(style).slice(0, 200), title: String(title).slice(0, 80) });
        res.json({ analysis: a });
    });

    api.get('/lyrics/rhymes', (req, res) => {
        const word = String(req.query.word || '').trim().toLowerCase().slice(0, 40);
        if (!/^[a-z']+$/.test(word)) throw new UserError('Give one word to rhyme.');
        const syllables = Number(req.query.syllables) || undefined;
        res.json({ word, rhymes: suggestRhymes(word, { limit: 30, syllables }) });
    });

    api.get('/songs', (req, res) => {
        const ids = typeof req.query.ids === 'string' && req.query.ids ? req.query.ids.split(',').slice(0, 50) : undefined;
        res.json({ songs: listSongs(req.user.id, { scope: req.query.scope, ids }) });
    });

    api.post('/songs', (req, res) => {
        res.status(201).json(createBatch(req.user.id, req.body || {}));
    });

    api.get('/explore', (req, res) => {
        res.json({ songs: explore(req.user.id, { sort: req.query.sort, q: String(req.query.q || '').slice(0, 80) }) });
    });

    api.get('/songs/:id', (req, res) => {
        const song = getSong(req.params.id, req.user.id);
        if (!song) throw new UserError('Song not found', 404);
        res.json({ song });
    });

    api.patch('/songs/:id', (req, res) => {
        res.json({ song: updateSong(req.params.id, req.user.id, req.body || {}) });
    });

    api.delete('/songs/:id', wrap(async (req, res) => {
        await deleteSong(req.params.id, req.user.id);
        res.status(204).end();
    }));

    api.post('/songs/:id/like', (req, res) => {
        res.json({ song: toggleLike(req.params.id, req.user.id) });
    });

    api.post('/songs/:id/play', (req, res) => {
        countPlay(req.params.id, req.user.id);
        res.status(204).end();
    });

    api.get('/songs/:id/audio', (req, res) => {
        const audio = audioFor(req.params.id, req.user.id);
        if (!audio) throw new UserError('Not found', 404);
        if (req.query.download) {
            const ext = path.extname(audio.file);
            const safe = audio.title.replace(/[^\w\s.-]+/g, '').trim() || 'hum';
            res.attachment(`${safe}${ext}`);
        }
        res.type(audio.type);
        res.sendFile(audio.file, { acceptRanges: true, maxAge: '7d' });
    });

    api.use('/spitfire', spitfireRouter());
    app.use('/api', api);
    app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

    app.use(express.static(config.publicDir, { maxAge: '1h' }));
    // Single-page app: every other path serves index.html.
    app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(config.publicDir, 'index.html')));

    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
        if (err instanceof UserError) return res.status(err.status).json({ error: err.message });
        console.error(err);
        res.status(500).json({ error: 'Something went wrong.' });
    });

    return app;
}
