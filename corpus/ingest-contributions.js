#!/usr/bin/env node
// Validate opt-in contributor submissions and build data/corpora/contributions.jsonl.
//
//   node corpus/ingest-contributions.js <dir-of-submissions> [--withdrawn ids.txt] [--out file]
//
// A submission is one JSON file (format: corpus/contributions/example.json, terms:
// corpus/contributions/GRANT-v1.md, or an open licence). It is refused, and nothing is written,
// when any submission: names an unknown grant or licence; has a grant_sha256 that is not the sha of
// the grant text; lacks any attestation; has lyrics without line breaks (fewer than 4 lines, or a
// line over 40 words); duplicates another song's text; or is the example file.
// Each row records `license` (the grant or licence id). Publication is decided by lyrics/rights.js from
// the reviewed registry entry for `contributor:*` (corpus/rights-review.json), never by this script.
import fs from 'node:fs';
import path from 'node:path';
import { CORPORA, REPO, sha256, writeJsonl } from './lib.js';

const LICENCES = new Set(['contributor-grant-v1', 'cc0-1.0', 'cc-by-4.0', 'cc-by-sa-4.0', 'cc-by-nc-4.0']);
const GRANT_FILE = path.join(REPO, 'corpus/contributions/GRANT-v1.md');
const ATTEST = ['sole_author_or_coauthors_agreed', 'no_copied_lyrics', 'no_third_party_rights'];

export function validateSubmission(sub, { grantSha, file = '?' } = {}) {
    const errs = [];
    if (!/^c-[a-z0-9-]{4,}$/.test(sub.contributor_id || '')) errs.push('contributor_id must look like c-xxxx');
    if (sub.contributor_id === 'c-example-0001') errs.push('example file is never ingested');
    if (!LICENCES.has(sub.grant)) errs.push(`unknown grant/licence ${sub.grant}`);
    if (sub.grant === 'contributor-grant-v1' && sub.grant_sha256 !== grantSha) errs.push('grant_sha256 does not match GRANT-v1.md');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sub.consent_date || '')) errs.push('consent_date must be YYYY-MM-DD');
    for (const a of ATTEST) if (sub.attest?.[a] !== true) errs.push(`attestation ${a} not true`);
    if (!Array.isArray(sub.songs) || !sub.songs.length) errs.push('no songs');
    for (const [i, s] of (sub.songs || []).entries()) {
        const lines = String(s.lyrics || '').split('\n').filter((l) => l.trim());
        if (lines.length < 4) errs.push(`song ${i}: fewer than 4 lines (line breaks are required)`);
        if (lines.some((l) => l.trim().split(/\s+/).length > 40)) errs.push(`song ${i}: a line over 40 words (line breaks lost?)`);
        if (!s.title) errs.push(`song ${i}: no title`);
    }
    return errs.map((e) => `${file}: ${e}`);
}

export function buildRows(subs, { withdrawn = new Set() } = {}) {
    const rows = [];
    const seen = new Map();
    const errs = [];
    for (const { sub, file } of subs) {
        if (withdrawn.has(sub.contributor_id)) continue;
        for (const [i, s] of sub.songs.entries()) {
            const text = s.lyrics.replace(/\r\n?/g, '\n').trim();
            const h = sha256(text.toLowerCase().replace(/\s+/g, ' '));
            if (seen.has(h)) { errs.push(`${file}: song ${i} duplicates ${seen.get(h)}`); continue; }
            const id = `${sub.contributor_id}-${String(i + 1).padStart(3, '0')}`;
            seen.set(h, id);
            rows.push({
                song_id: id, lyrics: text, source: `contributor:${sub.contributor_id}`, license: sub.grant,
                usage_rights: `${sub.grant}; consent ${sub.consent_date}; publish_source=${sub.publish_source === true}`,
                title: s.title, artist: sub.credit || 'anonymous', genre: s.genre || null, year: s.year || null,
                quotes: s.quotes || [], line_breaks: 'source', grant_sha256: sub.grant_sha256 || null, text_sha256: h,
            });
        }
    }
    return { rows, errs };
}

function main() {
    const argv = process.argv.slice(2);
    const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
    const dir = argv.find((a) => !a.startsWith('--') && a !== opt('--withdrawn') && a !== opt('--out'));
    if (!dir) throw new Error('usage: ingest-contributions.js <dir> [--withdrawn ids.txt] [--out file]');
    const grantSha = sha256(fs.readFileSync(GRANT_FILE));
    const withdrawn = new Set(opt('--withdrawn') ? fs.readFileSync(opt('--withdrawn'), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean) : []);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    const subs = files.map((f) => ({ file: f, sub: JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }));
    const errs = subs.flatMap(({ sub, file }) => validateSubmission(sub, { grantSha, file }));
    const built = errs.length ? { rows: [], errs: [] } : buildRows(subs, { withdrawn });
    const all = [...errs, ...built.errs];
    if (all.length) { console.error(`refused, nothing written:\n  ${all.join('\n  ')}`); process.exit(1); }
    const out = opt('--out') || path.join(CORPORA, 'contributions.jsonl');
    const w = writeJsonl(out, built.rows);
    console.log(JSON.stringify({ ...w, submissions: subs.length, withdrawn: withdrawn.size, grant_sha256: grantSha }));
}
if (import.meta.url === `file://${process.argv[1]}`) main();
