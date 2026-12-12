#!/usr/bin/env node
// Judged discovery evaluation (audit A1). Builds a blind packet of proposed relationships for each dev
// family, with controls, for independent raters; tallies their labels.
//
//   node bench/creativity/discovery-eval.js build [--out bench/creativity/discovery-r1] [--seed 11]
//   node bench/creativity/discovery-eval.js tally <key.json> labels-*.json
//
// Each item shows the two operands and ONE proposed relationship (ground and any correspondences).
// Raters do not see which method proposed it and are not shown the reference relations. Labels:
//   relation        valid_conventional | valid_novel | literal | generic | strained | unrelated
//   correspondence  correct | partly_correct | incorrect | none_given
// Controls per family: every authored relation (expected valid; more than one valid answer exists)
// and one relation taken from another family (expected unrelated). Controls measure the raters, not
// the methods. Methods with no proposal for a family are not shown and count as failures in the tally.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { mulberry32 } from '../../lyrics/compose.js';
import { discoveryOutcomes, RELATION_LABELS, CORRESPONDENCE_LABELS, VALID_LABELS, EVAL_VERSION } from './metrics-v2.js';
import { root, fileEntry, sha256 } from './manifest.js';

const readJsonl = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

export function buildPacket({ fams, discovery, seed = 11 }) {
    const rand = mulberry32(seed);
    const items = [];
    for (const [i, f] of fams.entries()) {
        const ops = { tenor: f.tenor, vehicle: f.vehicle };
        for (const d of discovery.filter((x) => x.family === f.id && x.produced)) items.push({ family: f.id, source: `method:${d.method}`, ...ops, ground: d.ground, correspondences: d.correspondences || [] });
        f.relations.forEach((r, j) => items.push({ family: f.id, source: `control:authored:${j}`, ...ops, ground: r.ground, correspondences: (r.correspondences || []).map(([v, t]) => [v, t]) }));
        const other = fams[(i + 7) % fams.length];
        items.push({ family: f.id, source: `control:foreign:${other.id}`, ...ops, ground: other.relations[0].ground, correspondences: (other.relations[0].correspondences || []).slice(0, 2) });
    }
    for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
    const blind = items.map((x, i) => ({ item: `q${String(i + 1).padStart(3, '0')}`, ...x }));
    const body = { eval_version: EVAL_VERSION, split: 'dev', labels: { relation: RELATION_LABELS, correspondence: CORRESPONDENCE_LABELS }, items: Object.fromEntries(blind.map((x) => [x.item, { family: x.family, source: x.source }])) };
    const key = { round_id: `c03-disc-r1-${sha256(JSON.stringify([body, blind.map((x) => [x.ground, x.correspondences])])).slice(0, 10)}`, ...body };
    const pub = blind.map((x) => ({ item: x.item, tenor: x.tenor, vehicle: x.vehicle, ground: x.ground, correspondences: x.correspondences }));
    return { key, pub };
}

export function validateLabels(key, ballots) {
    const errors = [];
    ballots.forEach((b, i) => {
        const w = `ballot ${i + 1}`;
        if (b.round_id !== key.round_id) errors.push(`${w}: round ${b.round_id} is not ${key.round_id}`);
        if (!b.rater || !b.rater_kind || !(b.rater_kind === 'human' || /^ai:/.test(b.rater_kind))) errors.push(`${w}: rater and rater_kind (human | ai:<model>) required`);
        const seen = new Set();
        for (const v of b.labels || []) {
            if (!key.items[v.item]) errors.push(`${w}: unknown item ${v.item}`);
            if (seen.has(v.item)) errors.push(`${w}: ${v.item} twice`);
            seen.add(v.item);
            if (!key.labels.relation.includes(v.relation)) errors.push(`${w}: ${v.item} relation "${v.relation}"`);
            if (!key.labels.correspondence.includes(v.correspondence)) errors.push(`${w}: ${v.item} correspondence "${v.correspondence}"`);
        }
        const miss = Object.keys(key.items).filter((x) => !seen.has(x));
        if (miss.length) errors.push(`${w}: ${miss.length} items unlabelled`);
    });
    return errors;
}

export function tallyDiscovery(key, ballots, discovery) {
    const errors = validateLabels(key, ballots);
    if (errors.length) throw new Error(`invalid label ballots:\n  ${errors.join('\n  ')}`);
    const judgments = {};
    const controls = {};
    for (const b of ballots) for (const v of b.labels) {
        const meta = key.items[v.item];
        const kind = b.rater_kind === 'human' ? 'human' : 'ai';
        if (meta.source.startsWith('method:')) (judgments[`${meta.family}|${meta.source.slice(7)}`] ??= []).push({ judge: b.rater, judge_kind: kind, label: v.relation, correspondence: v.correspondence });
        else {
            const c = (controls[`${kind}:${meta.source.split(':')[1]}`] ??= { n: 0, valid: 0 });
            c.n++; c.valid += VALID_LABELS.has(v.relation) ? 1 : 0;
        }
    }
    const proposals = discovery.map((d) => ({ family: d.family, method: d.method, produced: d.produced, correspondences: d.correspondences }));
    const kinds = [...new Set(ballots.map((b) => (b.rater_kind === 'human' ? 'human' : 'ai')))];
    return {
        round_id: key.round_id, human_raters: ballots.filter((b) => b.rater_kind === 'human').length, ai_raters: ballots.filter((b) => b.rater_kind !== 'human').map((b) => b.rater_kind),
        claims_allowed: ballots.filter((b) => b.rater_kind === 'human').length >= 3,
        controls: Object.fromEntries(Object.entries(controls).map(([k, c]) => [k, { ...c, valid_rate: +(c.valid / c.n).toFixed(2) }])),
        by_kind: Object.fromEntries(kinds.map((k) => [k, discoveryOutcomes(proposals, judgments, { judgeKind: k })])),
    };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [cmd, ...rest] = process.argv.slice(2);
    if (cmd === 'build') {
        const { values: args } = parseArgs({ args: rest, options: { out: { type: 'string', default: path.join(root, 'bench/creativity/discovery-r1') }, seed: { type: 'string', default: '11' } } });
        const famFile = path.join(root, 'bench/creativity/dev-families.jsonl');
        const discFile = path.join(root, 'bench/creativity/results/dev2/discovery.jsonl');
        const { key, pub } = buildPacket({ fams: readJsonl(famFile), discovery: readJsonl(discFile), seed: Number(args.seed) });
        key.inputs = { dev_families: fileEntry(famFile), dev2_discovery: fileEntry(discFile) };
        fs.mkdirSync(args.out, { recursive: true });
        fs.writeFileSync(path.join(args.out, 'key.json'), `${JSON.stringify(key, null, 2)}\n`);
        fs.writeFileSync(path.join(args.out, 'items.jsonl'), pub.map((x) => JSON.stringify(x)).join('\n') + '\n');
        const html = fs.readFileSync(path.join(root, 'bench/creativity/discovery-rate.template.html'), 'utf8')
            .replace('__ROUND__', key.round_id).replace('__LABELS__', JSON.stringify(key.labels)).replace('__ITEMS__', JSON.stringify(pub).replace(/</g, '\\u003c'));
        fs.writeFileSync(path.join(args.out, 'rate.html'), html);
        const src = {};
        for (const m of Object.values(key.items)) { const s = m.source.split(':').slice(0, 2).join(':'); src[s] = (src[s] || 0) + 1; }
        console.log(`${key.round_id}: ${pub.length} items ${JSON.stringify(src)}`);
    } else if (cmd === 'tally') {
        const [keyFile, ...files] = rest;
        const key = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
        const disc = readJsonl(path.join(root, 'bench/creativity/results/dev2/discovery.jsonl'));
        console.log(JSON.stringify(tallyDiscovery(key, files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))), disc), null, 2));
    } else console.error('usage: discovery-eval.js build | tally <key.json> labels-*.json');
}
