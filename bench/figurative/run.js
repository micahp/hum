#!/usr/bin/env node
// Score lyrics/comparison.js on the independently written comparison set.
//
//   node bench/figurative/run.js --split dev [--errors]     look at dev items while fixing bugs
//   node bench/figurative/run.js --split test               score the frozen code ONCE on test
//   node bench/figurative/run.js --agreement                annotator A vs annotator B
//
// Gold = annotator A (bench/figurative/eval-annotator-a.jsonl). Annotator B labelled the same texts
// blind; items where A and B disagree on kind are reported separately as "contested".
// Head match is lenient: lowercase, plural s stripped, either head contained in the other.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractComparisons, COMPARISON_VERSION } from '../../lyrics/comparison.js';
import { detectFigurative } from '../../lyrics/referential.js';
import { loadNounSupersenses } from '../../lyrics/lexicon-files.js';
const SS = loadNounSupersenses(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'));

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const readJsonl = (f) => fs.readFileSync(path.join(here, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

const A = readJsonl('eval-annotator-a.jsonl');
const B = fs.existsSync(path.join(here, 'eval-annotator-b.jsonl')) ? new Map(readJsonl('eval-annotator-b.jsonl').map((r) => [r.id, r])) : null;
const split = JSON.parse(fs.readFileSync(path.join(here, 'split.json'), 'utf8'));
const KINDS = ['literal_comparison', 'simile', 'metaphor', 'extended_metaphor', 'cultural_reference', 'nonsensical', 'no_comparison'];
const FIGURATIVE = new Set(['simile', 'metaphor', 'extended_metaphor']);

const norm = (x) => (x == null ? null : String(x).toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim().replace(/s$/, ''));
export const headMatch = (g, p) => {
    const a = norm(g);
    const b = norm(p);
    if (!a || !b) return false;
    if (a === b) return true;
    const aw = a.split(' ');
    const bw = b.split(' ');
    return aw.at(-1) === bw.at(-1) || aw.includes(b) || bw.includes(a) || a.includes(b) && b.length >= 4 || b.includes(a) && a.length >= 4;
};
const domMatch = (g, p) => Boolean(g && p && String(g).toUpperCase() === String(p).toUpperCase());

function predict(text) {
    const { main } = extractComparisons(text, { supersenses: SS?.map || null });
    return main ? { ...main } : { kind: 'no_comparison', tenor: null, vehicle: null };
}
// Baseline: the earlier anchor-only figurative detector. It names an anchor (usually the vehicle
// word) and sometimes a target; it has no tenor/vehicle pair, no kinds beyond metaphor/simile.
function predictAnchor(text) {
    const f = detectFigurative(text.replace(/\n/g, ' '))[0];
    if (!f) return { kind: 'no_comparison', tenor: null, vehicle: null };
    return { kind: f.kind === 'simile' ? 'simile' : 'metaphor', tenor: f.target || null, vehicle: f.anchor };
}

function score(rows, pred) {
    const n = rows.length;
    const out = { n, kind_correct: 0, detect: { tp: 0, fp: 0, fn: 0 }, pairs: { n: 0, tenor: 0, vehicle: 0, both: 0 },
        ground: { n: 0, ok: 0 }, mapping: { n: 0, target: 0, source: 0, both: 0 }, nonsense: { tp: 0, fp: 0, fn: 0 },
        cultural: { tp: 0, fp: 0, fn: 0 }, literal: { tp: 0, fp: 0, fn: 0 }, by_kind: {}, confusion: {}, errors: [] };
    for (const g of rows) {
        const p = pred(g.text);
        const ok = p.kind === g.kind;
        out.kind_correct += ok ? 1 : 0;
        out.by_kind[g.kind] ??= { n: 0, ok: 0 };
        out.by_kind[g.kind].n++;
        if (ok) out.by_kind[g.kind].ok++;
        out.confusion[`${g.kind} -> ${p.kind}`] = (out.confusion[`${g.kind} -> ${p.kind}`] || 0) + 1;
        const gHas = g.kind !== 'no_comparison';
        const pHas = p.kind !== 'no_comparison';
        if (gHas && pHas) out.detect.tp++; else if (pHas) out.detect.fp++; else if (gHas) out.detect.fn++;
        for (const [k, key] of [['nonsensical', 'nonsense'], ['cultural_reference', 'cultural'], ['literal_comparison', 'literal']]) {
            if (g.kind === k && p.kind === k) out[key].tp++; else if (p.kind === k) out[key].fp++; else if (g.kind === k) out[key].fn++;
        }
        let both = false;
        if (gHas) {
            out.pairs.n++;
            const t = headMatch(g.tenor, p.tenor);
            const v = headMatch(g.vehicle, p.vehicle);
            out.pairs.tenor += t ? 1 : 0;
            out.pairs.vehicle += v ? 1 : 0;
            both = t && v;
            out.pairs.both += both ? 1 : 0;
            if (g.ground) { out.ground.n++; if (headMatch(g.ground, p.ground)) out.ground.ok++; }
            if (FIGURATIVE.has(g.kind)) {
                out.mapping.n++;
                const td = domMatch(g.target_domain, p.target_domain);
                const sd = domMatch(g.source_domain, p.source_domain);
                out.mapping.target += td ? 1 : 0;
                out.mapping.source += sd ? 1 : 0;
                // a mapping is right only when it is attached to the right pair
                out.mapping.both += td && sd && both ? 1 : 0;
            }
        }
        if (!ok || (gHas && !both)) out.errors.push({ id: g.id, text: g.text.replace(/\n/g, ' / '), gold: [g.kind, g.tenor, g.vehicle, g.target_domain, g.source_domain].join(' | '), pred: [p.kind, p.tenor, p.vehicle, p.target_domain, p.source_domain].join(' | ') });
    }
    const prf = ({ tp, fp, fn }) => ({ tp, fp, fn, p: tp + fp ? tp / (tp + fp) : null, r: tp + fn ? tp / (tp + fn) : null });
    return {
        n,
        kind_accuracy: out.kind_correct / n,
        comparison_detection: prf(out.detect),
        pair_accuracy: out.pairs.n ? out.pairs.both / out.pairs.n : null,
        tenor_accuracy: out.pairs.n ? out.pairs.tenor / out.pairs.n : null,
        vehicle_accuracy: out.pairs.n ? out.pairs.vehicle / out.pairs.n : null,
        n_pairs: out.pairs.n,
        stated_ground_accuracy: out.ground.n ? out.ground.ok / out.ground.n : null,
        n_stated_ground: out.ground.n,
        mapping_accuracy: out.mapping.n ? out.mapping.both / out.mapping.n : null,
        target_domain_accuracy: out.mapping.n ? out.mapping.target / out.mapping.n : null,
        source_domain_accuracy: out.mapping.n ? out.mapping.source / out.mapping.n : null,
        n_figurative: out.mapping.n,
        nonsensical: prf(out.nonsense),
        cultural_reference: prf(out.cultural),
        literal_comparison: prf(out.literal),
        by_kind: Object.fromEntries(Object.entries(out.by_kind).map(([k, v]) => [k, `${v.ok}/${v.n}`])),
        confusion: out.confusion,
        errors: out.errors,
    };
}

function kappa(pairs) {
    const n = pairs.length;
    const po = pairs.filter(([a, b]) => a === b).length / n;
    let pe = 0;
    for (const k of KINDS) pe += (pairs.filter(([a]) => a === k).length / n) * (pairs.filter(([, b]) => b === k).length / n);
    return { n, observed: po, kappa: (po - pe) / (1 - pe) };
}

const f3 = (x) => (x == null ? 'n/a' : x.toFixed(3));
if (argv.includes('--agreement')) {
    if (!B) throw new Error('eval-annotator-b.jsonl not found');
    const both = A.filter((a) => B.has(a.id));
    const k = kappa(both.map((a) => [a.kind, B.get(a.id).kind]));
    const comp = both.filter((a) => a.kind !== 'no_comparison' && B.get(a.id).kind !== 'no_comparison');
    const pairAgree = comp.filter((a) => headMatch(a.tenor, B.get(a.id).tenor) && headMatch(a.vehicle, B.get(a.id).vehicle)).length;
    const fig = comp.filter((a) => FIGURATIVE.has(a.kind) && FIGURATIVE.has(B.get(a.id).kind));
    const mapAgree = fig.filter((a) => domMatch(a.target_domain, B.get(a.id).target_domain) && domMatch(a.source_domain, B.get(a.id).source_domain)).length;
    const conf = {};
    for (const a of both) if (a.kind !== B.get(a.id).kind) conf[`${a.kind} vs ${B.get(a.id).kind}`] = (conf[`${a.kind} vs ${B.get(a.id).kind}`] || 0) + 1;
    const res = { items: both.length, kind_observed_agreement: k.observed, kind_cohen_kappa: k.kappa, pair_agreement: `${pairAgree}/${comp.length}`, mapping_agreement: `${mapAgree}/${fig.length}`, kind_disagreements: conf };
    console.log(JSON.stringify(res, null, 2));
    fs.writeFileSync(path.join(here, 'agreement.json'), `${JSON.stringify(res, null, 2)}\n`);
    process.exit(0);
}

const which = opt('--split') || 'dev';
const ids = new Set(split[which]);
const rows = A.filter((r) => ids.has(r.id));
const contested = new Set(B ? rows.filter((r) => B.get(r.id) && B.get(r.id).kind !== r.kind).map((r) => r.id) : []);
const result = {
    split: which, comparison_version: COMPARISON_VERSION, supersenses: SS ? { file: SS.file, sha256: SS.sha256 } : null, n: rows.length, contested: contested.size,
    comparison_frames: score(rows, predict),
    comparison_frames_uncontested: score(rows.filter((r) => !contested.has(r.id)), predict),
    anchor_only_baseline: score(rows, predictAnchor),
};
const line = (name, r) => console.log(`${name.padEnd(28)} n=${r.n} kind ${f3(r.kind_accuracy)} | detect P ${f3(r.comparison_detection.p)} R ${f3(r.comparison_detection.r)} | pair ${f3(r.pair_accuracy)} (tenor ${f3(r.tenor_accuracy)}, vehicle ${f3(r.vehicle_accuracy)}, n=${r.n_pairs}) | stated ground ${f3(r.stated_ground_accuracy)} (n=${r.n_stated_ground}) | mapping ${f3(r.mapping_accuracy)} (target ${f3(r.target_domain_accuracy)}, source ${f3(r.source_domain_accuracy)}, n=${r.n_figurative}) | nonsense P ${f3(r.nonsensical.p)} R ${f3(r.nonsensical.r)} | cultural P ${f3(r.cultural_reference.p)} R ${f3(r.cultural_reference.r)} | literal P ${f3(r.literal_comparison.p)} R ${f3(r.literal_comparison.r)}`);
line('comparison frames', result.comparison_frames);
line('  uncontested only', result.comparison_frames_uncontested);
line('anchor-only baseline', result.anchor_only_baseline);
console.log('by kind:', JSON.stringify(result.comparison_frames.by_kind));
if (argv.includes('--errors') && which === 'dev') for (const e of result.comparison_frames.errors) console.log(`  ${e.id} ${e.text}\n     gold ${e.gold}\n     pred ${e.pred}`);
if (which === 'test') {
    for (const r of Object.values(result)) if (r && r.errors) delete r.errors;
    fs.writeFileSync(path.join(here, 'results-test.json'), `${JSON.stringify(result, null, 2)}\n`);
} else {
    fs.writeFileSync(path.join(here, `results-${which}.json`), `${JSON.stringify({ ...result, comparison_frames: { ...result.comparison_frames, errors: undefined } }, null, 2)}\n`);
}
