#!/usr/bin/env node
// Reconcile run provenance with pushed history, using file hashes, not commit ids.
//
//   node bench/provenance/reconcile.js [--branch origin/research/workstreams-abc] [--runs bench/runs]
//
// A run manifest records `implementation` (sha256[0:16] of every generation-affecting file) and
// `provenance.git.commit`. A rebase rewrites commit ids, so the recorded commit may no longer exist
// in pushed history. This script, for each manifest that has `implementation`:
//   - checks whether the recorded commit is in the branch;
//   - finds every commit on the branch whose files hash EXACTLY to the manifest's implementation map;
//   - records the manifest's own sha256, so the original manifest is proven unchanged.
// It never edits a manifest. Output: bench/provenance/RECONCILED.json (committed).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { values: args } = parseArgs({ options: { branch: { type: 'string', default: 'origin/research/workstreams-abc' }, runs: { type: 'string', default: path.join(root, 'bench/runs') } } });
const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'buffer', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const commits = git('rev-list', '--first-parent', args.branch).toString().trim().split('\n');
const inBranch = (c) => { try { git('merge-base', '--is-ancestor', c, args.branch); return true; } catch { return false; } };
const exists = (c) => { try { git('cat-file', '-e', `${c}^{commit}`); return true; } catch { return false; } };
const cache = new Map();
function fileAt(c, f) {
    const k = `${c}:${f}`;
    if (!cache.has(k)) { try { cache.set(k, sha(git('show', k)).slice(0, 16)); } catch { cache.set(k, null); } }
    return cache.get(k);
}

const out = { branch: args.branch, branch_head: commits[0], generated_at: new Date().toISOString(), method: 'sha256(file)[0:16] at each first-parent commit vs manifest.implementation', runs: [] };
for (const name of fs.readdirSync(args.runs).sort()) {
    const mf = path.join(args.runs, name, 'manifest.json');
    if (!fs.existsSync(mf)) continue;
    const raw = fs.readFileSync(mf);
    const m = JSON.parse(raw);
    if (!m.implementation) {
        const archived = path.join(root, 'bench/baselines/pre-referential-e0-e2', name, 'manifest.json');
        const same = fs.existsSync(archived) ? sha(fs.readFileSync(archived)) === sha(raw) : null;
        out.runs.push({ run: name, manifest_sha256: sha(raw), config_hash: m.config_hash, implementation_recorded: false,
            archived_baseline_manifest_identical: same, status: same === false ? 'BASELINE-CHANGED' : 'no-file-hashes',
            note: 'pre-4.0.0 manifest: no per-file hashes; baseline checksums in bench/baselines/pre-referential-e0-e2' });
        continue;
    }
    const rec = m.provenance?.git?.commit || null;
    const files = Object.keys(m.implementation);
    const matches = commits.filter((c) => files.every((f) => fileAt(c, f) === m.implementation[f]));
    const mismatchAtHead = files.filter((f) => fileAt(commits[0], f) !== m.implementation[f]);
    out.runs.push({
        run: name, manifest_sha256: sha(raw), config_hash: m.config_hash, created_at: m.created_at,
        recorded_commit: rec, recorded_commit_exists_locally: rec ? exists(rec) : null, recorded_commit_in_branch: rec ? inBranch(rec) : null,
        recorded_dirty: m.provenance?.git?.dirty ?? null,
        implementation_files: files.length,
        matching_pushed_commits: matches,
        earliest_matching_pushed_commit: matches.at(-1) || null,
        files_changed_since: mismatchAtHead,
        status: matches.length ? 'reconciled' : 'UNRECONCILED',
    });
}
const bad = out.runs.filter((r) => ['UNRECONCILED', 'BASELINE-CHANGED'].includes(r.status));
fs.writeFileSync(path.join(root, 'bench/provenance/RECONCILED.json'), `${JSON.stringify(out, null, 2)}\n`);
for (const r of out.runs) console.log(`${r.run.padEnd(26)} ${r.status} recorded ${String(r.recorded_commit).slice(0, 7)} in-branch ${r.recorded_commit_in_branch} -> ${r.earliest_matching_pushed_commit?.slice(0, 7) ?? '-'} (${r.matching_pushed_commits?.length ?? 0} commits)`);
if (bad.length) { console.error(`${bad.length} run(s) not reconciled`); process.exit(1); }
