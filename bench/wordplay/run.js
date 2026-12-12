#!/usr/bin/env node
// C04 wordplay dev experiment (polysemy, lexical ambiguity, puns), non-LLM baselines only. DEV ONLY.
//   node bench/wordplay/run.js [--out bench/wordplay/results/dev1]
// Measures, each separately:
//   detection   pun vs non-pun from the sentence score: ROC AUC (threshold-free), and precision / recall
//               at score > 0 (the method's own definition: two distinct supported senses exist)
//   location    on puns: is the located word the authored pun word? vs last-content-word, most-polysemous
//               and uniform-random baselines
//   homophone   on homophonic puns: is the sound-alike word the authored one?
//   senses      the two glosses are written out for human judgment; they are NOT auto-scored (that
//               would be word overlap with the authored glosses again, audit A1)
// Generation of wordplay (realization) is not attempted here.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { analyzePun, WORDPLAY_VERSION } from '../../lyrics/wordplay.js';
import { loadWordNet } from '../../lyrics/wordnet.js';
import { lemmatize } from '../../lyrics/referential.js';
import { root, fileEntry, wordnetFiles, setHash, importClosure, manifestHash, runtimeInfo } from '../creativity/manifest.js';

const { values: a } = parseArgs({ options: { out: { type: 'string', default: path.join(root, 'bench/wordplay/results/dev1') } } });
const itemsFile = path.join(root, 'bench/wordplay/dev-items.jsonl');
const items = fs.readFileSync(itemsFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const wn = loadWordNet();
const STOP = new Set('a an the of to in on at by for with and or but is are was were be been it its that this i you he she we they me my your so if just all not no do'.split(' '));
const words = (s) => String(s).toLowerCase().match(/[a-z']+/g) || [];
const same = (x, y) => Boolean(x && y) && (x.toLowerCase() === y.toLowerCase() || (lemmatize(x.toLowerCase()) || x) === (lemmatize(y.toLowerCase()) || y));

const rows = items.map((it) => {
    const r = analyzePun(it.text, { wn });
    const content = words(it.text).filter((w) => !STOP.has(w) && w.length > 2);
    const poly = (w) => ['noun', 'verb', 'adj'].reduce((n, p) => n + wn.synsets(lemmatize(w) || w, p).length, 0);
    const mostPoly = [...content].sort((x, y) => poly(y) - poly(x))[0] ?? null;
    return {
        id: it.id, type: it.type, is_pun: it.is_pun, gold_word: it.pun_word, gold_alt: it.alt_word, text: it.text, ...r,
        located: it.is_pun ? same(r.word, it.pun_word) : null,
        last_content_hit: it.is_pun ? same(content.at(-1), it.pun_word) : null,
        most_polysemous_hit: it.is_pun ? same(mostPoly, it.pun_word) : null,
        random_expected: it.is_pun && content.length ? +(content.filter((w) => same(w, it.pun_word)).length / content.length).toFixed(3) : null,
        alt_hit: it.type === 'homophonic' ? same(r.alt_word, it.alt_word) || same(r.alt_word, it.pun_word) : null,
        gold_senses: [it.sense_1, it.sense_2],
    };
});

function auc(scores, labels) {
    const pos = scores.filter((_, i) => labels[i]); const neg = scores.filter((_, i) => !labels[i]);
    let s = 0;
    for (const p of pos) for (const n of neg) s += p > n ? 1 : p === n ? 0.5 : 0;
    return +(s / (pos.length * neg.length)).toFixed(3);
}
const puns = rows.filter((r) => r.is_pun);
const homo = rows.filter((r) => r.type === 'homophonic');
const tp = rows.filter((r) => r.is_pun && r.score > 0).length; const fp = rows.filter((r) => !r.is_pun && r.score > 0).length;
const rate = (xs, k) => +(xs.filter((r) => r[k]).length / xs.length).toFixed(3);
const summary = {
    version: WORDPLAY_VERSION, items: rows.length, puns: puns.length, by_type: Object.fromEntries(['homographic', 'homophonic', 'polysemous_single_sense', 'plain'].map((t) => [t, rows.filter((r) => r.type === t).length])),
    detection: {
        auc_method: auc(rows.map((r) => r.score), rows.map((r) => r.is_pun)),
        auc_baseline_max_polysemy: auc(rows.map((r) => r.max_polysemy), rows.map((r) => r.is_pun)),
        auc_method_puns_vs_hard_negatives: auc(rows.filter((r) => r.is_pun || r.type === 'polysemous_single_sense').map((r) => r.score), rows.filter((r) => r.is_pun || r.type === 'polysemous_single_sense').map((r) => r.is_pun)),
        at_score_gt_0: { precision: +(tp / Math.max(1, tp + fp)).toFixed(3), recall: +(tp / puns.length).toFixed(3), flagged_non_puns: fp },
    },
    location: {
        method: rate(puns, 'located'), method_homographic: rate(puns.filter((r) => r.type === 'homographic'), 'located'), method_homophonic: rate(homo, 'located'),
        baseline_last_content_word: rate(puns, 'last_content_hit'), baseline_most_polysemous: rate(puns, 'most_polysemous_hit'),
        baseline_random_expected: +(puns.reduce((s, r) => s + r.random_expected, 0) / puns.length).toFixed(3),
    },
    homophone: { alt_word_found: rate(homo, 'alt_hit'), predicted_homophonic_kind: rate(homo, 'kind') && +(homo.filter((r) => r.kind === 'homophonic').length / homo.length).toFixed(3) },
    senses: 'written per item for human judgment; not auto-scored',
};
const manifest = {
    experiment: 'C04 wordplay dev 1', split: 'dev', version: WORDPLAY_VERSION, created_at: new Date().toISOString(), runtime: runtimeInfo(),
    inputs: { items: fileEntry(itemsFile), wordnet: { set_sha256: setHash(wordnetFiles()) } }, implementation: importClosure(['bench/wordplay/run.js']),
    note: 'Items authored by an independent agent (Claude Opus 5.5) from a frozen brief, without access to the method. No confirmatory C04 set exists yet: author and seal one before any claim.',
};
manifest.manifest_sha256 = manifestHash(manifest);
fs.mkdirSync(a.out, { recursive: true });
fs.writeFileSync(path.join(a.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
fs.writeFileSync(path.join(a.out, 'results.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(a.out, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 1));
