#!/usr/bin/env node
// Public rating server for the human rounds. Serves ONLY the two blind rating pages and accepts ballots.
//   node bench/creativity/serve-rating.js [--port 8130] [--out bench/runs/human-ballots] [--proxy http://127.0.0.1:3210]
// --proxy passes every other request to one more local server (Spitfire), so one tunnel serves both.
// Binds 127.0.0.1; expose it with a tunnel. Never serves key.json, judge items with systems, or any other
// file: the routes below are the whole surface. Ballots are written outside git (bench/runs is ignored),
// because they hold rater names. Copy them into a round folder only with the raters' consent.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseArgs } from 'node:util';
import { root } from './manifest.js';

const isMain = import.meta.url === `file://${process.argv[1]}`;
const { values: a } = parseArgs({ args: isMain ? process.argv.slice(2) : [], options: { port: { type: 'string', default: '8130' }, proxy: { type: 'string' }, out: { type: 'string', default: path.join(root, 'bench/runs/human-ballots') } } });

// Round id and item ids are read from each page itself, so the server checks ballots against exactly what
// raters saw.
function loadPage(rel, field) {
    const file = path.join(root, rel);
    const html = fs.readFileSync(file, 'utf8');
    const round = html.match(/const ROUND='([^']+)'/)?.[1];
    const items = [...html.matchAll(/\{"item":"([a-z]\d+)"/g)].map((m) => m[1]);
    if (!round || !items.length) throw new Error(`cannot read round or items from ${rel}`);
    return { file, html, round, items: new Set(items), field };
}
export const PAGES = {
    '/r3/': loadPage('bench/creativity/rating-r3/rate.html', 'votes'),
    '/discovery/': loadPage('bench/creativity/discovery-r1/rate.html', 'labels'),
};
const byRound = Object.fromEntries(Object.values(PAGES).map((p) => [p.round, p]));

const INDEX = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Hum rating rounds</title><style>body{font:17px/1.5 system-ui,sans-serif;max-width:640px;margin:0 auto;padding:24px 16px}a{display:block;padding:14px;margin:10px 0;border:1px solid #ccc;border-radius:8px;color:inherit;text-decoration:none}</style></head><body>
<h1>Hum rating rounds</h1><p>Blind ratings. You do not see who or what wrote each item. Your answers are saved on this device until you submit.</p>
${a.proxy ? '<a href="/spitfire.html"><b>Spitfire</b><br>Write lines by voice or typing, with rhyme and next-line suggestions</a>' : ''}
<a href="/r3/"><b>Rap bars</b><br>Rate single lines on five scales (${PAGES['/r3/'].items.size} items)</a>
<a href="/discovery/"><b>Relationships</b><br>Label proposed relationships between two subjects (${PAGES['/discovery/'].items.size} items)</a></body></html>`;

/** Validate one submitted ballot against the page it came from. Returns an error string or null. */
export function checkBallot(b) {
    if (!b || typeof b !== 'object') return 'not an object';
    const page = byRound[b.round_id];
    if (!page) return 'unknown round';
    if (b.rater_kind !== 'human') return 'rater_kind must be human';
    if (typeof b.rater !== 'string' || !b.rater.trim() || b.rater.length > 80) return 'rater name missing';
    const rows = b[page.field];
    if (!Array.isArray(rows) || rows.length !== page.items.size) return `${page.field} must cover every item`;
    const seen = new Set(rows.map((r) => r?.item));
    if (seen.size !== page.items.size || [...seen].some((i) => !page.items.has(i))) return 'item ids do not match the page';
    return null;
}

function send(res, code, type, body) {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-cache, no-store, must-revalidate', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff' });
    res.end(body);
}

export function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', INDEX);
    if (req.method === 'GET' && PAGES[url.pathname]) return send(res, 200, 'text/html; charset=utf-8', PAGES[url.pathname].html);
    if (req.method === 'GET' && (url.pathname === '/r3' || url.pathname === '/discovery')) { res.writeHead(301, { location: `${url.pathname}/` }); return res.end(); }
    if (req.method === 'POST' && url.pathname === '/api/submit') {
        let body = ''; let big = false;
        req.on('data', (c) => { body += c; if (body.length > 512 * 1024) { big = true; req.destroy(); } });
        req.on('end', () => {
            if (big) return;
            let b; try { b = JSON.parse(body); } catch { return send(res, 400, 'application/json', '{"error":"bad json"}'); }
            const err = checkBallot(b);
            if (err) return send(res, 400, 'application/json', JSON.stringify({ error: err }));
            const dir = path.join(a.out, b.round_id);
            fs.mkdirSync(dir, { recursive: true });
            const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(4).toString('hex')}`;
            fs.writeFileSync(path.join(dir, `${id}.json`), `${JSON.stringify({ ...b, received_at: new Date().toISOString() }, null, 1)}\n`, { flag: 'wx' });
            console.log(`[rating] ballot ${b.round_id} ${id}`);
            send(res, 200, 'application/json', JSON.stringify({ ok: true, id }));
        });
        return;
    }
    if (a.proxy && url.pathname !== '/') return proxy(req, res);
    send(res, 404, 'text/plain', 'Not found');
}

function proxy(req, res) {
    const target = new URL(req.url, a.proxy);
    const up = http.request(target, { method: req.method, headers: { ...req.headers, host: target.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => send(res, 502, 'text/plain', 'Spitfire is not running'));
    req.pipe(up);
}

if (isMain) {
    http.createServer(handler).listen(Number(a.port), '127.0.0.1', () => console.log(`[rating] http://127.0.0.1:${a.port}/  ballots -> ${a.out}`));
}
