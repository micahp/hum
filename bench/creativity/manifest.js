// Content-addressed manifests for creativity runs (audit A5). Every input is recorded by the sha256 of
// its exact bytes, never by name or token count alone, so a changed file with the same name and size
// changes the manifest. Generation inputs and evaluation inputs are kept in separate manifests.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const rel = (f) => path.relative(root, path.resolve(root, f));

/** { file, bytes, sha256 } of one file's exact bytes. */
export function fileEntry(file) {
    const abs = path.resolve(root, file);
    const b = fs.readFileSync(abs);
    return { file: rel(abs), bytes: b.length, sha256: sha256(b) };
}

/** Hash of a list of file entries, order-independent (sorted by path). */
export function setHash(entries) {
    return sha256(entries.map((e) => `${e.file}\t${e.sha256}`).sort().join('\n'));
}

/** Every file loadWordNet() reads: data, index and exception lists for noun, verb, adj. */
export function wordnetFiles(dir = path.join(root, 'data/referential/wordnet/dict')) {
    return ['noun', 'verb', 'adj'].flatMap((p) => [`data.${p}`, `index.${p}`, `${p}.exc`]).map((f) => path.join(dir, f)).filter((f) => fs.existsSync(f)).map(fileEntry);
}

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

/**
 * Transitive closure of the relative ES module imports of the entry files, plus the external packages
 * they import (name and the version installed in node_modules).
 */
export function importClosure(entries) {
    const seen = new Map();
    const pkgs = new Map();
    const stack = entries.map((e) => path.resolve(root, e));
    while (stack.length) {
        const f = stack.pop();
        if (seen.has(f)) continue;
        seen.set(f, fileEntry(f));
        const src = fs.readFileSync(f, 'utf8');
        for (const m of src.matchAll(IMPORT_RE)) {
            const spec = m[1] || m[2] || m[3];
            if (spec.startsWith('.')) { stack.push(path.resolve(path.dirname(f), spec)); continue; }
            if (spec.startsWith('node:')) continue;
            const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
            const pj = path.join(root, 'node_modules', name, 'package.json');
            pkgs.set(name, fs.existsSync(pj) ? JSON.parse(fs.readFileSync(pj, 'utf8')).version : null);
        }
    }
    const files = [...seen.values()].sort((a, b) => a.file.localeCompare(b.file));
    return { files, packages: Object.fromEntries([...pkgs].sort()), closure_sha256: setHash(files) };
}

/** The manifest's identity: hash of everything except wall-clock and timing fields. */
export function manifestHash(m) {
    const strip = (x) => (Array.isArray(x) ? x.map(strip) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => !['created_at', 'config_hash', 'manifest_sha256'].includes(k)).map(([k, v]) => [k, strip(v)])) : x);
    return sha256(JSON.stringify(strip(m)));
}

export function runtimeInfo() {
    return { node: process.version, platform: process.platform, arch: process.arch, lockfile: fs.existsSync(path.join(root, 'package-lock.json')) ? fileEntry('package-lock.json') : null, package_json: fileEntry('package.json') };
}
