// Song records, credits and the generation pipeline.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { db } from './db.js';
import { config } from './config.js';
import { corpusPublication, planSong } from './writer.js';
import { chooseProvider } from './providers/index.js';

export const newId = (bytes = 9) => crypto.randomBytes(bytes).toString('base64url');
const today = () => new Date().toISOString().slice(0, 10);

export class UserError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}

// ---------- Users & credits ----------

export function getOrCreateUser(id) {
    let user = id && db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) {
        id = newId(18);
        db.prepare('INSERT INTO users (id, credits, credits_day, created_at) VALUES (?, ?, ?, ?)')
            .run(id, config.dailyCredits, today(), Date.now());
        user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    }
    // Daily top-up: unused credits don't roll over, but bonus credits above the allowance are kept.
    if (user.credits_day !== today()) {
        db.prepare('UPDATE users SET credits = MAX(credits, ?), credits_day = ? WHERE id = ?')
            .run(config.dailyCredits, today(), user.id);
        user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    }
    return user;
}

export function setHandle(userId, handle) {
    const clean = String(handle || '').trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,20}$/.test(clean)) {
        throw new UserError('Handles are 3–20 characters: letters, numbers, dots and underscores.');
    }
    const taken = db.prepare('SELECT id FROM users WHERE handle = ? AND id != ?').get(clean, userId);
    if (taken) throw new UserError('That handle is taken.', 409);
    db.prepare('UPDATE users SET handle = ? WHERE id = ?').run(clean, userId);
    return clean;
}

// ---------- Serialization ----------

const SONG_SELECT = `
    SELECT s.*, u.handle AS author,
           p.title AS parent_title,
           EXISTS(SELECT 1 FROM likes l WHERE l.song_id = s.id AND l.user_id = @viewer) AS liked
    FROM songs s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN songs p ON p.id = s.parent_id`;

export function toClient(row, viewerId) {
    return {
        id: row.id,
        batchId: row.batch_id,
        take: row.take,
        kind: row.kind,
        parentId: row.parent_id,
        parentTitle: row.parent_title || null,
        title: row.title,
        description: row.description,
        style: row.style,
        lyrics: row.lyrics,
        instrumental: Boolean(row.instrumental),
        hasVocals: Boolean(row.has_vocals),
        duration: row.duration,
        hue: row.hue,
        provider: row.provider,
        status: row.status,
        error: row.error,
        audioUrl: row.status === 'ready' ? `/api/songs/${row.id}/audio` : null,
        isPublic: Boolean(row.is_public),
        plays: row.plays,
        likes: row.likes,
        liked: Boolean(row.liked),
        author: row.author || null,
        mine: row.user_id === viewerId,
        writerMeta: row.writer_meta ? JSON.parse(row.writer_meta) : null,
        credits: creditsOf(row),
        createdAt: row.created_at,
    };
}

export function getSong(id, viewerId) {
    const row = db.prepare(`${SONG_SELECT} WHERE s.id = @id`).get({ id, viewer: viewerId || '' });
    if (!row) return null;
    if (row.user_id !== viewerId && !row.is_public) return null;
    return toClient(row, viewerId);
}

export function listSongs(viewerId, { scope = 'mine', ids } = {}) {
    const params = { viewer: viewerId };
    let where;
    if (ids?.length) {
        where = `s.user_id = @viewer AND s.id IN (${ids.map((_, i) => `@id${i}`).join(',')})`;
        ids.forEach((id, i) => { params[`id${i}`] = id; });
    } else if (scope === 'liked') {
        where = `s.id IN (SELECT song_id FROM likes WHERE user_id = @viewer) AND (s.is_public = 1 OR s.user_id = @viewer)`;
    } else {
        where = 's.user_id = @viewer';
    }
    return db.prepare(`${SONG_SELECT} WHERE ${where} ORDER BY s.created_at DESC, s.take ASC LIMIT 500`)
        .all(params).map((r) => toClient(r, viewerId));
}

export function explore(viewerId, { sort = 'trending', q = '' } = {}) {
    // Trending: likes and plays, decayed by age in days (Hacker News style).
    const order = sort === 'new'
        ? 's.published_at DESC'
        : `(s.likes * 3 + s.plays + 1) / POWER(((@now - s.published_at) / 86400000.0) + 2, 1.5) DESC`;
    const search = q ? `AND (s.title LIKE @q OR s.style LIKE @q OR u.handle LIKE @q)` : '';
    const params = { viewer: viewerId };
    if (sort !== 'new') params.now = Date.now();
    if (q) params.q = `%${q}%`;
    return db.prepare(`${SONG_SELECT} WHERE s.is_public = 1 AND s.status = 'ready' ${search} ORDER BY ${order} LIMIT 100`)
        .all(params).map((r) => toClient(r, viewerId));
}

// ---------- Mutations ----------

function ownSong(id, userId) {
    const row = db.prepare('SELECT * FROM songs WHERE id = ?').get(id);
    if (!row || row.user_id !== userId) throw new UserError('Song not found', 404);
    return row;
}

const metaOf = (row) => { try { return row.writer_meta ? JSON.parse(row.writer_meta) : null; } catch { return null; } };

/** Licence obligations a song carries (attribution, output licence); null when none. */
export function creditsOf(row) {
    const r = metaOf(row)?.rights;
    if (!r || (!r.attribution?.length && !r.output_license)) return null;
    return { attribution: r.attribution || [], output_license: r.output_license || null };
}

/**
 * Research-only unless ALL hold: the song's own provenance says 'allowed'; a song composed from a
 * non-builtin corpus carries reviewed rights metadata (rights.publication 'allowed', from
 * lyrics/rights.js); and the server is not in research mode now. A song made before reviewed rights
 * existed from a jsonl corpus has no rights block, so it fails closed.
 */
export function isResearchOnly(row) {
    const meta = metaOf(row);
    // Songs from before corpus provenance existed were all written from the built-in lines.
    const own = meta?.publication ?? (meta?.corpus && meta.corpus !== 'builtin' ? 'research-only' : 'allowed');
    const fromCorpus = meta?.corpus && meta.corpus !== 'builtin';
    const reviewed = !fromCorpus || meta?.rights?.publication === 'allowed';
    return own !== 'allowed' || !reviewed || corpusPublication() !== 'allowed';
}

export function updateSong(id, userId, patch) {
    const row = ownSong(id, userId);
    if (typeof patch.title === 'string') {
        const title = patch.title.trim().slice(0, 80);
        if (!title) throw new UserError('Title can’t be empty.');
        db.prepare('UPDATE songs SET title = ? WHERE id = ?').run(title, id);
    }
    if (typeof patch.isPublic === 'boolean') {
        if (patch.isPublic) {
            if (row.status !== 'ready') throw new UserError('Only finished songs can be published.');
            const user = db.prepare('SELECT handle FROM users WHERE id = ?').get(userId);
            if (!user.handle) throw new UserError('Pick a handle before publishing.', 428);
            if (isResearchOnly(row)) throw new UserError('This song was written from a research-only lyric corpus and can’t be published.', 403);
        }
        db.prepare('UPDATE songs SET is_public = ?, published_at = COALESCE(published_at, ?) WHERE id = ?')
            .run(patch.isPublic ? 1 : 0, patch.isPublic ? Date.now() : null, id);
    }
    return getSong(id, userId);
}

export async function deleteSong(id, userId) {
    const row = ownSong(id, userId);
    if (['queued', 'writing', 'generating'].includes(row.status)) throw new UserError('Wait for it to finish first.');
    db.prepare('DELETE FROM songs WHERE id = ?').run(id);
    if (row.audio_file) await fs.rm(path.join(config.dataDir, 'audio', row.audio_file), { force: true });
}

export function toggleLike(id, userId) {
    const song = getSong(id, userId);
    if (!song) throw new UserError('Song not found', 404);
    if (song.liked) {
        db.prepare('DELETE FROM likes WHERE user_id = ? AND song_id = ?').run(userId, id);
        db.prepare('UPDATE songs SET likes = MAX(0, likes - 1) WHERE id = ?').run(id);
    } else {
        db.prepare('INSERT OR IGNORE INTO likes (user_id, song_id, created_at) VALUES (?, ?, ?)').run(userId, id, Date.now());
        db.prepare('UPDATE songs SET likes = likes + 1 WHERE id = ?').run(id);
    }
    return getSong(id, userId);
}

export function countPlay(id, userId) {
    const song = getSong(id, userId);
    if (song && !song.mine) db.prepare('UPDATE songs SET plays = plays + 1 WHERE id = ?').run(id);
}

export function audioFor(id, userId) {
    const row = db.prepare('SELECT * FROM songs WHERE id = ?').get(id);
    if (!row || row.status !== 'ready' || (row.user_id !== userId && !row.is_public)) return null;
    return { file: path.join(config.dataDir, 'audio', row.audio_file), type: row.audio_type, title: row.title };
}

// ---------- Create ----------

const clampDuration = (d) => Math.max(10, Math.min(config.maxDuration, Math.round(Number(d) || config.defaultDuration)));

/**
 * Starts a batch of takes. Simple mode sends just a description; custom mode
 * sends title/style/lyrics. A remix sends parentId plus an optional new style.
 */
export function createBatch(userId, input) {
    const mode = input.mode === 'custom' ? 'custom' : 'simple';
    const description = String(input.description || '').trim().slice(0, 500);
    const title = String(input.title || '').trim().slice(0, 80);
    const style = String(input.style || '').trim().slice(0, 200);
    const lyrics = String(input.lyrics || '').trim().slice(0, 4000);
    const instrumental = Boolean(input.instrumental);
    let duration = clampDuration(input.duration);
    let parent = null;

    if (input.parentId) {
        parent = db.prepare('SELECT * FROM songs WHERE id = ?').get(input.parentId);
        if (!parent || (parent.user_id !== userId && !parent.is_public) || parent.status !== 'ready') {
            throw new UserError('That song can’t be remixed.', 404);
        }
        if (!input.duration) duration = clampDuration(parent.duration);
    } else if (mode === 'simple' && !description) {
        throw new UserError('Describe the song you want.');
    } else if (mode === 'custom' && !style && !lyrics && !description) {
        throw new UserError('Add a style or some lyrics.');
    }

    const takes = config.takesPerCreate;
    const cost = takes * config.creditsPerTake;
    const user = getOrCreateUser(userId);
    if (user.credits < cost) {
        throw new UserError(`You need ${cost} credits and have ${user.credits}. Credits refill to ${config.dailyCredits} tomorrow.`, 402);
    }

    const batchId = newId();
    const baseSeed = crypto.randomInt(1, 2 ** 31);
    const placeholder = parent ? `${parent.title} (Remix)` : title || (description ? description.split(/\s+/).slice(0, 4).join(' ') : 'Untitled');
    const ids = [];
    const createdAt = Date.now();

    db.exec('BEGIN');
    try {
        db.prepare('UPDATE users SET credits = credits - ? WHERE id = ?').run(cost, userId);
        for (let take = 1; take <= takes; take++) {
            const id = newId();
            ids.push(id);
            db.prepare(`INSERT INTO songs (id, user_id, batch_id, take, parent_id, kind, title, description, style, lyrics,
                        instrumental, duration, seed, hue, status, cost, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`)
                .run(id, userId, batchId, take, parent?.id ?? null, parent ? 'remix' : 'create', placeholder.slice(0, 80),
                    description, style || parent?.style || '', parent ? parent.lyrics : lyrics,
                    (parent ? parent.instrumental : instrumental) ? 1 : 0, duration, baseSeed + take * 7919,
                    (hashHue(placeholder) + take * 37) % 360, config.creditsPerTake, createdAt);
        }
        db.exec('COMMIT');
    } catch (err) {
        db.exec('ROLLBACK');
        throw err;
    }

    queue.push(() => runBatch(batchId, { mode, description, title, style, lyrics, instrumental, duration, parent, remixStrength: input.remixStrength }));
    pump();
    return { songs: listSongs(userId, { ids }), credits: getOrCreateUser(userId).credits };
}

function hashHue(s) {
    let h = 0;
    for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return h % 360;
}

// ---------- Background work ----------

const queue = [];
let running = 0;
const MAX_CONCURRENT_BATCHES = 3;

function pump() {
    while (running < MAX_CONCURRENT_BATCHES && queue.length) {
        const job = queue.shift();
        running++;
        job().catch((err) => console.error('[jobs]', err)).finally(() => { running--; pump(); });
    }
}

/** Resolves once nothing is queued or running (used by tests). */
export async function idle() {
    while (running || queue.length) await new Promise((r) => setTimeout(r, 25));
}

const setStatus = (id, status, extra = {}) => {
    const cols = Object.keys(extra);
    db.prepare(`UPDATE songs SET status = @status${cols.map((c) => `, ${c} = @${c}`).join('')} WHERE id = @id`)
        .run({ id, status, ...extra });
};

async function runBatch(batchId, job) {
    const takes = db.prepare('SELECT * FROM songs WHERE batch_id = ? ORDER BY take').all(batchId);
    const { parent } = job;

    // 1. Write: title, style, lyrics and a sound prompt (shared by every take, like two takes of one song).
    let plan;
    if (parent) {
        const newStyle = job.style || parent.style;
        plan = {
            title: `${parent.title} (Remix)`.slice(0, 80),
            style: newStyle,
            lyrics: parent.lyrics,
            sound_prompt: [newStyle, job.description].filter(Boolean).join('. ') || parent.style,
        };
    } else {
        for (const t of takes) setStatus(t.id, 'writing');
        plan = await planSong({
            idea: job.description,
            title: job.title,
            style: job.style,
            lyrics: job.lyrics,
            instrumental: job.instrumental,
            duration: job.duration,
        });
    }
    const instrumental = parent ? Boolean(parent.instrumental) : job.instrumental;
    // A remix inherits its parent's publication class; anything without a class is research-only.
    const publication = parent ? (isResearchOnly(parent) ? 'research-only' : 'allowed') : (plan.lyrics_info?.publication || 'research-only');
    // A remix keeps its parent's lyrics, so it keeps the parent's corpus provenance and obligations.
    const parentMeta = parent ? metaOf(parent) : null;
    const inherited = parentMeta ? { corpus: parentMeta.corpus, corpus_sha256: parentMeta.corpus_sha256, rights: parentMeta.rights } : {};
    const writerMeta = plan.lyrics_info
        ? JSON.stringify({ source: plan.source, ...plan.lyrics_info, ...inherited, publication })
        : JSON.stringify({ source: plan.source || (parent ? 'remix' : job.lyrics ? 'user' : 'template'), ...inherited, publication });
    for (const t of takes) {
        setStatus(t.id, 'generating', {
            title: plan.title,
            style: plan.style,
            lyrics: plan.lyrics,
            writer_meta: writerMeta,
            hue: (hashHue(plan.title) + t.take * 37) % 360,
        });
    }

    // 2. Render each take.
    const localOnly = publication !== 'allowed' || corpusPublication() !== 'allowed';
    await Promise.all(takes.map((t) => renderTake(t, plan, { instrumental, parent, remixStrength: job.remixStrength, localOnly })));
}

async function renderTake(take, plan, { instrumental, parent, remixStrength, localOnly }) {
    const wantsVocals = !instrumental && Boolean(plan.lyrics.trim());
    const { provider, vocals } = chooseProvider({ wantsVocals, remix: Boolean(parent), localOnly });
    const prompt = vocals ? plan.sound_prompt : `${plan.sound_prompt.replace(/[.\s]+$/, '')}. Instrumental.`;
    let duration = take.duration;
    if (provider.name === 'demo') duration = Math.min(duration, config.demoMaxDuration);

    try {
        const args = { prompt, style: plan.style, lyrics: plan.lyrics, duration, seed: take.seed, vocals };
        let result;
        if (parent && provider.remix) {
            result = await provider.remix({
                ...args,
                sourcePath: path.join(config.dataDir, 'audio', parent.audio_file),
                strength: typeof remixStrength === 'number' ? remixStrength : 0.7,
            });
        } else {
            result = await provider.generate(args);
        }
        const file = `${take.id}.${result.ext}`;
        await fs.writeFile(path.join(config.dataDir, 'audio', file), result.audio);
        setStatus(take.id, 'ready', {
            audio_file: file,
            audio_type: result.contentType,
            provider: provider.name,
            has_vocals: vocals ? 1 : 0,
            duration: result.duration || duration,
        });
    } catch (err) {
        console.error(`[jobs] take ${take.id} failed on ${provider.name}:`, err.message);
        setStatus(take.id, 'failed', { provider: provider.name, error: err.userMessage || 'Generation failed. Your credits were refunded.' });
        db.prepare('UPDATE users SET credits = credits + ? WHERE id = ?').run(take.cost, take.user_id);
    }
}
