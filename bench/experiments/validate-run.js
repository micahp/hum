// Validate a bench/run.js output directory before any report reads it. Fails loudly.
//
// Checks: manifest present; every row carries the manifest's config hash; the full grid
// (prompt x system x seed, references at seed 0) is present exactly once; no duplicates; failed rows
// are refused unless allowFailures (then they are returned and must be reported); the prompt count
// equals the manifest's; the reference files still hash as recorded; and, when expected is given,
// the systems/seeds/corpus/config are the ones the caller expects.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export function validateRun(dir, { allowFailures = false, expected = {} } = {}) {
    const errs = [];
    const mfile = path.join(dir, 'manifest.json');
    const rfile = path.join(dir, 'results.jsonl');
    if (!fs.existsSync(mfile) || !fs.existsSync(rfile)) throw new Error(`${dir}: manifest.json or results.jsonl missing`);
    const mraw = fs.readFileSync(mfile);
    const manifest = JSON.parse(mraw);
    const rows = fs.readFileSync(rfile, 'utf8').split('\n').filter((l) => l.trim()).map((l, i) => {
        try { return JSON.parse(l); } catch (e) { errs.push(`results.jsonl:${i + 1} invalid JSON`); return null; }
    }).filter(Boolean);

    const wrongHash = rows.filter((r) => r.config_hash !== manifest.config_hash);
    if (wrongHash.length) errs.push(`${wrongHash.length} rows carry a config hash other than ${manifest.config_hash}`);
    const refs = (manifest.references || []).map((r) => `ref:${path.basename(r.file, '.jsonl')}`);
    for (const r of manifest.references || []) {
        const f = path.join(root, r.file);
        if (!fs.existsSync(f)) errs.push(`reference ${r.file} missing`);
        else if (!sha(fs.readFileSync(f)).startsWith(r.sha256)) errs.push(`reference ${r.file} no longer hashes to ${r.sha256}`);
    }
    const prompts = [...new Set(rows.map((r) => r.id))];
    if (manifest.n_prompts != null && prompts.length !== manifest.n_prompts) errs.push(`${prompts.length} prompts in rows, manifest says ${manifest.n_prompts}`);
    const seen = new Map();
    for (const r of rows) {
        const k = `${r.id}|${r.system}|${r.seed_idx ?? 0}`;
        seen.set(k, (seen.get(k) || 0) + 1);
    }
    const dups = [...seen].filter(([, n]) => n > 1);
    if (dups.length) errs.push(`${dups.length} duplicate prompt/system/seed rows, e.g. ${dups[0][0]}`);
    const missing = [];
    for (const id of prompts) {
        for (const s of manifest.systems) for (let k = 0; k < manifest.seeds; k++) if (!seen.has(`${id}|${s}|${k}`)) missing.push(`${id}|${s}|${k}`);
        for (const s of refs) if (!seen.has(`${id}|${s}|0`)) missing.push(`${id}|${s}|0`);
    }
    if (missing.length) errs.push(`${missing.length} expected rows missing, e.g. ${missing.slice(0, 3).join(', ')}`);
    const unexpected = rows.filter((r) => !manifest.systems.includes(r.system) && !refs.includes(r.system));
    if (unexpected.length) errs.push(`${unexpected.length} rows from systems not in the manifest (${[...new Set(unexpected.map((r) => r.system))].join(', ')})`);
    const failures = rows.filter((r) => r.error);
    if (failures.length && !allowFailures) errs.push(`${failures.length} failed rows (pass allowFailures to report them explicitly)`);
    for (const [k, v] of Object.entries(expected)) {
        const got = k === 'systems' ? manifest.systems : manifest[k];
        const ok = Array.isArray(v) ? v.every((x) => got?.includes(x)) : got === v;
        if (!ok) errs.push(`expected ${k}=${JSON.stringify(v)}, manifest has ${JSON.stringify(got)}`);
    }
    if (errs.length) throw new Error(`invalid run ${dir}:\n  ${errs.join('\n  ')}`);
    return { manifest, manifest_sha256: sha(mraw), rows: rows.filter((r) => !r.error), failures, n_prompts: prompts.length };
}
