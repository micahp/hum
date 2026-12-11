#!/usr/bin/env node
// Score blind judgements of generated songs (one independent annotator, no system names seen).
//
//   node bench/experiments/judge-score.js <judgements.jsonl> <key.json> <run dir>
//
// Per system: on-brief rating (0-2), readable-line share, comparisons per song, sense of each
// comparison (apt / strained / nonsensical), comparisons about the brief. For concept-map, the
// generator's declared mapping is checked against the judge's domains for the same line (mapping
// accuracy). The extractor (lyrics/comparison.js) is checked against the judge's comparison lines.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractComparisons } from '../../lyrics/comparison.js';
import { loadNounSupersenses } from '../../lyrics/lexicon-files.js';
import { validateRun } from './validate-run.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [jFile, keyFile, runDir] = process.argv.slice(2);
if (!runDir) throw new Error('usage: judge-score.js <judgements.jsonl> <key.json> <run dir>');
const SS = loadNounSupersenses(root)?.map || null;
const J = fs.readFileSync(jFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const key = new Map(JSON.parse(fs.readFileSync(keyFile, 'utf8')).map((k) => [k.code, k]));
const rows = validateRun(runDir).rows.filter((r) => !r.seed_idx);
const rowOf = (k) => {
    const r = rows.find((x) => x.id === k.prompt_id && x.system === k.system);
    if (!r) throw new Error(`key ${k.code}: no seed-0 row for ${k.prompt_id} / ${k.system} in ${runDir}`);
    return r;
};
const dupJ = J.map((j) => j.code).filter((c, i, a) => a.indexOf(c) !== i);
if (dupJ.length) throw new Error(`duplicate judgements: ${dupJ.join(', ')}`);
if (J.length !== key.size || new Set(J.map((j) => j.code)).size !== key.size) throw new Error(`judgements ${J.length} do not cover the ${key.size} coded songs`);

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
const FIG = new Set(['simile', 'metaphor', 'extended_metaphor', 'cultural_reference']);
const by = {};
const extractor = { tp: 0, fp: 0, fn: 0 };
const mappingCheck = [];
for (const j of J) {
    const k = key.get(j.code);
    if (!k) throw new Error(`unknown code ${j.code}`);
    const s = (by[k.system] ??= { songs: 0, on_brief: 0, readable: 0, comparisons: 0, apt: 0, strained: 0, nonsensical: 0, about_brief: 0 });
    s.songs++; s.on_brief += j.on_brief; s.readable += j.readable_lines;
    const cmps = j.comparisons || [];
    s.comparisons += cmps.length;
    for (const c of cmps) { s[c.sense] = (s[c.sense] || 0) + 1; if (c.about_brief) s.about_brief++; }

    // extractor vs judge, by line (figurative or cultural comparisons only on both sides)
    const r = rowOf(k);
    const lines = [...new Set(r.lyrics.split('\n').filter((l) => l.trim() && !/^\[/.test(l)))];
    const judged = new Set(cmps.filter((c) => c.kind !== 'literal_comparison').map((c) => norm(c.line)));
    for (const l of lines) {
        const ex = extractComparisons(l, { supersenses: SS }).frames.some((f) => FIG.has(f.kind));
        const jd = judged.has(norm(l));
        if (ex && jd) extractor.tp++; else if (ex) extractor.fp++; else if (jd) extractor.fn++;
    }
    // generator-declared mappings vs judge
    for (const g of r.experiment?.comparisons || []) {
        const c = cmps.find((x) => norm(x.line) === norm(g.line));
        const [tDom, sDom] = String(g.mapping).split(' IS ');
        mappingCheck.push({ system: k.system, line: g.line, declared: g.mapping, judged: c ? `${c.target_domain} IS ${c.source_domain}` : null, sense: c?.sense ?? null,
            seen_as_comparison: Boolean(c), target_ok: c ? c.target_domain === tDom : false, source_ok: c ? c.source_domain === sDom : false });
    }
}
const out = {};
for (const [sys, s] of Object.entries(by)) {
    out[sys] = {
        songs: s.songs, on_brief_mean: +(s.on_brief / s.songs).toFixed(2), readable_lines: +(s.readable / s.songs).toFixed(2),
        comparisons_per_song: +(s.comparisons / s.songs).toFixed(2), apt: s.apt, strained: s.strained, nonsensical: s.nonsensical,
        apt_share: s.comparisons ? +(s.apt / s.comparisons).toFixed(2) : null, about_brief_share: s.comparisons ? +(s.about_brief / s.comparisons).toFixed(2) : null,
    };
}
const mc = mappingCheck.filter((m) => m.system === 'concept-map');
const uniq = [...new Map(mc.map((m) => [norm(m.line), m])).values()];
const res = {
    systems: out,
    extractor_vs_judge: { ...extractor, precision: +(extractor.tp / (extractor.tp + extractor.fp || 1)).toFixed(2), recall: +(extractor.tp / (extractor.tp + extractor.fn || 1)).toFixed(2) },
    concept_map_declared_mappings: {
        unique_lines: uniq.length,
        seen_as_comparison: uniq.filter((m) => m.seen_as_comparison).length,
        both_domains_match: uniq.filter((m) => m.target_ok && m.source_ok).length,
        target_match: uniq.filter((m) => m.target_ok).length,
        source_match: uniq.filter((m) => m.source_ok).length,
        apt: uniq.filter((m) => m.sense === 'apt').length,
        strained: uniq.filter((m) => m.sense === 'strained').length,
        nonsensical: uniq.filter((m) => m.sense === 'nonsensical').length,
    },
    mapping_rows: uniq,
};
const outDir = path.join(root, 'bench/runs/reports', `judge-${path.basename(path.dirname(path.resolve(jFile)))}`);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'judge-score.json'), `${JSON.stringify(res, null, 2)}\n`);
console.log(JSON.stringify({ ...res, mapping_rows: undefined }, null, 2));
