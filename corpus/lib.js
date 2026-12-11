// Shared helpers for corpus ingest scripts. No npm dependencies.
//
// Every network read goes through politeGet: a generic User-Agent, a fixed delay between
// requests, and an on-disk cache so a re-run never re-downloads. Raw bytes are kept as
// served; ingest scripts parse the cached copy.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CORPORA = path.join(REPO, 'data', 'corpora');
export const RAW = path.join(CORPORA, 'raw');
export const USER_AGENT = 'hum-corpus-research/0.1 (offline research script)';

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let lastRequest = 0;

/** GET url into cacheFile (unless cached). Returns { buf, cached, status }. Throws on non-2xx. */
export async function politeGet(url, cacheFile, { delayMs = 2000, retries = 2 } = {}) {
    if (fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 0) {
        return { buf: fs.readFileSync(cacheFile), cached: true, status: 200 };
    }
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    for (let attempt = 0; ; attempt++) {
        const wait = lastRequest + delayMs - Date.now();
        if (wait > 0) await sleep(wait);
        lastRequest = Date.now();
        let res;
        try {
            res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, redirect: 'follow' });
        } catch (e) {
            if (attempt < retries) { await sleep(delayMs * (attempt + 2)); continue; }
            throw new Error(`GET ${url} failed: ${e.message}`);
        }
        if (res.status === 404) return { buf: null, cached: false, status: 404 };
        if (!res.ok) {
            if (attempt < retries && res.status >= 500) { await sleep(delayMs * (attempt + 2)); continue; }
            throw new Error(`GET ${url} -> HTTP ${res.status}`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (!buf.length) throw new Error(`GET ${url} returned 0 bytes`);
        fs.writeFileSync(cacheFile, buf);
        return { buf, cached: false, status: res.status };
    }
}

const REQUIRED = ['song_id', 'lyrics', 'source', 'usage_rights'];

/** Validate rows against the lyrics/corpus.js jsonl contract and write them. Fails loudly. */
export function writeJsonl(file, rows) {
    if (!rows.length) throw new Error(`refusing to write ${file}: 0 rows`);
    const ids = new Set();
    for (const r of rows) {
        for (const f of REQUIRED) if (!r[f]) throw new Error(`row ${r.song_id || '?'} missing ${f}`);
        if (ids.has(r.song_id)) throw new Error(`duplicate song_id ${r.song_id}`);
        ids.add(r.song_id);
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
    fs.writeFileSync(file, body);
    return { file, rows: rows.length, sha256: sha256(body) };
}

export function readJsonl(file) {
    return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l, i) => {
        try { return JSON.parse(l); } catch (e) { throw new Error(`${file}:${i + 1} invalid JSON: ${e.message}`); }
    });
}
