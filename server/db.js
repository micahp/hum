// SQLite storage via Node's built-in node:sqlite (no native dependencies).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(path.join(config.dataDir, 'audio'), { recursive: true });

export const db = new DatabaseSync(config.dbPath);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    handle        TEXT UNIQUE,
    credits       INTEGER NOT NULL,
    credits_day   TEXT NOT NULL,
    created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS songs (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    batch_id      TEXT NOT NULL,
    take          INTEGER NOT NULL DEFAULT 1,
    parent_id     TEXT REFERENCES songs(id) ON DELETE SET NULL,
    kind          TEXT NOT NULL DEFAULT 'create',   -- create | remix
    title         TEXT NOT NULL,
    description   TEXT NOT NULL DEFAULT '',
    style         TEXT NOT NULL DEFAULT '',
    lyrics        TEXT NOT NULL DEFAULT '',
    instrumental  INTEGER NOT NULL DEFAULT 0,
    has_vocals    INTEGER NOT NULL DEFAULT 0,
    duration      REAL NOT NULL,
    seed          INTEGER NOT NULL,
    hue           INTEGER NOT NULL,
    provider      TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL,                     -- queued | writing | generating | ready | failed
    error         TEXT,
    audio_file    TEXT,
    audio_type    TEXT,
    is_public     INTEGER NOT NULL DEFAULT 0,
    plays         INTEGER NOT NULL DEFAULT 0,
    likes         INTEGER NOT NULL DEFAULT 0,
    cost          INTEGER NOT NULL DEFAULT 0,
    writer_meta   TEXT,
    created_at    INTEGER NOT NULL,
    published_at  INTEGER
);

CREATE INDEX IF NOT EXISTS songs_user ON songs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS songs_public ON songs(is_public, published_at DESC);

CREATE TABLE IF NOT EXISTS likes (
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    song_id    TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, song_id)
);
`);

// Safe migration for pre-existing databases lacking writer_meta
const songCols = db.prepare(`PRAGMA table_info(songs)`).all().map((c) => c.name);
if (!songCols.includes('writer_meta')) {
    db.exec(`ALTER TABLE songs ADD COLUMN writer_meta TEXT`);
}

// Anything left mid-generation by a restart can't resume; mark it failed so credits get refunded.
export function failInterrupted() {
    const stuck = db.prepare(`SELECT id, user_id, cost FROM songs WHERE status IN ('queued','writing','generating')`).all();
    for (const s of stuck) {
        db.prepare(`UPDATE songs SET status = 'failed', error = 'Interrupted by a server restart' WHERE id = ?`).run(s.id);
        db.prepare(`UPDATE users SET credits = credits + ? WHERE id = ?`).run(s.cost, s.user_id);
    }
    return stuck.length;
}
